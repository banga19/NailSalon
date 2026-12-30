import datetime
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import urllib.parse
from contextlib import asynccontextmanager
from typing import List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
DB_PATH = os.path.join(ROOT, "data", "salon.db")
os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)

NAIROBI_TZ = datetime.timezone(datetime.timedelta(hours=3))
VALID_STATUSES = {"pending", "confirmed", "completed", "cancelled", "no_show"}
ACTIVE_BLOCKING_STATUSES = ("pending", "confirmed")
SESSION_TTL_DAYS = 7


def now_nairobi() -> datetime.datetime:
    return datetime.datetime.now(NAIROBI_TZ).replace(tzinfo=None)


def now_iso() -> str:
    return now_nairobi().isoformat(timespec="seconds")


def hash_password(pw: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2${salt}${dk.hex()}"


def verify_password(pw: str, stored: str) -> bool:
    if stored.startswith("pbkdf2$"):
        try:
            _, salt, expected_hex = stored.split("$", 2)
        except ValueError:
            return False
        dk = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), expected_hex)
    # Legacy SHA-256 fallback so existing DBs remain accessible until password change
    return hmac.compare_digest(hashlib.sha256(pw.encode("utf-8")).hexdigest(), stored)


def normalize_phone(phone: str) -> str:
    digits = re.sub(r"[^\d+]", "", (phone or "").strip())
    if digits.startswith("0") and len(digits) == 10:
        return "+254" + digits[1:]
    if digits.startswith("254") and not digits.startswith("+"):
        return "+" + digits
    if digits.startswith("7") or digits.startswith("1"):
        if len(digits) == 9:
            return "+254" + digits
    return digits


def phone_digits_only(phone: str) -> str:
    return re.sub(r"\D", "", normalize_phone(phone))


def db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=15.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def ensure_column(c: sqlite3.Connection, table: str, col: str, definition: str) -> None:
    cols = {r["name"] for r in c.execute(f"PRAGMA table_info({table})").fetchall()}
    if col not in cols:
        c.execute(f"ALTER TABLE {table} ADD COLUMN {col} {definition}")


def seed_services_if_needed(c: sqlite3.Connection) -> None:
    if c.execute("SELECT COUNT(*) n FROM services").fetchone()["n"] > 0:
        # Ensure addon_type metadata is populated on existing rows
        c.execute(
            "UPDATE services SET addon_type='per_nail' WHERE lower(name) LIKE '%per nail%' AND (addon_type IS NULL OR addon_type='service')"
        )
        c.execute(
            "UPDATE services SET addon_type='retail' WHERE lower(name) LIKE '%cuticle oil%' AND (addon_type IS NULL OR addon_type='service')"
        )
        # Ensure Dealer's Choice Freestyle add-on exists
        if not c.execute("SELECT 1 FROM services WHERE name LIKE '%Freestyle%'").fetchone():
            c.execute(
                "INSERT INTO services(name, category, description, price_from, duration_min, sort_order, active, addon_type) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                ("Dealer's Choice Freestyle", "Add-Ons", "Prefer not to choose? Let your technician tailor the finish to your nails. Comfort boundaries (sheer vs. opaque, length, sensitivity) confirmed before booking. Price TBD.", 0, 15, 22, 1, "addon"),
            )
        return

    services = [
        # (name, category, description, price_from, duration_min, sort_order, active, addon_type)
        ("Gel Manicure", "Manicures", "Prep, cuticle care, shaping, and glossy long-lasting gel polish.", 700, 45, 1, 1, "service"),
        ("Basic Manicure", "Manicures", "Gentle soak, cuticle tidy, nail shaping, and classic polish.", 500, 30, 2, 1, "service"),
        ("Removal Manicure", "Manicures", "Safe, damage-free soak-off removal of existing gel or polish.", 300, 20, 3, 1, "service"),
        ("Overlays (Builder)", "Overlays", "Structured builder gel overlay to strengthen natural nails.", 1200, 60, 4, 1, "service"),
        ("Builder Refill", "Overlays", "Precision infill, rebalance, and fresh gel colour for builder sets.", 900, 45, 5, 1, "service"),
        ("Overlays (Gumgel)", "Overlays", "Lightweight gumgel overlay for natural strength and smooth finish.", 1700, 60, 6, 1, "service"),
        ("Gumgel Refill", "Overlays", "Fill, reshape, and refresh your existing gumgel overlay.", 1050, 50, 7, 1, "service"),
        ("Overlay Extensions (Gumgel) - Short", "Overlays", "Custom gumgel extensions in an effortless short length.", 2700, 90, 8, 1, "service"),
        ("Overlay Extensions (Gumgel) - Medium", "Overlays", "Sculpted medium-length gumgel extensions for everyday elegance.", 3700, 105, 9, 1, "service"),
        ("Overlay Extensions (Gumgel) - Long", "Overlays", "Statement long-length sculpted gumgel extensions.", 4700, 120, 10, 1, "service"),
        ("Press-On Nails", "Overlays", "Hand-crafted custom press-on nail set fitted to your measurements.", 1200, 45, 11, 1, "service"),
        ("Pedigels (Half)", "Pedicures", "Toe prep, cuticle care, and glossy gel polish finish.", 1000, 45, 12, 1, "service"),
        ("Pedigels (Full)", "Pedicures", "Full pampering pedicure soak, scrub, heel care, and gel polish.", 1400, 60, 13, 1, "service"),
        ("Pedi-Polish (Half)", "Pedicures", "Toe shaping, cuticle tidy, and regular polish finish.", 700, 30, 14, 1, "service"),
        ("Pedi-Polish (Full)", "Pedicures", "Full pedicure treatment with exfoliation and regular polish.", 900, 45, 15, 1, "service"),
        ("Nail Polish", "Pedicures", "Quick regular polish application for clean, tidy toes or fingers.", 300, 15, 16, 1, "service"),
        ("Chrome, Marble, Foil & Freehand (per nail)", "Extras", "Custom chrome dust, marble swirls, metallic foil, or freehand art.", 50, 5, 17, 1, "per_nail"),
        ("French, Ombre, Line Art & Cat Eye (per nail)", "Extras", "Crisp French tips, soft ombre, fine line art, or magnetic cat eye.", 100, 5, 18, 1, "per_nail"),
        ("3D Nail Art (per nail)", "Extras", "Sculpted 3D charms, textured gels, pearls, and raised accents.", 200, 8, 19, 1, "per_nail"),
        ("Cuticle Oil (5ml)", "Extras", "Nourishing botanical cuticle oil pen for daily nail health.", 300, 0, 20, 1, "retail"),
        ("Cuticle Oil (10ml)", "Extras", "Full-size nourishing cuticle oil dropper bottle (10ml).", 600, 0, 21, 1, "retail"),
        ("Dealer's Choice Freestyle", "Add-Ons", "Prefer not to choose? Let your technician tailor the finish to your nails. Comfort boundaries (sheer vs. opaque, length, sensitivity) confirmed before booking. Price TBD.", 0, 15, 22, 1, "addon"),
    ]
    c.executemany(
        """
        INSERT INTO services(name, category, description, price_from, duration_min, sort_order, active, addon_type)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?)
        """,
        services,
    )


def init_db() -> None:
    c = db()
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS admins (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            must_change INTEGER DEFAULT 1,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            admin_id INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            expires_at TEXT,
            FOREIGN KEY(admin_id) REFERENCES admins(id)
        );
        CREATE TABLE IF NOT EXISTS services (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            description TEXT,
            price_from REAL,
            duration_min INTEGER NOT NULL DEFAULT 30,
            active INTEGER DEFAULT 1,
            sort_order INTEGER DEFAULT 0,
            addon_type TEXT DEFAULT 'service'
        );
        CREATE TABLE IF NOT EXISTS staff (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            role TEXT,
            active INTEGER DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS clients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL,
            email TEXT,
            notes TEXT,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS availability (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            staff_id INTEGER NOT NULL,
            weekday INTEGER NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            FOREIGN KEY(staff_id) REFERENCES staff(id)
        );
        CREATE TABLE IF NOT EXISTS blocked_times (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            staff_id INTEGER,
            start_at TEXT NOT NULL,
            end_at TEXT NOT NULL,
            reason TEXT
        );
        CREATE TABLE IF NOT EXISTS appointments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reference_code TEXT,
            client_id INTEGER NOT NULL,
            service_id INTEGER NOT NULL,
            staff_id INTEGER,
            start_at TEXT NOT NULL,
            end_at TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            visit_type TEXT NOT NULL DEFAULT 'studio',
            location_details TEXT,
            nail_shape TEXT,
            selected_design TEXT,
            extras_json TEXT,
            base_price REAL DEFAULT 0,
            extras_total REAL DEFAULT 0,
            transport_fee REAL,
            estimated_total REAL DEFAULT 0,
            total_duration_min INTEGER DEFAULT 30,
            notes TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(client_id) REFERENCES clients(id),
            FOREIGN KEY(service_id) REFERENCES services(id),
            FOREIGN KEY(staff_id) REFERENCES staff(id)
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS message_templates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            key TEXT UNIQUE NOT NULL,
            body TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS loyalty_points (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_id INTEGER NOT NULL,
            points INTEGER NOT NULL DEFAULT 0,
            stamps INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(client_id) REFERENCES clients(id)
        );
        CREATE TABLE IF NOT EXISTS testimonials (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            client_name TEXT,
            client_phone TEXT,
            media_type TEXT NOT NULL DEFAULT 'photo',
            media_url TEXT,
            caption TEXT,
            approved INTEGER DEFAULT 0,
            featured INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS nail_art_catalog (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            restraint_level TEXT NOT NULL,
            description TEXT,
            price_from REAL,
            image_url TEXT,
            active INTEGER DEFAULT 1,
            sort_order INTEGER DEFAULT 0
        );
        """
    )

    # Safe incremental migrations for existing salon.db
    ensure_column(c, "sessions", "expires_at", "TEXT")
    ensure_column(c, "services", "addon_type", "TEXT DEFAULT 'service'")
    ensure_column(c, "appointments", "reference_code", "TEXT")
    ensure_column(c, "appointments", "visit_type", "TEXT NOT NULL DEFAULT 'studio'")
    ensure_column(c, "appointments", "location_details", "TEXT")
    ensure_column(c, "appointments", "nail_shape", "TEXT")
    ensure_column(c, "appointments", "selected_design", "TEXT")
    ensure_column(c, "appointments", "extras_json", "TEXT")
    ensure_column(c, "appointments", "base_price", "REAL DEFAULT 0")
    ensure_column(c, "appointments", "extras_total", "REAL DEFAULT 0")
    ensure_column(c, "appointments", "transport_fee", "REAL")
    ensure_column(c, "appointments", "estimated_total", "REAL DEFAULT 0")
    ensure_column(c, "appointments", "total_duration_min", "INTEGER DEFAULT 30")

    c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_ref ON appointments(reference_code)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_appointments_start ON appointments(start_at)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_loyalty_client ON loyalty_points(client_id)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_testimonials_approved ON testimonials(approved)")
    c.execute("CREATE INDEX IF NOT EXISTS idx_nailart_restraint ON nail_art_catalog(restraint_level)")

    # Seed admin
    if c.execute("SELECT COUNT(*) n FROM admins").fetchone()["n"] == 0:
        pw = os.environ.get("ADMIN_PASSWORD", "admin123")
        c.execute(
            "INSERT INTO admins(username, password_hash, must_change, created_at) VALUES(?, ?, 1, ?)",
            ("admin", hash_password(pw), now_iso()),
        )

    # Seed real verified business settings
    defaults = {
        "salon_name": "Joane's Nails",
        "business_display_name": "Joane LC CCI",
        "tagline": "Nails • Beauty • Self Care",
        "city": "Kihunguro, Nairobi, Kenya",
        "address": "Kihunguro, next to Leestar Supermarket, stall no 11",
        "phone": "+254707619184",
        "whatsapp": "+254707619184",
        "email": "",
        "hours": "Strictly by appointment only · Mon–Sat 09:00–19:00, Sun 10:00–16:00",
        "slot_granularity": "30",
        "currency": "KES",
        "currency_symbol": "KSh",
        "timezone": "Africa/Nairobi",
        "instagram": "@joanes_nailske",
        "instagram_url": "https://www.instagram.com/joanes_nailske/",
        "instagram_followers": "506",
        "transport_policy": "Transport is charged separately (to be agreed upon before your appointment).",
        "booking_policy": "Strictly by appointment only. Please message on WhatsApp at least 2 hours ahead to reschedule.",
        "payment_methods": "M-Pesa & Cash",
    }
    for k, v in defaults.items():
        c.execute("INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)", (k, v))

    # Refresh placeholder settings only if they still hold [PLACEHOLDER]
    for legacy_key, clean_val in [
        ("email", ""),
        ("hours", "Strictly by appointment only · Mon–Sat 09:00–19:00, Sun 10:00–16:00"),
        ("slot_granularity", "30"),
    ]:
        row = c.execute("SELECT value FROM settings WHERE key=?", (legacy_key,)).fetchone()
        if row and "[PLACEHOLDER]" in row["value"]:
            c.execute("UPDATE settings SET value=? WHERE key=?", (clean_val, legacy_key))

    # Remove unused fake rating placeholders if empty
    c.execute("DELETE FROM settings WHERE value='[PLACEHOLDER]'")

    seed_services_if_needed(c)

    # Seed nail art catalog (filterable by restraint level)
    if c.execute("SELECT COUNT(*) n FROM nail_art_catalog").fetchone()["n"] == 0:
        nail_art_items = [
            ("Bare Sheer", "Bare/Sheer", "Clean, natural finish with a whisper of colour.", 50, 1),
            ("Micro-Minimal Line", "Micro-Minimal", "One delicate line or dot per nail.", 100, 2),
            ("Soft French Tip", "Soft French", "Classic French with a softened, modern edge.", 100, 3),
            ("Sheer Ombré", "Bare/Sheer", "Gentle gradient from natural to soft tip.", 100, 4),
            ("Micro Floral", "Micro-Minimal", "Tiny hand-painted flower accent on one nail.", 150, 5),
            ("Soft French with Gold", "Soft French", "French tip finished with a fine gold line.", 150, 6),
        ]
        c.executemany(
            "INSERT INTO nail_art_catalog(name, restraint_level, description, price_from, sort_order) VALUES(?, ?, ?, ?, ?)",
            nail_art_items,
        )

    # Enforce Solo Artist (Joane only) cleanly if Amina/Grace placeholder seed exists without appointments
    joane = c.execute("SELECT id FROM staff WHERE lower(name)='joane' ORDER BY id LIMIT 1").fetchone()
    if not joane:
        cur = c.execute("INSERT INTO staff(name, role, active) VALUES(?, ?, 1)", ("Joane Murungi", "Owner & Nail Technician"))
        joane_id = cur.lastrowid
    else:
        joane_id = joane["id"]
        c.execute("UPDATE staff SET name='Joane Murungi', role='Owner & Nail Technician', active=1 WHERE id=?", (joane_id,))

    # Deactivate/remove placeholder technicians only when unreferenced
    placeholders = c.execute("SELECT id, name FROM staff WHERE id != ? AND lower(name) IN ('amina', 'grace')", (joane_id,)).fetchall()
    for p in placeholders:
        used = c.execute("SELECT COUNT(*) n FROM appointments WHERE staff_id=?", (p["id"],)).fetchone()["n"]
        if used == 0:
            c.execute("DELETE FROM availability WHERE staff_id=?", (p["id"],))
            c.execute("DELETE FROM blocked_times WHERE staff_id=?", (p["id"],))
            c.execute("DELETE FROM staff WHERE id=?", (p["id"],))
        else:
            c.execute("UPDATE staff SET active=0 WHERE id=?", (p["id"],))

    # Clean out the starter "Test User" row only if it has zero appointments
    test_client = c.execute("SELECT id FROM clients WHERE name='Test User' AND phone='+254700000000'").fetchone()
    if test_client:
        used = c.execute("SELECT COUNT(*) n FROM appointments WHERE client_id=?", (test_client["id"],)).fetchone()["n"]
        if used == 0:
            c.execute("DELETE FROM clients WHERE id=?", (test_client["id"],))

    # Seed Joane's default Mon-Sat 09:00-19:00, Sun 10:00-16:00 availability if empty
    if c.execute("SELECT COUNT(*) n FROM availability WHERE staff_id=?", (joane_id,)).fetchone()["n"] == 0:
        for wd in range(6):
            c.execute(
                "INSERT INTO availability(staff_id, weekday, start_time, end_time) VALUES(?, ?, ?, ?)",
                (joane_id, wd, "09:00", "19:00"),
            )
        c.execute(
            "INSERT INTO availability(staff_id, weekday, start_time, end_time) VALUES(?, ?, ?, ?)",
            (joane_id, 6, "10:00", "16:00"),
        )

    # Seed crisp WhatsApp Business templates
    templates = [
        (
            "booking_received",
            "Hi {name}, thank you for booking with {salon}! We received request {ref} for {service}{extras_line} on {date} at {time} ({visit_type}). Estimated total: KSh {total}. {transport_note}I'll confirm shortly.",
        ),
        (
            "booking_confirmed",
            "Hi {name}, your appointment {ref} at {salon} is CONFIRMED! ✨\nService: {service}{extras_line}\nDesign: {design}\nWhen: {date} at {time}\nVisit: {visit_type}\nLocation: {address}\nEstimated Total: KSh {total}\n{transport_note}See you soon!",
        ),
        (
            "reminder_24h",
            "Hi {name}, friendly reminder about your {salon} appointment ({ref}) tomorrow, {date} at {time} for {service}. Location: {address}. Need to reschedule? Please reply here at least 2 hours ahead.",
        ),
        (
            "cancellation",
            "Hi {name}, your appointment {ref} ({service} on {date} at {time}) has been cancelled. Whenever you're ready to rebook at {salon}, just reply here!",
        ),
        (
            "thank_you",
            "Thank you for visiting {salon}, {name}! Hope you love your {design} set ✨ Tag us on Instagram @joanes_nailske so we can feature your nails. Book your refill anytime!",
        ),
    ]
    for key, body in templates:
        c.execute("INSERT OR IGNORE INTO message_templates(key, body) VALUES(?, ?)", (key, body))

    c.close()


def get_settings_map(c: sqlite3.Connection) -> dict:
    rows = c.execute("SELECT key, value FROM settings").fetchall()
    return {r["key"]: r["value"] for r in rows}


def get_primary_staff_id(c: sqlite3.Connection) -> int:
    row = c.execute("SELECT id FROM staff WHERE active=1 ORDER BY id LIMIT 1").fetchone()
    if not row:
        raise HTTPException(500, "No active nail technician configured")
    return row["id"]


def generate_reference_code(c: sqlite3.Connection, appt_date: str) -> str:
    compact = appt_date.replace("-", "")
    prefix = f"JN-{compact}-"
    existing = c.execute(
        "SELECT reference_code FROM appointments WHERE reference_code LIKE ? ORDER BY reference_code DESC LIMIT 1",
        (prefix + "%",),
    ).fetchone()
    if existing and existing["reference_code"]:
        try:
            seq = int(existing["reference_code"].split("-")[-1]) + 1
        except ValueError:
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:03d}"


def format_extras_summary(extras_list: list) -> str:
    if not extras_list:
        return "None"
    parts = []
    for e in extras_list:
        qty = int(e.get("qty", 1))
        name = e.get("name", "Extra")
        sub = int(round(float(e.get("subtotal", 0))))
        parts.append(f"{qty}x {name} (KSh {sub:,})")
    return ", ".join(parts)


def format_currency(amount: Optional[float]) -> str:
    if amount is None:
        return "0"
    return f"{int(round(float(amount))):,}"


def render_template_text(template_body: str, appt: dict, settings: dict) -> str:
    extras_list = []
    if appt.get("extras_json"):
        try:
            extras_list = json.loads(appt["extras_json"])
        except Exception:
            extras_list = []

    dt_raw = appt.get("start_at", "")
    if "T" in dt_raw:
        date_part, time_part = dt_raw.split("T", 1)
        time_part = time_part[:5]
    else:
        date_part, time_part = dt_raw, ""

    visit_label = "In-Studio" if appt.get("visit_type") == "studio" else "House Call (Mobile)"
    if appt.get("visit_type") == "house_call":
        loc = appt.get("location_details") or "Location to be shared"
        visit_label = f"House Call — {loc}"
        if appt.get("transport_fee") is not None:
            transport_note = f"Transport fee: KSh {format_currency(appt['transport_fee'])}.\n"
        else:
            transport_note = "Transport fee: To be agreed upon before appointment.\n"
    else:
        transport_note = ""

    extras_summary = format_extras_summary(extras_list)
    extras_line = f" + {extras_summary}" if extras_list else ""

    mapping = {
        "ref": appt.get("reference_code") or f"#{appt.get('id', '')}",
        "name": appt.get("client_name", "there"),
        "service": appt.get("service_name", "Nail Service"),
        "date": date_part,
        "time": time_part,
        "design": appt.get("selected_design") or "Standard / Choose at studio",
        "shape": appt.get("nail_shape") or "Natural",
        "extras": extras_summary,
        "extras_line": extras_line,
        "visit_type": visit_label,
        "total": format_currency(appt.get("estimated_total") or appt.get("base_price") or 0),
        "address": settings.get("address", "Kihunguro, next to Leestar Supermarket, stall no 11"),
        "salon": settings.get("salon_name", "Joane's Nails"),
        "transport_note": transport_note,
    }
    text = template_body
    for k, v in mapping.items():
        text = text.replace("{" + k + "}", str(v))
    return text


def build_wa_url(phone: str, message: str) -> str:
    num = phone_digits_only(phone)
    return f"https://wa.me/{num}?text={urllib.parse.quote(message)}"


def parse_dt(s: str) -> datetime.datetime:
    try:
        dt = datetime.datetime.fromisoformat(s)
        return dt.replace(tzinfo=None)
    except ValueError as exc:
        raise HTTPException(400, f"Invalid datetime format: {s}") from exc


def enrich_appointment_row(row: sqlite3.Row) -> dict:
    d = dict(row)
    if d.get("extras_json"):
        try:
            d["extras"] = json.loads(d["extras_json"])
        except Exception:
            d["extras"] = []
    else:
        d["extras"] = []
    return d


def require_admin(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing authorization token")
    token = authorization.split(" ", 1)[1].strip()
    c = db()
    row = c.execute(
        """
        SELECT a.id, a.username, a.must_change, s.expires_at
        FROM sessions s
        JOIN admins a ON a.id = s.admin_id
        WHERE s.token = ?
        """,
        (token,),
    ).fetchone()
    if not row:
        c.close()
        raise HTTPException(401, "Invalid or expired session")
    if row["expires_at"]:
        if parse_dt(row["expires_at"]) < now_nairobi():
            c.execute("DELETE FROM sessions WHERE token=?", (token,))
            c.close()
            raise HTTPException(401, "Session expired, please sign in again")
    c.close()
    return {"id": row["id"], "username": row["username"], "must_change": bool(row["must_change"])}


# ---------- Pydantic Models ----------
class LoginIn(BaseModel):
    username: str
    password: str


class ServiceIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    category: str = Field(min_length=2, max_length=60)
    description: Optional[str] = None
    price_from: float = Field(ge=0)
    duration_min: int = Field(ge=0, le=360, default=30)
    active: int = 1
    sort_order: int = 0
    addon_type: str = "service"


class StaffIn(BaseModel):
    name: str
    role: Optional[str] = None
    active: int = 1


class AvailabilityIn(BaseModel):
    staff_id: Optional[int] = None
    weekday: int = Field(ge=0, le=6)
    start_time: str
    end_time: str


class BlockedTimeIn(BaseModel):
    staff_id: Optional[int] = None
    start_at: str
    end_at: str
    reason: Optional[str] = None


class ClientIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(min_length=7, max_length=25)
    email: Optional[str] = None
    notes: Optional[str] = None


class ExtraSelectionIn(BaseModel):
    service_id: int
    qty: int = Field(ge=1, le=20, default=1)


class AppointmentIn(BaseModel):
    client_name: str = Field(min_length=2, max_length=100)
    client_phone: str = Field(min_length=7, max_length=25)
    client_email: Optional[str] = None
    service_id: int
    staff_id: Optional[int] = None
    start_at: str  # YYYY-MM-DDTHH:MM
    visit_type: str = "studio"  # studio | house_call
    location_details: Optional[str] = None
    nail_shape: Optional[str] = None
    selected_design: Optional[str] = None
    extras: List[ExtraSelectionIn] = Field(default_factory=list)
    notes: Optional[str] = None


class AppointmentUpdate(BaseModel):
    status: Optional[str] = None
    staff_id: Optional[int] = None
    start_at: Optional[str] = None
    visit_type: Optional[str] = None
    location_details: Optional[str] = None
    transport_fee: Optional[float] = None
    notes: Optional[str] = None


class SettingUpdate(BaseModel):
    value: str


class TemplateUpdate(BaseModel):
    body: str


# ---------- App ----------
@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Joane's Nails — Booking & Salon Management", lifespan=lifespan)


@app.get("/api/health")
def health():
    return {"status": "ok", "time": now_iso(), "timezone": "Africa/Nairobi"}


# ---------- Auth ----------
@app.post("/api/auth/login")
def login(body: LoginIn):
    c = db()
    row = c.execute(
        "SELECT id, username, password_hash, must_change FROM admins WHERE username=?",
        (body.username.strip(),),
    ).fetchone()
    if not row or not verify_password(body.password, row["password_hash"]):
        c.close()
        raise HTTPException(401, "Invalid username or password")

    # Upgrade legacy raw SHA-256 hash automatically
    if not row["password_hash"].startswith("pbkdf2$"):
        c.execute("UPDATE admins SET password_hash=? WHERE id=?", (hash_password(body.password), row["id"]))

    token = secrets.token_urlsafe(32)
    expires = (now_nairobi() + datetime.timedelta(days=SESSION_TTL_DAYS)).isoformat(timespec="seconds")
    c.execute(
        "INSERT INTO sessions(token, admin_id, created_at, expires_at) VALUES(?, ?, ?, ?)",
        (token, row["id"], now_iso(), expires),
    )
    c.close()
    return {
        "token": token,
        "username": row["username"],
        "must_change": bool(row["must_change"]),
        "expires_at": expires,
    }


@app.get("/api/auth/me")
def auth_me(admin=Depends(require_admin)):
    return admin


@app.post("/api/auth/change-password")
def change_password(body: dict, admin=Depends(require_admin)):
    new_pw = (body.get("new_password") or "").strip()
    if len(new_pw) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    c = db()
    c.execute(
        "UPDATE admins SET password_hash=?, must_change=0 WHERE id=?",
        (hash_password(new_pw), admin["id"]),
    )
    c.close()
    return {"ok": True}


@app.post("/api/auth/logout")
def logout(authorization: Optional[str] = Header(None)):
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1].strip()
        c = db()
        c.execute("DELETE FROM sessions WHERE token=?", (token,))
        c.close()
    return {"ok": True}


# ---------- Settings ----------
@app.get("/api/settings")
def get_settings():
    c = db()
    data = get_settings_map(c)
    c.close()
    return data


@app.put("/api/settings/{key}")
def put_setting(key: str, body: SettingUpdate, admin=Depends(require_admin)):
    if not re.match(r"^[a-z0-9_]+$", key):
        raise HTTPException(400, "Invalid setting key")
    c = db()
    c.execute("INSERT OR REPLACE INTO settings(key, value) VALUES(?, ?)", (key, body.value.strip()))
    c.close()
    return {"ok": True, "key": key, "value": body.value.strip()}


# ---------- Services ----------
@app.get("/api/services")
def list_services(active: Optional[int] = None):
    c = db()
    if active is None:
        rows = c.execute("SELECT * FROM services ORDER BY sort_order, id").fetchall()
    else:
        rows = c.execute("SELECT * FROM services WHERE active=? ORDER BY sort_order, id", (active,)).fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.post("/api/services")
def create_service(body: ServiceIn, admin=Depends(require_admin)):
    if body.addon_type not in {"service", "per_nail", "retail", "addon"}:
        raise HTTPException(400, "addon_type must be service, per_nail, retail, or addon")
    c = db()
    cur = c.execute(
        """
        INSERT INTO services(name, category, description, price_from, duration_min, active, sort_order, addon_type)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (body.name.strip(), body.category.strip(), body.description, body.price_from, body.duration_min, body.active, body.sort_order, body.addon_type),
    )
    sid = cur.lastrowid
    c.close()
    return {"id": sid}


@app.put("/api/services/{sid}")
def update_service(sid: int, body: ServiceIn, admin=Depends(require_admin)):
    if body.addon_type not in {"service", "per_nail", "retail", "addon"}:
        raise HTTPException(400, "addon_type must be service, per_nail, retail, or addon")
    c = db()
    cur = c.execute(
        """
        UPDATE services
        SET name=?, category=?, description=?, price_from=?, duration_min=?, active=?, sort_order=?, addon_type=?
        WHERE id=?
        """,
        (body.name.strip(), body.category.strip(), body.description, body.price_from, body.duration_min, body.active, body.sort_order, body.addon_type, sid),
    )
    c.close()
    if cur.rowcount == 0:
        raise HTTPException(404, "Service not found")
    return {"ok": True}


@app.delete("/api/services/{sid}")
def delete_service(sid: int, admin=Depends(require_admin)):
    c = db()
    c.execute("UPDATE services SET active=0 WHERE id=?", (sid,))
    c.close()
    return {"ok": True}


# ---------- Nail Art Catalog ----------
@app.get("/api/nail-art")
def list_nail_art(restraint: Optional[str] = None, active: Optional[int] = 1):
    c = db()
    if restraint:
        rows = c.execute(
            "SELECT * FROM nail_art_catalog WHERE active=? AND restraint_level=? ORDER BY sort_order, id",
            (active, restraint),
        ).fetchall()
    else:
        rows = c.execute(
            "SELECT * FROM nail_art_catalog WHERE active=? ORDER BY sort_order, id", (active,)
        ).fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.post("/api/nail-art")
def create_nail_art(body: dict, admin=Depends(require_admin)):
    c = db()
    cur = c.execute(
        "INSERT INTO nail_art_catalog(name, restraint_level, description, price_from, image_url, active, sort_order) VALUES(?, ?, ?, ?, ?, ?, ?)",
        (body.get("name", ""), body.get("restraint_level", "Bare/Sheer"), body.get("description"), body.get("price_from"), body.get("image_url"), body.get("active", 1), body.get("sort_order", 0)),
    )
    nid = cur.lastrowid
    c.close()
    return {"id": nid}


@app.put("/api/nail-art/{nid}")
def update_nail_art(nid: int, body: dict, admin=Depends(require_admin)):
    c = db()
    c.execute(
        "UPDATE nail_art_catalog SET name=?, restraint_level=?, description=?, price_from=?, image_url=?, active=?, sort_order=? WHERE id=?",
        (body.get("name"), body.get("restraint_level"), body.get("description"), body.get("price_from"), body.get("image_url"), body.get("active", 1), body.get("sort_order", 0), nid),
    )
    c.close()
    return {"ok": True}


@app.delete("/api/nail-art/{nid}")
def delete_nail_art(nid: int, admin=Depends(require_admin)):
    c = db()
    c.execute("UPDATE nail_art_catalog SET active=0 WHERE id=?", (nid,))
    c.close()
    return {"ok": True}


# ---------- Testimonials ----------
@app.get("/api/testimonials")
def list_testimonials(approved: Optional[int] = 1, featured: Optional[int] = None):
    c = db()
    q = "SELECT * FROM testimonials WHERE approved=?"
    params = [approved]
    if featured is not None:
        q += " AND featured=?"
        params.append(featured)
    q += " ORDER BY created_at DESC"
    rows = c.execute(q, params).fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.post("/api/testimonials")
def submit_testimonial(body: dict):
    c = db()
    cur = c.execute(
        "INSERT INTO testimonials(client_name, client_phone, media_type, media_url, caption, approved, featured, created_at) VALUES(?, ?, ?, ?, ?, 0, 0, ?)",
        (body.get("client_name"), body.get("client_phone"), body.get("media_type", "photo"), body.get("media_url"), body.get("caption"), now_iso()),
    )
    tid = cur.lastrowid
    c.close()
    return {"id": tid, "status": "pending_approval"}


@app.get("/api/testimonials/pending")
def list_pending_testimonials(admin=Depends(require_admin)):
    c = db()
    rows = c.execute("SELECT * FROM testimonials WHERE approved=0 ORDER BY created_at DESC").fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.patch("/api/testimonials/{tid}")
def update_testimonial(tid: int, body: dict, admin=Depends(require_admin)):
    c = db()
    c.execute(
        "UPDATE testimonials SET approved=?, featured=?, caption=? WHERE id=?",
        (body.get("approved", 0), body.get("featured", 0), body.get("caption"), tid),
    )
    c.close()
    return {"ok": True}


@app.delete("/api/testimonials/{tid}")
def delete_testimonial(tid: int, admin=Depends(require_admin)):
    c = db()
    c.execute("DELETE FROM testimonials WHERE id=?", (tid,))
    c.close()
    return {"ok": True}


# ---------- Loyalty Points ----------
@app.get("/api/loyalty/lookup")
def lookup_loyalty(phone: str = Query(...)):
    c = db()
    client = c.execute("SELECT id, name FROM clients WHERE phone=?", (phone,)).fetchone()
    if not client:
        c.close()
        raise HTTPException(404, "Client not found")
    row = c.execute("SELECT * FROM loyalty_points WHERE client_id=?", (client["id"],)).fetchone()
    c.close()
    if not row:
        return {"client_name": client["name"], "points": 0, "stamps": 0}
    return {"client_name": client["name"], "points": row["points"], "stamps": row["stamps"]}


@app.get("/api/loyalty/{client_id}")
def get_loyalty(client_id: int):
    c = db()
    row = c.execute("SELECT * FROM loyalty_points WHERE client_id=?", (client_id,)).fetchone()
    if not row:
        c.execute(
            "INSERT INTO loyalty_points(client_id, points, stamps, created_at, updated_at) VALUES(?, 0, 0, ?, ?)",
            (client_id, now_iso(), now_iso()),
        )
        row = c.execute("SELECT * FROM loyalty_points WHERE client_id=?", (client_id,)).fetchone()
    c.close()
    return dict(row)


@app.post("/api/loyalty/earn")
def earn_loyalty(body: dict, admin=Depends(require_admin)):
    client_id = body.get("client_id")
    points = int(body.get("points", 100))
    if not client_id:
        raise HTTPException(400, "client_id required")
    c = db()
    row = c.execute("SELECT * FROM loyalty_points WHERE client_id=?", (client_id,)).fetchone()
    if not row:
        c.execute(
            "INSERT INTO loyalty_points(client_id, points, stamps, created_at, updated_at) VALUES(?, ?, 1, ?, ?)",
            (client_id, points, now_iso(), now_iso()),
        )
    else:
        new_points = row["points"] + points
        new_stamps = row["stamps"] + 1
        c.execute(
            "UPDATE loyalty_points SET points=?, stamps=?, updated_at=? WHERE client_id=?",
            (new_points, new_stamps, now_iso(), client_id),
        )
    c.close()
    return {"ok": True, "points_earned": points}


# ---------- AI Agent Concierge ----------
@app.post("/api/agent/chat")
def agent_chat(body: dict):
    """Calm, concierge-like AI booking agent. Never invents prices or promises art styles outside catalog."""
    message = (body.get("message") or "").strip().lower()
    if not message:
        return {"reply": "Hello! I'm here to help you book a consultation or explore our nail care services. How can I assist you today?"}

    # Routing logic per quiet-luxury positioning
    if any(w in message for w in ["acrylic", "full set", "acrylics"]):
        return {
            "reply": "We do offer acrylic sets, but for lasting natural nail health I'd gently recommend our builder gel or gum gel overlays. They provide strength without the damage of traditional acrylics. Would you like to explore our overlay options?",
            "suggestion": "overlays",
        }
    if any(w in message for w in ["unsure", "don't know", "not sure", "help me choose", "guide"]):
        return {
            "reply": "No worries at all — that's what we're here for. Our Dealer's Choice Freestyle option lets your technician tailor the finish to your nails. We'll confirm your comfort boundaries (sheer vs. opaque, length, sensitivity) before booking. Would you like to go with Freestyle?",
            "suggestion": "freestyle",
        }
    if any(w in message for w in ["price", "cost", "how much"]):
        return {
            "reply": "Our services start from KSh 300 (nail polish) up to KSh 4,700 (long gumgel extensions). I'd recommend browsing our Signature Care menu for exact pricing, or booking a consultation so Joane can give you a personalised estimate. Shall I help you book?",
            "suggestion": "menu",
        }
    if any(w in message for w in ["bridal", "wedding", "bulk", "press-on bulk"]):
        return {
            "reply": "For bridal, wedding, or bulk press-on requests, I'll connect you directly with Joane for a personalised consultation. These deserve special attention. Shall I share her WhatsApp?",
            "suggestion": "human_handoff",
        }
    if any(w in message for w in ["book", "appointment", "schedule", "reserve"]):
        return {
            "reply": "I'd love to help you book! Our 3-step process is: 1) Choose your service, 2) Pick your finish or add-on, 3) Select your time. You can also say 'Unsure? We'll guide you' if you'd like help choosing. Ready to start?",
            "suggestion": "booking",
        }
    if any(w in message for w in ["hello", "hi", "hey", "good morning", "good afternoon"]):
        return {
            "reply": "Hello! Welcome to Joane's Nails. I'm your concierge — calm, here to help, never pushy. Whether it's your first visit or your fiftieth, I'm happy to guide you through our nail care services or help you book. What can I do for you?",
            "suggestion": "greeting",
        }
    return {
        "reply": "Thank you for your message. I'm here to help with nail care services, booking, or any questions about our studio. Feel free to ask about overlays, manicures, pedicures, or our loyalty rewards program. How can I assist?",
        "suggestion": "general",
    }


# ---------- Staff ----------
@app.get("/api/staff")
def list_staff(active: Optional[int] = None):
    c = db()
    if active is None:
        rows = c.execute("SELECT * FROM staff ORDER BY id").fetchall()
    else:
        rows = c.execute("SELECT * FROM staff WHERE active=? ORDER BY id", (active,)).fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.put("/api/staff/{sid}")
def update_staff(sid: int, body: StaffIn, admin=Depends(require_admin)):
    c = db()
    c.execute("UPDATE staff SET name=?, role=?, active=? WHERE id=?", (body.name, body.role, body.active, sid))
    c.close()
    return {"ok": True}


# ---------- Availability & Blocked Times ----------
@app.get("/api/availability")
def get_availability(staff_id: Optional[int] = None):
    c = db()
    if staff_id:
        rows = c.execute("SELECT * FROM availability WHERE staff_id=? ORDER BY weekday, start_time", (staff_id,)).fetchall()
    else:
        rows = c.execute("SELECT * FROM availability ORDER BY staff_id, weekday, start_time").fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.post("/api/availability")
def set_availability(body: AvailabilityIn, admin=Depends(require_admin)):
    try:
        st_t = datetime.time.fromisoformat(body.start_time)
        en_t = datetime.time.fromisoformat(body.end_time)
    except ValueError as exc:
        raise HTTPException(400, "Invalid time format, use HH:MM") from exc
    if en_t <= st_t:
        raise HTTPException(400, "End time must be after start time")

    c = db()
    sid = body.staff_id or get_primary_staff_id(c)
    cur = c.execute(
        "INSERT INTO availability(staff_id, weekday, start_time, end_time) VALUES(?, ?, ?, ?)",
        (sid, body.weekday, body.start_time[:5], body.end_time[:5]),
    )
    aid = cur.lastrowid
    c.close()
    return {"id": aid, "ok": True}


@app.put("/api/availability/{aid}")
def update_availability(aid: int, body: AvailabilityIn, admin=Depends(require_admin)):
    try:
        st_t = datetime.time.fromisoformat(body.start_time)
        en_t = datetime.time.fromisoformat(body.end_time)
    except ValueError as exc:
        raise HTTPException(400, "Invalid time format, use HH:MM") from exc
    if en_t <= st_t:
        raise HTTPException(400, "End time must be after start time")

    c = db()
    cur = c.execute(
        "UPDATE availability SET weekday=?, start_time=?, end_time=? WHERE id=?",
        (body.weekday, body.start_time[:5], body.end_time[:5], aid),
    )
    c.close()
    if cur.rowcount == 0:
        raise HTTPException(404, "Availability row not found")
    return {"ok": True}


@app.delete("/api/availability/{aid}")
def del_availability(aid: int, admin=Depends(require_admin)):
    c = db()
    c.execute("DELETE FROM availability WHERE id=?", (aid,))
    c.close()
    return {"ok": True}


@app.get("/api/blocked-times")
def list_blocked_times(admin=Depends(require_admin)):
    c = db()
    rows = c.execute("SELECT * FROM blocked_times ORDER BY start_at DESC").fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.post("/api/blocked-times")
def create_blocked_time(body: BlockedTimeIn, admin=Depends(require_admin)):
    s_dt = parse_dt(body.start_at)
    e_dt = parse_dt(body.end_at)
    if e_dt <= s_dt:
        raise HTTPException(400, "Blocked end time must be after start time")
    c = db()
    sid = body.staff_id or get_primary_staff_id(c)
    cur = c.execute(
        "INSERT INTO blocked_times(staff_id, start_at, end_at, reason) VALUES(?, ?, ?, ?)",
        (sid, s_dt.isoformat(timespec="minutes"), e_dt.isoformat(timespec="minutes"), body.reason),
    )
    bid = cur.lastrowid
    c.close()
    return {"id": bid, "ok": True}


@app.delete("/api/blocked-times/{bid}")
def delete_blocked_time(bid: int, admin=Depends(require_admin)):
    c = db()
    c.execute("DELETE FROM blocked_times WHERE id=?", (bid,))
    c.close()
    return {"ok": True}


def compute_duration_and_extras(c: sqlite3.Connection, main_service: sqlite3.Row, extras_in: List[ExtraSelectionIn]):
    base_price = float(main_service["price_from"] or 0)
    base_dur = int(main_service["duration_min"] or 30)
    extras_total = 0.0
    extra_dur = 0
    resolved_extras = []

    for item in extras_in:
        svc = c.execute("SELECT * FROM services WHERE id=? AND active=1", (item.service_id,)).fetchone()
        if not svc:
            raise HTTPException(404, f"Add-on service #{item.service_id} not found")
        unit = float(svc["price_from"] or 0)
        qty = int(item.qty)
        subtotal = round(unit * qty, 2)
        extras_total += subtotal
        addon_type = svc["addon_type"] or "service"
        if addon_type == "per_nail":
            # Cap art time sensibly so 10 nails doesn't push a slot to 4 hours
            extra_dur += min(int(svc["duration_min"] or 5) * qty, 45)
        elif addon_type == "service":
            extra_dur += int(svc["duration_min"] or 0) * qty
        resolved_extras.append(
            {
                "service_id": svc["id"],
                "name": svc["name"],
                "qty": qty,
                "unit_price": unit,
                "subtotal": subtotal,
                "addon_type": addon_type,
            }
        )

    total_dur = max(15, base_dur + extra_dur)
    return base_price, round(extras_total, 2), total_dur, resolved_extras


def has_schedule_conflict(
    c: sqlite3.Connection,
    staff_id: int,
    start_dt: datetime.datetime,
    end_dt: datetime.datetime,
    exclude_appt_id: Optional[int] = None,
) -> bool:
    day_prefix = start_dt.date().isoformat() + "%"
    params: list = [staff_id, day_prefix]
    q = """
        SELECT id, start_at, end_at FROM appointments
        WHERE (staff_id = ? OR staff_id IS NULL)
          AND status IN ('pending', 'confirmed')
          AND start_at LIKE ?
    """
    if exclude_appt_id is not None:
        q += " AND id != ?"
        params.append(exclude_appt_id)
    for a in c.execute(q, params).fetchall():
        a_s = parse_dt(a["start_at"])
        a_e = parse_dt(a["end_at"])
        if not (end_dt <= a_s or start_dt >= a_e):
            return True

    for b in c.execute(
        "SELECT start_at, end_at FROM blocked_times WHERE (staff_id = ? OR staff_id IS NULL) AND start_at < ? AND end_at > ?",
        (staff_id, end_dt.isoformat(timespec="minutes"), start_dt.isoformat(timespec="minutes")),
    ).fetchall():
        b_s = parse_dt(b["start_at"])
        b_e = parse_dt(b["end_at"])
        if not (end_dt <= b_s or start_dt >= b_e):
            return True

    return False


@app.get("/api/slots")
def get_slots(date: str, service_id: int, extra_duration: int = Query(0, ge=0, le=180)):
    try:
        target_date = datetime.date.fromisoformat(date)
    except ValueError as exc:
        raise HTTPException(400, "Invalid date format, use YYYY-MM-DD") from exc

    c = db()
    svc = c.execute("SELECT * FROM services WHERE id=? AND active=1", (service_id,)).fetchone()
    if not svc:
        c.close()
        raise HTTPException(404, "Service not found")

    dur = max(15, int(svc["duration_min"] or 30) + extra_duration)
    settings = get_settings_map(c)
    gran = max(15, int(settings.get("slot_granularity") or 30))
    sid = get_primary_staff_id(c)
    st = c.execute("SELECT id, name FROM staff WHERE id=?", (sid,)).fetchone()
    avs = c.execute(
        "SELECT start_time, end_time FROM availability WHERE staff_id=? AND weekday=? ORDER BY start_time",
        (sid, target_date.weekday()),
    ).fetchall()

    now_local = now_nairobi()
    # Require at least 30 minutes lead time for same-day appointments
    earliest = now_local + datetime.timedelta(minutes=30)

    slots = []
    seen = set()
    for av in avs:
        t = datetime.time.fromisoformat(av["start_time"])
        end_t = datetime.time.fromisoformat(av["end_time"])
        cur = datetime.datetime.combine(target_date, t)
        end_dt = datetime.datetime.combine(target_date, end_t)
        while cur + datetime.timedelta(minutes=dur) <= end_dt:
            slot_end = cur + datetime.timedelta(minutes=dur)
            slot_str = cur.strftime("%H:%M")
            if slot_str not in seen and cur >= earliest:
                if not has_schedule_conflict(c, sid, cur, slot_end):
                    seen.add(slot_str)
                    slots.append(
                        {
                            "time": slot_str,
                            "end_time": slot_end.strftime("%H:%M"),
                            "staff": [{"staff_id": st["id"], "staff_name": st["name"]}],
                        }
                    )
            cur += datetime.timedelta(minutes=gran)

    c.close()
    return {"date": date, "service_id": service_id, "duration_min": dur, "slots": slots}


# ---------- Clients ----------
@app.get("/api/clients")
def list_clients(admin=Depends(require_admin)):
    c = db()
    rows = c.execute(
        """
        SELECT cl.*,
               COUNT(a.id) AS visits_count,
               COALESCE(SUM(CASE WHEN a.status IN ('confirmed', 'completed') THEN a.estimated_total ELSE 0 END), 0) AS total_spent,
               MAX(a.start_at) AS last_visit
        FROM clients cl
        LEFT JOIN appointments a ON a.client_id = cl.id
        GROUP BY cl.id
        ORDER BY cl.id DESC
        """
    ).fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.post("/api/clients")
def create_client(body: ClientIn, admin=Depends(require_admin)):
    phone = normalize_phone(body.phone)
    c = db()
    existing = c.execute("SELECT id FROM clients WHERE phone=?", (phone,)).fetchone()
    if existing:
        cid = existing["id"]
        c.execute(
            "UPDATE clients SET name=?, email=COALESCE(?, email), notes=COALESCE(?, notes) WHERE id=?",
            (body.name.strip(), body.email, body.notes, cid),
        )
    else:
        cur = c.execute(
            "INSERT INTO clients(name, phone, email, notes, created_at) VALUES(?, ?, ?, ?, ?)",
            (body.name.strip(), phone, body.email, body.notes, now_iso()),
        )
        cid = cur.lastrowid
    c.close()
    return {"id": cid}


@app.get("/api/clients/{cid}")
def get_client(cid: int, admin=Depends(require_admin)):
    c = db()
    row = c.execute("SELECT * FROM clients WHERE id=?", (cid,)).fetchone()
    if not row:
        c.close()
        raise HTTPException(404, "Client not found")
    appts = c.execute(
        """
        SELECT a.*, s.name AS service_name
        FROM appointments a
        JOIN services s ON s.id = a.service_id
        WHERE a.client_id = ?
        ORDER BY a.start_at DESC
        """,
        (cid,),
    ).fetchall()
    c.close()
    return {"client": dict(row), "appointments": [enrich_appointment_row(r) for r in appts]}


# ---------- Appointments ----------
@app.post("/api/appointments")
def create_appointment(body: AppointmentIn):
    if body.visit_type not in {"studio", "house_call"}:
        raise HTTPException(400, "visit_type must be studio or house_call")

    phone = normalize_phone(body.client_phone)
    if len(phone_digits_only(phone)) < 9:
        raise HTTPException(400, "Please enter a valid WhatsApp phone number")

    start = parse_dt(body.start_at)
    if start < now_nairobi():
        raise HTTPException(400, "Cannot book an appointment in the past")

    c = db()
    try:
        c.execute("BEGIN IMMEDIATE")
        svc = c.execute("SELECT * FROM services WHERE id=? AND active=1", (body.service_id,)).fetchone()
        if not svc:
            raise HTTPException(404, "Selected service is no longer available")

        base_price, extras_total, total_dur, resolved_extras = compute_duration_and_extras(c, svc, body.extras)
        end = start + datetime.timedelta(minutes=total_dur)

        sid = get_primary_staff_id(c)
        avs = c.execute(
            "SELECT start_time, end_time FROM availability WHERE staff_id=? AND weekday=?",
            (sid, start.weekday()),
        ).fetchall()
        in_hours = False
        for av in avs:
            a_s = datetime.time.fromisoformat(av["start_time"])
            a_e = datetime.time.fromisoformat(av["end_time"])
            if a_s <= start.time() and end.time() <= a_e and start.date() == end.date():
                in_hours = True
                break
        if not in_hours:
            raise HTTPException(409, "That time is outside studio appointment hours")

        if has_schedule_conflict(c, sid, start, end):
            raise HTTPException(409, "That time slot was just reserved. Please pick another time.")

        existing = c.execute("SELECT id FROM clients WHERE phone=?", (phone,)).fetchone()
        if existing:
            cid = existing["id"]
            c.execute(
                "UPDATE clients SET name=?, email=COALESCE(?, email) WHERE id=?",
                (body.client_name.strip(), body.client_email, cid),
            )
        else:
            cur = c.execute(
                "INSERT INTO clients(name, phone, email, created_at) VALUES(?, ?, ?, ?)",
                (body.client_name.strip(), phone, body.client_email, now_iso()),
            )
            cid = cur.lastrowid

        ref_code = generate_reference_code(c, start.date().isoformat())
        est_total = round(base_price + extras_total, 2)
        ts = now_iso()

        cur = c.execute(
            """
            INSERT INTO appointments(
                reference_code, client_id, service_id, staff_id,
                start_at, end_at, status, visit_type, location_details,
                nail_shape, selected_design, extras_json,
                base_price, extras_total, transport_fee, estimated_total,
                total_duration_min, notes, created_at, updated_at
            )
            VALUES(?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
            """,
            (
                ref_code,
                cid,
                body.service_id,
                sid,
                start.isoformat(timespec="minutes"),
                end.isoformat(timespec="minutes"),
                body.visit_type,
                (body.location_details or "").strip() or None,
                (body.nail_shape or "Almond").strip(),
                (body.selected_design or "").strip() or None,
                json.dumps(resolved_extras),
                base_price,
                extras_total,
                est_total,
                total_dur,
                (body.notes or "").strip() or None,
                ts,
                ts,
            ),
        )
        aid = cur.lastrowid

        appt_row = c.execute(
            """
            SELECT a.*, cl.name AS client_name, cl.phone AS client_phone, cl.email AS client_email,
                   s.name AS service_name, st.name AS staff_name
            FROM appointments a
            JOIN clients cl ON cl.id = a.client_id
            JOIN services s ON s.id = a.service_id
            LEFT JOIN staff st ON st.id = a.staff_id
            WHERE a.id = ?
            """,
            (aid,),
        ).fetchone()
        settings = get_settings_map(c)
        tpl = c.execute("SELECT body FROM message_templates WHERE key='booking_received'").fetchone()
        c.execute("COMMIT")
    except HTTPException:
        c.execute("ROLLBACK")
        c.close()
        raise
    except Exception as exc:
        c.execute("ROLLBACK")
        c.close()
        raise HTTPException(500, f"Could not create appointment: {exc}") from exc

    c.close()
    appt = enrich_appointment_row(appt_row)
    wa_tpl = (
        tpl["body"]
        if tpl
        else "Hi {salon}! I requested booking {ref} for {service} on {date} at {time}."
    )
    # Client -> Salon message for instant WhatsApp confirmation request
    client_to_salon_msg = (
        f"Hi {settings.get('salon_name', 'Joane\'s Nails')}! I just requested an appointment ✨\n"
        f"Ref: {appt['reference_code']}\n"
        f"Name: {appt['client_name']}\n"
        f"Phone: {appt['client_phone']}\n"
        f"Service: {appt['service_name']}\n"
        + (f"Extras: {format_extras_summary(appt['extras'])}\n" if appt["extras"] else "")
        + f"Shape: {appt.get('nail_shape') or 'Almond'}\n"
        + (f"Design: {appt['selected_design']}\n" if appt.get("selected_design") else "")
        + f"Date & Time: {appt['start_at'].replace('T', ' at ')}\n"
        + f"Visit: {'In-Studio (Kihunguro)' if appt['visit_type'] == 'studio' else 'House Call — ' + (appt.get('location_details') or 'share location')}\n"
        + f"Estimated Total: KSh {format_currency(appt['estimated_total'])}"
        + ("\n(Transport fee to be agreed upon)" if appt["visit_type"] == "house_call" else "")
        + (f"\nNotes: {appt['notes']}" if appt.get("notes") else "")
        + "\nPlease confirm my slot. Thank you!"
    )
    appt["whatsapp_url"] = build_wa_url(settings.get("whatsapp", "+254707619184"), client_to_salon_msg)
    appt["whatsapp_message"] = client_to_salon_msg
    appt["confirmation_template_preview"] = render_template_text(wa_tpl, appt, settings)
    return appt


@app.get("/api/bookings/lookup")
def lookup_booking(ref: str = Query(..., min_length=4), phone: str = Query(..., min_length=6)):
    c = db()
    row = c.execute(
        """
        SELECT a.*, cl.name AS client_name, cl.phone AS client_phone, s.name AS service_name
        FROM appointments a
        JOIN clients cl ON cl.id = a.client_id
        JOIN services s ON s.id = a.service_id
        WHERE upper(a.reference_code) = upper(?)
        """,
        (ref.strip(),),
    ).fetchone()
    settings = get_settings_map(c)
    c.close()
    if not row:
        raise HTTPException(404, "No booking found with that reference code")

    stored_digits = phone_digits_only(row["client_phone"])
    given_digits = phone_digits_only(phone)
    if len(given_digits) < 6 or not stored_digits.endswith(given_digits[-7:]):
        raise HTTPException(403, "Phone number does not match that booking reference")

    appt = enrich_appointment_row(row)
    msg = (
        f"Hi {settings.get('salon_name', 'Joane\'s Nails')}, checking on my booking {appt['reference_code']} "
        f"({appt['service_name']} on {appt['start_at'].replace('T', ' at ')})."
    )
    return {
        "reference_code": appt["reference_code"],
        "status": appt["status"],
        "client_name": appt["client_name"],
        "service_name": appt["service_name"],
        "start_at": appt["start_at"],
        "end_at": appt["end_at"],
        "visit_type": appt["visit_type"],
        "location_details": appt["location_details"],
        "nail_shape": appt["nail_shape"],
        "selected_design": appt["selected_design"],
        "extras": appt["extras"],
        "base_price": appt["base_price"],
        "extras_total": appt["extras_total"],
        "transport_fee": appt["transport_fee"],
        "estimated_total": appt["estimated_total"],
        "total_duration_min": appt["total_duration_min"],
        "whatsapp_url": build_wa_url(settings.get("whatsapp", "+254707619184"), msg),
    }


@app.get("/api/appointments/{aid}/ics")
def download_ics(aid: int, ref: str = Query(...)):
    c = db()
    row = c.execute(
        """
        SELECT a.*, cl.name AS client_name, s.name AS service_name
        FROM appointments a
        JOIN clients cl ON cl.id = a.client_id
        JOIN services s ON s.id = a.service_id
        WHERE a.id = ? AND upper(a.reference_code) = upper(?)
        """,
        (aid, ref.strip()),
    ).fetchone()
    settings = get_settings_map(c)
    c.close()
    if not row:
        raise HTTPException(404, "Appointment not found")

    s_dt = parse_dt(row["start_at"])
    e_dt = parse_dt(row["end_at"])
    fmt = "%Y%m%dT%H%M%S"
    loc = (
        settings.get("address", "Kihunguro, next to Leestar Supermarket, stall no 11")
        if row["visit_type"] == "studio"
        else f"House Call: {row['location_details'] or 'TBD'}"
    )
    desc = f"Ref: {row['reference_code']}\\nService: {row['service_name']}\\nEstimated Total: KSh {format_currency(row['estimated_total'])}\\nWhatsApp: {settings.get('whatsapp', '+254707619184')}"
    ics = (
        "BEGIN:VCALENDAR\r\n"
        "VERSION:2.0\r\n"
        "PRODID:-//Joane's Nails//Booking//EN\r\n"
        "BEGIN:VEVENT\r\n"
        f"UID:{row['reference_code']}@joanesnails\r\n"
        f"DTSTAMP:{now_nairobi().strftime(fmt)}\r\n"
        f"DTSTART;TZID=Africa/Nairobi:{s_dt.strftime(fmt)}\r\n"
        f"DTEND;TZID=Africa/Nairobi:{e_dt.strftime(fmt)}\r\n"
        f"SUMMARY:Joane's Nails — {row['service_name']}\r\n"
        f"LOCATION:{loc}\r\n"
        f"DESCRIPTION:{desc}\r\n"
        "END:VEVENT\r\n"
        "END:VCALENDAR\r\n"
    )
    return Response(
        content=ics,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{row["reference_code"]}.ics"'},
    )


@app.get("/api/appointments")
def list_appointments(
    status: Optional[str] = None,
    date: Optional[str] = None,
    search: Optional[str] = None,
    admin=Depends(require_admin),
):
    c = db()
    q = """
        SELECT a.*, cl.name AS client_name, cl.phone AS client_phone, cl.email AS client_email,
               s.name AS service_name, s.duration_min, st.name AS staff_name
        FROM appointments a
        JOIN clients cl ON cl.id = a.client_id
        JOIN services s ON s.id = a.service_id
        LEFT JOIN staff st ON st.id = a.staff_id
        WHERE 1=1
    """
    params = []
    if status:
        q += " AND a.status = ?"
        params.append(status)
    if date:
        q += " AND a.start_at LIKE ?"
        params.append(date + "%")
    if search:
        like = f"%{search.strip()}%"
        q += " AND (cl.name LIKE ? OR cl.phone LIKE ? OR a.reference_code LIKE ? OR s.name LIKE ?)"
        params.extend([like, like, like, like])
    q += " ORDER BY a.start_at ASC"
    rows = c.execute(q, params).fetchall()
    c.close()
    return [enrich_appointment_row(r) for r in rows]


@app.get("/api/appointments/{aid}")
def get_appointment(aid: int, admin=Depends(require_admin)):
    c = db()
    row = c.execute(
        """
        SELECT a.*, cl.name AS client_name, cl.phone AS client_phone, cl.email AS client_email,
               s.name AS service_name, st.name AS staff_name
        FROM appointments a
        JOIN clients cl ON cl.id = a.client_id
        JOIN services s ON s.id = a.service_id
        LEFT JOIN staff st ON st.id = a.staff_id
        WHERE a.id = ?
        """,
        (aid,),
    ).fetchone()
    c.close()
    if not row:
        raise HTTPException(404, "Appointment not found")
    return enrich_appointment_row(row)


@app.get("/api/appointments/{aid}/whatsapp")
def appointment_whatsapp(
    aid: int,
    template: str = Query("booking_confirmed"),
    admin=Depends(require_admin),
):
    c = db()
    row = c.execute(
        """
        SELECT a.*, cl.name AS client_name, cl.phone AS client_phone, s.name AS service_name
        FROM appointments a
        JOIN clients cl ON cl.id = a.client_id
        JOIN services s ON s.id = a.service_id
        WHERE a.id = ?
        """,
        (aid,),
    ).fetchone()
    if not row:
        c.close()
        raise HTTPException(404, "Appointment not found")
    tpl = c.execute("SELECT body FROM message_templates WHERE key=?", (template,)).fetchone()
    if not tpl:
        c.close()
        raise HTTPException(404, f"Template '{template}' not found")
    settings = get_settings_map(c)
    c.close()

    appt = enrich_appointment_row(row)
    msg = render_template_text(tpl["body"], appt, settings)
    return {
        "template": template,
        "message": msg,
        "url": build_wa_url(appt["client_phone"], msg),
    }


@app.patch("/api/appointments/{aid}")
def update_appointment(aid: int, body: AppointmentUpdate, admin=Depends(require_admin)):
    c = db()
    try:
        c.execute("BEGIN IMMEDIATE")
        row = c.execute("SELECT * FROM appointments WHERE id=?", (aid,)).fetchone()
        if not row:
            raise HTTPException(404, "Appointment not found")

        status = body.status if body.status is not None else row["status"]
        if status not in VALID_STATUSES:
            raise HTTPException(400, f"Invalid status. Allowed: {sorted(VALID_STATUSES)}")

        staff_id = body.staff_id if body.staff_id is not None else row["staff_id"]
        start_at = body.start_at if body.start_at is not None else row["start_at"]
        visit_type = body.visit_type if body.visit_type is not None else row["visit_type"]
        if visit_type not in {"studio", "house_call"}:
            raise HTTPException(400, "visit_type must be studio or house_call")

        location_details = body.location_details if body.location_details is not None else row["location_details"]
        transport_fee = body.transport_fee if body.transport_fee is not None else row["transport_fee"]
        notes = body.notes if body.notes is not None else row["notes"]

        dur = int(row["total_duration_min"] or 30)
        start_dt = parse_dt(start_at)
        end_dt = start_dt + datetime.timedelta(minutes=dur)

        if status in ACTIVE_BLOCKING_STATUSES and staff_id is not None:
            if has_schedule_conflict(c, staff_id, start_dt, end_dt, exclude_appt_id=aid):
                raise HTTPException(409, "That new time conflicts with another active appointment or blocked time")

        est_total = round(float(row["base_price"] or 0) + float(row["extras_total"] or 0) + float(transport_fee or 0), 2)

        c.execute(
            """
            UPDATE appointments
            SET status=?, staff_id=?, start_at=?, end_at=?, visit_type=?,
                location_details=?, transport_fee=?, estimated_total=?, notes=?, updated_at=?
            WHERE id=?
            """,
            (
                status,
                staff_id,
                start_dt.isoformat(timespec="minutes"),
                end_dt.isoformat(timespec="minutes"),
                visit_type,
                location_details,
                transport_fee,
                est_total,
                notes,
                now_iso(),
                aid,
            ),
        )
        # Auto-earn loyalty points when appointment is marked completed
        if status == "completed" and row["status"] != "completed":
            client_id = row["client_id"]
            if client_id:
                points = max(1, int(est_total // 100))  # 1 point per KSh 100
                stamp_count = 1
                existing = c.execute(
                    "SELECT id, points, stamps FROM loyalty_points WHERE client_id=?", (client_id,)
                ).fetchone()
                if existing:
                    c.execute(
                        "UPDATE loyalty_points SET points=points+?, stamps=stamps+?, updated_at=? WHERE client_id=?",
                        (points, stamp_count, now_iso(), client_id),
                    )
                else:
                    c.execute(
                        "INSERT INTO loyalty_points(client_id, points, stamps, created_at, updated_at) VALUES(?, ?, ?, ?, ?)",
                        (client_id, points, stamp_count, now_iso(), now_iso()),
                    )

        c.execute("COMMIT")
    except HTTPException:
        c.execute("ROLLBACK")
        c.close()
        raise
    except Exception as exc:
        c.execute("ROLLBACK")
        c.close()
        raise HTTPException(500, str(exc)) from exc

    c.close()
    return {"ok": True}


@app.delete("/api/appointments/{aid}")
def delete_appointment(aid: int, admin=Depends(require_admin)):
    c = db()
    c.execute("DELETE FROM appointments WHERE id=?", (aid,))
    c.close()
    return {"ok": True}


# ---------- Dashboard ----------
@app.get("/api/dashboard")
def dashboard(admin=Depends(require_admin)):
    c = db()
    today = now_nairobi().date().isoformat()
    total_appts = c.execute("SELECT COUNT(*) n FROM appointments").fetchone()["n"]
    today_appts = c.execute(
        "SELECT COUNT(*) n FROM appointments WHERE start_at LIKE ? AND status IN ('pending', 'confirmed')",
        (today + "%",),
    ).fetchone()["n"]
    pending = c.execute("SELECT COUNT(*) n FROM appointments WHERE status='pending'").fetchone()["n"]
    confirmed = c.execute("SELECT COUNT(*) n FROM appointments WHERE status='confirmed'").fetchone()["n"]
    clients = c.execute("SELECT COUNT(*) n FROM clients").fetchone()["n"]
    expected_rev = c.execute(
        "SELECT COALESCE(SUM(estimated_total), 0) s FROM appointments WHERE status IN ('confirmed', 'completed')"
    ).fetchone()["s"]
    upcoming = c.execute(
        """
        SELECT a.*, cl.name AS client_name, cl.phone AS client_phone,
               s.name AS service_name, st.name AS staff_name
        FROM appointments a
        JOIN clients cl ON cl.id = a.client_id
        JOIN services s ON s.id = a.service_id
        LEFT JOIN staff st ON st.id = a.staff_id
        WHERE a.start_at >= ? AND a.status IN ('pending', 'confirmed')
        ORDER BY a.start_at ASC
        LIMIT 10
        """,
        (now_nairobi().isoformat(timespec="minutes"),),
    ).fetchall()
    c.close()
    return {
        "total_appointments": total_appts,
        "today_appointments": today_appts,
        "pending": pending,
        "confirmed": confirmed,
        "clients": clients,
        "expected_revenue": round(float(expected_rev or 0), 2),
        "upcoming": [enrich_appointment_row(r) for r in upcoming],
    }


# ---------- Templates ----------
@app.get("/api/templates")
def list_templates(admin=Depends(require_admin)):
    c = db()
    rows = c.execute("SELECT * FROM message_templates ORDER BY id").fetchall()
    c.close()
    return [dict(r) for r in rows]


@app.put("/api/templates/{key}")
def update_template(key: str, body: TemplateUpdate, admin=Depends(require_admin)):
    c = db()
    cur = c.execute("UPDATE message_templates SET body=? WHERE key=?", (body.body.strip(), key))
    c.close()
    if cur.rowcount == 0:
        raise HTTPException(404, "Template not found")
    return {"ok": True}


# ---------- WhatsApp ----------
@app.get("/api/whatsapp/link")
def whatsapp_link(message: str, phone: Optional[str] = None):
    c = db()
    settings = get_settings_map(c)
    c.close()
    p = phone or settings.get("whatsapp", "+254707619184")
    return {"url": build_wa_url(p, message)}


# ---------- Static / Pages ----------
@app.get("/")
def root():
    return FileResponse(os.path.join(ROOT, "index.html"))


@app.get("/admin")
def admin_page():
    return FileResponse(os.path.join(ROOT, "admin.html"))


@app.get("/book")
def book_page():
    return FileResponse(os.path.join(ROOT, "index.html"))


app.mount("/css", StaticFiles(directory=os.path.join(ROOT, "css")), name="css")
app.mount("/js", StaticFiles(directory=os.path.join(ROOT, "js")), name="js")
app.mount("/assets", StaticFiles(directory=os.path.join(ROOT, "assets")), name="assets")

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
