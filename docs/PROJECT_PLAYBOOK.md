# Joane's Nails — Project Playbook
**Appointment Booking & Salon Management Website**
Saved: 2026-12-29 · Working directory: `/home/kryptikon/DEV/NailSalon`

This file is the single source of truth for extracted business data, research, design decisions, architecture, and execution steps. Keep it updated as the project evolves.

---

## 1. Extracted Data

### 1.1 Business & Contact (from `RawImportz/Joane's Nails Client data.jpg` — WhatsApp Business profile)
| Field | Value |
|---|---|
| WhatsApp / Business display name | Joane LC CCI |
| Brand name on price list / logo | Joane's Nails (JN) |
| Phone / WhatsApp Business | +254 707 619184 (`254707619184`) |
| Policy | **Strictly by appointment only** (no walk-ins) |
| Location | Kihunguro, next to Leestar Supermarket, stall no 11 |
| Instagram | [@joanes_nailske](https://www.instagram.com/joanes_nailske/) · 506 followers |
| Business categories | Nail Salon, Beauty, cosmetic & personal care, Accessories |
| Account type | WhatsApp Business |

**Services described in profile bio:**
1. Manicures (Gel, Nail Polish, Tips, Press-ons & Overlays)
2. Pedicures (Gel, Nail Polish, Press-ons, Tips & Nail reconstruction)
3. Nail & Footcare products

### 1.2 Price List (from `RawImportz/Joane's Nails Price list.jpg`) — currency KSh (KES)
**Manicures**
- Gel Manicure — KSh 700
- Basic Manicure — KSh 500
- Removal Manicure — KSh 300

**Overlays**
- Overlays (Builder) — KSh 1,200
- Builder Refill — KSh 900
- Overlays (Gumgel) — KSh 1,700
- Gumgel Refill — KSh 1,050
- Overlay Extensions (Gumgel) – Short — KSh 2,700
- Overlay Extensions (Gumgel) – Medium — KSh 3,700
- Overlay Extensions (Gumgel) – Long — KSh 4,700
- Press-On Nails — KSh 1,200

**Pedicures**
- Pedigels (Half) — KSh 1,000
- Pedigels (Full) — KSh 1,400
- Pedi-Polish (Half) — KSh 700
- Pedi-Polish (Full) — KSh 900
- Nail Polish — KSh 300

**Extras**
- Chrome, Marble, Foil & Freehand (per nail) — KSh 50
- French, Ombre, Line Art & Cat Eye (per nail) — KSh 100
- 3D Nail Art (per nail) — KSh 200
- Cuticle Oil (5ml) — KSh 300
- Cuticle Oil (10ml) — KSh 600

**Footer note on price list:** *Transport is charged separately (to be agreed upon before your appointment).*

> All 21 items are seeded in `data/salon.db` → `services` table, with `addon_type` = `service` | `per_nail` | `retail`.

### 1.3 Theme & Brand Style (from logo + price list)
- **Logo (`RawImportz/logo.jpg`):** black square, gold circular arc forming "JN", champagne-gold half-disc, "NAIL CARE" micro-text. Copied to `assets/logo.jpg` (CSS also shows it in hero fallback, artist spotlight, admin login/sidebar).
- **Palette:** Obsidian `#0d0b09`, espresso card `#1d1814`, champagne silk `#f6efe4`, warm silk card `#fdfaf5`, brushed gold `#c9a15a`, gold-bright `#e1c489`, gold-deep `#8f6826`.
- **Typography:** Display — Cormorant Garamond (serif, italic accents); Body — Plus Jakarta Sans.
- **Mood:** luxury studio hybrid — dark obsidian "3D stage" for the interactive nail playground, transition to warm champagne-silk editorial for menu/booking (mirrors price-list design).
- **Logo modification allowed per user** — can retheme/recreate (e.g., SVG ring + JN monogram) if needed; current asset works in both themes.

---

## 2. Instagram Reel Research
- **Source:** https://www.instagram.com/reel/DhTdZCPpAJG/ — creator **@wesleyautomates**
- **Caption (fetched via web):** "A SLOT MACHINE ON A NAIL ARTIST SITE 🎰💅??? #nails #website #websitedesigner #nailartist #nailsalon" · ~5.9K likes · ~1.1K comments.
- **Webfetch method that worked:** plain IG reel URL returns the caption/comment text (login wall limits the rest); `https://www.instagram.com/reel/DhTdZCPpAJG/embed/` returns the embed shell (creator, 9 posts, 5,884 likes) but no video stream directly. Enough context extracted to reproduce the concept.
- **Borrowed idea → implemented in `js/slot-machine.js`:**
  - 5-reel slot-machine cabinet (one reel per finger: Thumb, Index, Middle, Ring, Pinky) with a pull lever + "Spin the reels" button.
  - Each reel spins through the 12 curated `NAIL_STYLES`; stops staggered finger-by-finger and updates the live interactive sculpted hand preview (`js/hand-preview.js`).
  - Modes: **Freestyle Mix** vs **Match All**; per-finger **Lock/Unlock**.
  - Web Audio synthesized ticks/clacks/chime (`js/audio.js`, zero audio files).
  - Result → "Book this set" carries style, suggested base service and extra keyword straight into the booking form.
  - Restyled to obsidian + gold instead of a generic slot theme.

---

## 3. Architecture (As-Built)

```
NailSalon/
├── index.html            # Public site: hero 3D, nail studio, slot machine, menu, booking, lookup, FAQ
├── admin.html            # Salon management SPA: login, dashboard, appointments, clients, services, hours, settings, templates
├── js/
│   ├── nail-styles.js    # Catalog: NAIL_FINGERS, NAIL_SHAPES, SKIN_TONES, 12 NAIL_STYLES + suggested service/extra mapping
│   ├── hand-preview.js   # InteractiveHandPreview: SVG hand, live nail rendering, shape/tone/finger controls
│   ├── slot-machine.js   # NailSlotMachine: 5-reel slot cabinet + lever + lock/match logic
│   ├── hero-3d.js        # Three.js procedural hero (CDN import, graceful fallback)
│   ├── audio.js          # StudioAudio: Web Audio synth ticks/lever/chime
│   └── app.js            # Public page glue (studio, booking flow, slots, lookup, FAQ, toast)
├── css/
│   ├── styles.css        # Luxury hybrid design system (obsidian + silk + gold)
│   └── admin.css         # Admin system styles
├── backend/main.py       # FastAPI + SQLite (stdlib sqlite3), all APIs
├── data/salon.db         # SQLite DB (WAL). Seeded with 21 services, Joane staff, availability, settings, 5 templates
├── assets/logo.jpg       # Brand logo
├── RawImportz/           # Source material (price list, client data, logo, PDFs, zips)
├── .venv/                # Python env (fastapi, uvicorn, pydantic)
└── docs/PROJECT_PLAYBOOK.md
```

### 3.1 Data Model (`data/salon.db`)
- `admins` (username `admin`, default password `admin123`, `must_change=1`; pbkdf2 hashing)
- `sessions` (bearer tokens, 7-day expiry)
- `services` (name, category, description, price_from, duration_min, active, sort_order, addon_type)
- `staff` (single active artist: **Joane — Owner & Nail Technician**)
- `clients` (name, phone normalized to +254…, email, notes)
- `availability` (staff_id, weekday 0–6, start/end; seeded Mon–Sat 09:00–19:00, Sun 10:00–16:00)
- `blocked_times` (staff_id, start_at, end_at, reason)
- `appointments` (reference_code `JN-YYYYMMDD-NNN`, client, service, staff, start/end, status pending|confirmed|completed|cancelled|no_show, visit_type studio|house_call, location, nail_shape, design, extras_json, base/extras/transport/estimated totals, duration, notes)
- `settings` (salon name, phone, WhatsApp, address, hours, slot granularity 30, currency, Instagram, transport policy, payment methods…)
- `message_templates` (`booking_received`, `booking_confirmed`, `reminder_24h`, `cancellation`, `thank_you` with `{placeholders}`)

### 3.2 API Surface (backend/main.py)
| Method & path | Purpose |
|---|---|
| `GET /api/health` | Health + Nairobi time |
| `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/change-password`, `POST /api/auth/logout` | Admin auth (Bearer token) |
| `GET /api/settings`, `PUT /api/settings/{key}` | Public read / admin write settings |
| `GET /api/services?active=1` | Service menu |
| `POST/PUT/DELETE /api/services[/{id}]` | Admin CRUD (delete = soft deactivate) |
| `GET /api/staff`, `PUT /api/staff/{id}` | Staff |
| `GET/POST/PUT/DELETE /api/availability[/{id}]` | Weekly hours |
| `GET/POST/DELETE /api/blocked-times[/{id}]` | Time blocks |
| `GET /api/slots?date=&service_id=&extra_duration=` | Deterministic free slots (30-min grid, 30-min lead time, conflict check with active appts + blocks) |
| `POST /api/appointments` | Create booking (transactional `BEGIN IMMEDIATE`, conflict + hours check, returns ref, pricing, WhatsApp confirmation link for client→salon) |
| `GET /api/bookings/lookup?ref=&phone=` | Public track booking (ref + last digits of phone) |
| `GET /api/appointments/{id}/ics?ref=` | Calendar file download |
| `GET /api/appointments` (filters status/date/search), `GET/PATCH/DELETE /api/appointments/{id}` | Admin manage |
| `GET /api/appointments/{id}/whatsapp?template=` | Render template → `wa.me` link to client |
| `GET/POST /api/clients`, `GET /api/clients/{id}` | Client CRM (visits, total spent) |
| `GET /api/dashboard` | KPIs + upcoming |
| `GET/PUT /api/templates[/{key}]` | Message templates |
| `GET /api/whatsapp/link?message=&phone=` | Generic wa.me link builder |
| `GET /`, `/admin`, `/book` + static `/css /js /assets` | Pages & assets |

### 3.3 Deterministic Booking Rules
- Timezone Africa/Nairobi (UTC+3), naive local datetimes stored as `YYYY-MM-DDTHH:MM`.
- Slot grid 30 min; minimum 30 min lead time for same-day booking; booking must fit entirely inside availability window.
- Conflicts: overlap with appointments in `pending`/`confirmed` + `blocked_times`.
- Extras pricing server-side: per-nail extras multiply unit × qty; art time capped (+45 min max total for per-nail extras); retail items add price only.
- Total = base + extras (+ transport fee added later by admin for house calls).
- Reference codes sequential per day: `JN-YYYYMMDD-001`.
- WhatsApp flow (no paid API required): client submits → gets `wa.me/254707619184?text=<full booking summary>` link → Joane receives on WhatsApp Business, confirms in admin → admin clicks "WhatsApp confirmed" which opens `wa.me/<client>?text=<rendered booking_confirmed template>`.

---

## 4. Planning Decisions & Assumptions
1. Single-artist salon (Joane only) — seeded availability Mon–Sat 09:00–19:00, Sun 10:00–16:00 (placeholders; editable in admin).
2. Durations per service are sensible defaults (15–120 min) — editable in admin; price list has no durations.
3. Payments: M-Pesa & cash (marked in FAQ; no online payment for now — site goal is booking only).
4. Reviews/gallery: price list/IG have no verifiable quotes/photos → use honest placeholder tiles (no fake reviews), source real images from @joanes_nailske later.
5. Branding: business display name "Joane LC CCI" stored in settings; customer-facing brand "Joane's Nails".
6. Email field optional; WhatsApp is primary communication channel.
7. Default admin credentials: `admin` / `admin123` (forced change banner in admin; override with env `ADMIN_PASSWORD` on first init).

---

## 5. Execution Log (Steps Done)
1. Inspected `RawImportz` assets; extracted price list (21 items), business profile (phone, location, IG, policies), logo, theme.
2. Researched reel `DhTdZCPpAJG` via webfetch — slot machine concept captured.
3. Read reference material (`live-3d-guide.pdf` → procedural Three.js hero; `pro-web-designer.zip`, `ai-scalr-kit.zip` — optional extras).
4. Built FastAPI backend + SQLite schema, seeding, booking engine, WhatsApp template rendering, admin auth (pre-existing, verified).
5. Built design system CSS (`styles.css`, `admin.css`) and interactive JS modules (`nail-styles`, `hand-preview`, `slot-machine`, `hero-3d`, `audio`) (pre-existing, verified).
6. **Completed & verified:**
   - Saved this playbook (`docs/PROJECT_PLAYBOOK.md`).
   - Rebuilt `index.html` on the luxury design system (previously a plain stripped skeleton): 3D hero + fallback, interactive nail studio (style grid, live hand, 5-reel slot machine + lever), proof ribbon, gallery, artist spotlight, editorial price menu (from API), policies, deterministic booking form with extras steppers + slot picker + live summary, booking lookup, FAQ, footer, mobile sticky bar.
   - Added `js/app.js` wiring: studio catalog → hand preview ↔ slot machine → booking form, slot availability fetch with extra duration, server-side estimate mirror, submit → ref + WhatsApp confirmation link + ICS download, lookup, audio toggle, reveal animations, toast.
   - Built `admin.html` management SPA: login, dashboard KPIs + upcoming, appointments (filters, confirm/complete/cancel, edit modal, transport fee, WhatsApp confirm/remind/thank-you), clients CRM, services CRUD, availability windows, blocked times, WhatsApp templates editor, settings, forced password-change banner.
   - End-to-end smoke test passed (slots, booking create, duplicate 409, lookup 403/200, ICS, admin auth/dashboard/templates/confirm, clients, cleanup, logout). Test data removed after test.

## 6. Next / Future Enhancements
- Replace gallery placeholders with real photos from @joanes_nailske (with permission).
- Real reviews when available (Google/Instagram).
- Optional WhatsApp Cloud API for automated reminders (currently admin-triggered `wa.me` links).
- M-Pesa STK push deposit (optional future).
- Deploy (e.g., Render/Fly/VPS) with HTTPS + persistent volume for `data/salon.db`; change default admin password.
- Logo refinement to SVG if desired.

## 7. Run & Test
```bash
cd /home/kryptikon/DEV/NailSalon
.venv/bin/python backend/main.py        # or: .venv/bin/uvicorn backend.main:app --reload --port 8000
# Public site: http://localhost:8000/    Admin: http://localhost:8000/admin
# Health:      curl http://localhost:8000/api/health
```
Default admin login: `admin` / `admin123`.

## 8. Open Questions for Owner
1. Exact opening hours & days off (current: Mon–Sat 09:00–19:00, Sun 10:00–16:00) — confirm.
2. Typical durations for each service — confirm/edit in admin.
3. Real reviews / photos for gallery — supply if available.
4. Should house calls be offered publicly? (Currently selectable as "House Call (Mobile)" with transport agreed on WhatsApp.)
5. M-Pesa number/payment policy for deposits — none online currently.

---

## 10. Premium Features Added (2026-12-30)

### 10.1 Database Schema Additions
- `loyalty_points` (client_id, points, stamps, created_at, updated_at) — tracks client loyalty
- `testimonials` (id, client_name, client_phone, media_type, media_url, caption, approved, featured, created_at) — client testimonials with approval workflow
- `nail_art_catalog` (id, name, restraint_level, description, price_from, image_url, active, sort_order) — filterable nail art catalog
- Dealer's Choice Freestyle add-on service (addon_type="addon", price TBD=0)
- 6 nail art catalog seed items across 3 restraint levels (Bare/Sheer, Micro-Minimal, Soft French)

### 10.2 New API Endpoints
- `GET/POST /api/nail-art` — List/create nail art catalog entries
- `PUT/DELETE /api/nail-art/{nid}` — Update/delete nail art entries
- `GET /api/testimonials` — List approved testimonials (optional ?featured=1)
- `POST /api/testimonials` — Submit testimonial (pending approval)
- `GET /api/testimonials/pending` — List pending testimonials (admin)
- `PATCH /api/testimonials/{tid}` — Approve/update testimonial (admin)
- `DELETE /api/testimonials/{tid}` — Delete testimonial (admin)
- `GET /api/loyalty/{client_id}` — Get loyalty points by client
- `POST /api/loyalty/earn` — Earn loyalty points (admin)
- `GET /api/loyalty/lookup` — Lookup loyalty by phone
- `POST /api/agent/chat` — AI agent concierge chat (keyword-based routing)

### 10.3 Frontend Additions
- Nail art catalog section with filter buttons (All, Bare/Sheer, Micro-Minimal, Soft French)
- Testimonials loading from API
- Loyalty lookup by phone on booking form
- AI agent concierge widget (floating button + chat panel)
- 3-step booking indicator (Service → Finish/Add-On → Time)
- "Unsure? We'll guide you" escape hatch button
- Cursor elements and page transition overlay
- Scroll reveal and parallax animations

### 10.4 Admin Panel Additions
- Testimonials approval tab (approve, feature, delete)
- Loyalty lookup tab (search by phone)
- Add-on type option in service modal (Freestyle)
- Branding updated to Joane Murungi

### 10.5 AI Agent Concierge
- Calm concierge tone, lead with nail care/overlays
- Acknowledges acrylics while recommending builder/gum gel
- Freestyle flow with comfort boundaries
- Guardrails: never invent prices, hand off custom/bridal/bulk to human
- Keyword-based routing: acrylics→overlays, unsure→freestyle, price→menu, bridal→human_handoff, book→booking
