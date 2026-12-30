/* ==========================================================================
   JOANE'S NAILS — Public Site Controller
   Wires: design studio, live hand preview, slot machine, editorial menu,
   deterministic booking form, WhatsApp confirmation, booking lookup.
   ========================================================================== */

(function () {
  "use strict";

  const state = {
    services: [],
    settings: {},
    visitType: "studio",
    extras: {}, // service_id -> qty
    selectedSlot: null,
    handState: null,
    selectedServiceId: null,
    design: "",
    bookingInFlight: false,
  };

  const $ = (id) => document.getElementById(id);
  const fmtKES = (n) => "KSh " + Math.round(Number(n) || 0).toLocaleString("en-KE");
  const escapeHtml = (s) =>
    String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function toast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /* ---------------- Header & misc ---------------- */
  function initChrome() {
    const header = $("site-header");
    const onScroll = () => header && header.classList.toggle("scrolled", window.scrollY > 12);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    const y = $("year");
    if (y) y.textContent = new Date().getFullYear();

    const audioBtn = $("audio-toggle");
    if (audioBtn) {
      audioBtn.addEventListener("click", () => {
        if (window.studioAudio) {
          const on = window.studioAudio.toggle();
          audioBtn.setAttribute("aria-pressed", String(on));
          if (on) window.studioAudio.tick(720, 0.04);
          toast(on ? "Studio sounds on" : "Studio sounds muted");
        }
      });
    }

    // Reveal on scroll
    const els = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window && els.length) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            if (en.isIntersecting) {
              en.target.classList.add("in-view");
              io.unobserve(en.target);
            }
          });
        },
        { threshold: 0.12 }
      );
      els.forEach((el) => io.observe(el));
    } else {
      els.forEach((el) => el.classList.add("in-view"));
    }
  }

  /* ---------------- Settings & services ---------------- */
  async function loadSettings() {
    try {
      const r = await fetch("/api/settings");
      if (!r.ok) return;
      state.settings = await r.json();
      if (state.settings.salon_name) {
        const bn = $("brand-name");
        if (bn) bn.textContent = state.settings.salon_name;
      }
      if (state.settings.address) {
        const pa = $("proof-address");
        if (pa) pa.textContent = state.settings.address;
      }
      if (state.settings.phone) {
        const hp = $("hero-phone");
        if (hp) hp.textContent = state.settings.phone;
      }
    } catch (_) {}
  }

  async function loadServices() {
    try {
      const r = await fetch("/api/services?active=1");
      if (!r.ok) throw new Error("bad status");
      state.services = await r.json();
    } catch (_) {
      state.services = [];
    }
    renderMenu();
    renderServiceSelect();
    renderExtras();
    updateSummary();
  }

  /* ---------------- Editorial price menu ---------------- */
  function renderMenu() {
    const wrap = $("menu-columns");
    if (!wrap) return;
    if (!state.services.length) {
      wrap.innerHTML = '<p class="section-desc light">Price list is unavailable right now — please message us on WhatsApp.</p>';
      return;
    }
    const byCat = {};
    state.services.forEach((s) => {
      (byCat[s.category] = byCat[s.category] || []).push(s);
    });
    wrap.innerHTML = Object.keys(byCat)
      .map((cat) => {
        const rows = byCat[cat]
          .map((s) => {
            const price = s.addon_type === "retail" ? fmtKES(s.price_from) : fmtKES(s.price_from);
            const dur =
              s.addon_type === "service" && s.duration_min
                ? ` · ~${s.duration_min} min`
                : s.addon_type === "per_nail"
                ? " / nail"
                : "";
            return `
              <button type="button" class="menu-item-row" data-book-service="${s.id}" data-book-addon="${escapeHtml(s.addon_type || "service")}">
                <span class="menu-item-info">
                  <span class="menu-item-name">${escapeHtml(s.name)}</span>
                  <span class="menu-item-desc">${escapeHtml(s.description || "")}</span>
                </span>
                <span class="menu-item-right">
                  <span class="menu-item-price">${price}</span>
                  <span class="menu-item-dur">${dur}</span>
                </span>
              </button>`;
          })
          .join("");
        return `
          <div class="menu-cat-block">
            <div class="menu-cat-header"><span class="menu-cat-pill">${escapeHtml(cat)}</span></div>
            ${rows}
          </div>`;
      })
      .join("");

    wrap.querySelectorAll("[data-book-service]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = parseInt(btn.dataset.bookService, 10);
        const addon = btn.dataset.bookAddon;
        if (addon === "per_nail" || addon === "retail") {
          if (state.extras[id]) {
            toast("Already in your extras list — adjust quantity in the booking form.");
          } else {
            state.extras[id] = 5;
            renderExtras();
            updateSummary();
            toast("Added to your booking extras.");
          }
        } else {
          const sel = $("service-select");
          if (sel) sel.value = String(id);
          state.selectedServiceId = id;
          updateSummary();
          refreshSlots();
          toast("Service selected — pick a date below.");
        }
        if (window.studioAudio) window.studioAudio.tick(700, 0.035);
        document.getElementById("book").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  /* ---------------- Design studio: style grid ---------------- */
  function renderStyleGrid() {
    const grid = $("style-grid");
    if (!grid || !window.NAIL_STYLES) return;
    const filterRow = $("set-filter-row");
    let activeFilter = "all";

    function paint() {
      const list = window.NAIL_STYLES.filter((s) => activeFilter === "all" || s.category === activeFilter);
      grid.innerHTML = list
        .map(
          (st) => `
          <button type="button" class="style-card" data-style="${st.id}">
            <span class="style-swatch-row">
              ${[0, 1, 2, 3, 4]
                .map(() => `<span class="mini-nail" style="background:${st.cssPreview};"></span>`)
                .join("")}
            </span>
            <span class="style-name">${escapeHtml(st.name)}</span>
            <span class="style-meta">
              <span>${escapeHtml(st.extraLabel || "Base set")}</span>
              <span class="style-tier">${escapeHtml(st.category)}</span>
            </span>
          </button>`
        )
        .join("");

      grid.querySelectorAll(".style-card").forEach((card) => {
        card.addEventListener("click", () => {
          const id = card.dataset.style;
          const st = window.getNailStyleById(id);
          if (window.hand) window.hand.setAllFingers(id);
          if (window.studioAudio) window.studioAudio.tick(760, 0.035);
          applyStyleToBooking(st, "set");
          grid.querySelectorAll(".style-card").forEach((c) => c.classList.toggle("selected", c === card));
          toast(st.name + " applied to preview & booking.");
        });
      });
    }

    if (filterRow) {
      filterRow.querySelectorAll(".filter-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          activeFilter = chip.dataset.filter;
          filterRow.querySelectorAll(".filter-chip").forEach((c) => c.classList.toggle("active", c === chip));
          paint();
        });
      });
    }
    paint();
  }

  /* ---------------- Booking helpers ---------------- */
  function serviceById(id) {
    return state.services.find((s) => s.id === Number(id));
  }

  function computeExtras() {
    let total = 0;
    let duration = 0;
    const items = [];
    Object.keys(state.extras).forEach((k) => {
      const qty = Number(state.extras[k]) || 0;
      if (qty <= 0) return;
      const svc = serviceById(k);
      if (!svc) return;
      const subtotal = (Number(svc.price_from) || 0) * qty;
      total += subtotal;
      if (svc.addon_type === "per_nail") duration += Math.min((svc.duration_min || 5) * qty, 45);
      else if (svc.addon_type === "service") duration += (svc.duration_min || 0) * qty;
      items.push({ service_id: svc.id, qty: qty, name: svc.name, subtotal: subtotal });
    });
    return { total: total, duration: duration, items: items };
  }

  function computeBaseDuration() {
    const svc = serviceById(state.selectedServiceId);
    const base = svc ? Number(svc.duration_min) || 30 : 0;
    return base ? Math.max(15, base + computeExtras().duration) : 0;
  }

  function updateSummary() {
    const svc = serviceById(state.selectedServiceId);
    const ex = computeExtras();
    const basePrice = svc ? Number(svc.price_from) || 0 : 0;
    const total = basePrice + ex.total;

    const setText = (id, val) => {
      const el = $(id);
      if (el) el.textContent = val;
    };
    setText("summary-service", svc ? `${svc.name} (${fmtKES(svc.price_from)})` : "—");
    setText("summary-shape", state.handState ? state.handState.shape : "Almond");
    setText(
      "summary-extras",
      ex.items.length ? ex.items.map((i) => `${i.qty}× ${i.name}`).join(", ") : "None"
    );
    setText("summary-duration", svc ? `~${computeBaseDuration()} min` : "—");
    setText("summary-visit", state.visitType === "studio" ? "In-Studio" : "House Call (Mobile)");
    setText("summary-total", fmtKES(total));

    const chip = $("summary-design-chip");
    if (chip) chip.textContent = state.design ? `Design: ${state.design}` : "No design selected yet";

    const date = $("date-input") && $("date-input").value;
    setText("summary-when", date && state.selectedSlot ? `${date} at ${state.selectedSlot}` : date ? `${date} (pick a time)` : "—");

    const hint = $("service-hint");
    if (hint) hint.textContent = svc ? `${fmtKES(svc.price_from)} · ~${svc.duration_min} min base duration` : "";

    const note = $("summary-note");
    if (note) {
      note.textContent =
        state.visitType === "house_call"
          ? "House call: transport is charged separately and agreed on WhatsApp before your appointment. Final price confirmed by Joane."
          : "Prices are estimates based on the studio price list. Transport is charged separately for house calls. Final price confirmed by Joane.";
    }
  }

  function applyStyleToBooking(style, source) {
    if (!style) return;
    state.design = style.name;
    const di = $("design-input");
    if (di) di.value = style.name;
    if (state.handState) {
      const hs = state.handState;
      state.design = hs.isMixed
        ? `${hs.summary}`
        : `${style.name} — ${hs.shape}`;
      if (di) di.value = state.design;
      const ns = $("nail-shape-input");
      if (ns) ns.value = hs.shape;
    }
    // Choose suggested base service only when none picked yet or when user explicitly chose from the studio
    const suggested = state.services.find(
      (s) => s.addon_type === "service" && s.name.toLowerCase() === String(style.suggestedService || "").toLowerCase()
    );
    if (suggested && (source === "set" || source === "slot" || !state.selectedServiceId)) {
      state.selectedServiceId = suggested.id;
      const sel = $("service-select");
      if (sel) sel.value = String(suggested.id);
    }
    // Suggest matching per-nail extra (qty 5) when explicitly choosing from studio
    if (style.extraKeyword && (source === "set" || source === "slot")) {
      const extra = state.services.find(
        (s) => s.addon_type === "per_nail" && s.name.toLowerCase().includes(String(style.extraKeyword).toLowerCase())
      );
      if (extra && !state.extras[extra.id]) {
        state.extras[extra.id] = 5;
      }
    }
    renderExtras();
    updateSummary();
    refreshSlots();
  }

  /* ---------------- Service select ---------------- */
  function renderServiceSelect() {
    const sel = $("service-select");
    if (!sel) return;
    const current = sel.value;
    const services = state.services.filter((s) => (s.addon_type || "service") === "service");
    const byCat = {};
    services.forEach((s) => (byCat[s.category] = byCat[s.category] || []).push(s));
    sel.innerHTML = '<option value="">Select a service…</option>';
    Object.keys(byCat).forEach((cat) => {
      const og = document.createElement("optgroup");
      og.label = cat;
      byCat[cat].forEach((s) => {
        const o = document.createElement("option");
        o.value = String(s.id);
        o.textContent = `${s.name} — ${fmtKES(s.price_from)} (${s.duration_min} min)`;
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    if (current && services.some((s) => String(s.id) === current)) sel.value = current;

    sel.onchange = () => {
      state.selectedServiceId = sel.value ? parseInt(sel.value, 10) : null;
      state.selectedSlot = null;
      updateSummary();
      refreshSlots();
    };
  }

  /* ---------------- Extras steppers ---------------- */
  function renderExtras() {
    const wrap = $("extras-list");
    if (!wrap) return;
    const addons = state.services.filter((s) => s.addon_type === "per_nail" || s.addon_type === "retail");
    if (!addons.length) {
      wrap.innerHTML = '<p style="font-size:0.8rem;color:var(--silk-muted);">No add-ons available.</p>';
      return;
    }
    wrap.innerHTML = addons
      .map((s) => {
        const qty = Number(state.extras[s.id]) || 0;
        const unit = s.addon_type === "per_nail" ? `${fmtKES(s.price_from)} / nail` : fmtKES(s.price_from);
        return `
          <div class="extra-row" data-extra-row="${s.id}">
            <div>
              <div class="extra-row-name">${escapeHtml(s.name)}</div>
              <div class="extra-row-price">${unit}</div>
            </div>
            <div class="qty-stepper">
              <button type="button" class="qty-btn" data-extra-dec="${s.id}" aria-label="Decrease ${escapeHtml(s.name)}">−</button>
              <span class="qty-val" data-extra-val="${s.id}">${qty}</span>
              <button type="button" class="qty-btn" data-extra-inc="${s.id}" aria-label="Increase ${escapeHtml(s.name)}">+</button>
            </div>
          </div>`;
      })
      .join("");

    wrap.querySelectorAll("[data-extra-inc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.extraInc;
        const svc = serviceById(id);
        const max = svc && svc.addon_type === "per_nail" ? 10 : 10;
        state.extras[id] = Math.min(max, (Number(state.extras[id]) || 0) + 1);
        if (window.studioAudio) window.studioAudio.tick(700, 0.025);
        renderExtras();
        updateSummary();
        refreshSlots();
      });
    });
    wrap.querySelectorAll("[data-extra-dec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.extraDec;
        state.extras[id] = Math.max(0, (Number(state.extras[id]) || 0) - 1);
        if (state.extras[id] === 0) delete state.extras[id];
        if (window.studioAudio) window.studioAudio.tick(560, 0.025);
        renderExtras();
        updateSummary();
        refreshSlots();
      });
    });
  }

  /* ---------------- Slots ---------------- */
  let slotsSeq = 0;
  async function refreshSlots() {
    const dateEl = $("date-input");
    const grid = $("slots-grid");
    const empty = $("slots-empty");
    if (!dateEl || !grid) return;
    const date = dateEl.value;
    state.selectedSlot = null;
    grid.innerHTML = "";
    if (!date || !state.selectedServiceId) {
      if (empty) {
        empty.style.display = "block";
        empty.textContent = "Choose a service and date to see open slots.";
      }
      updateSummary();
      return;
    }
    const seq = ++slotsSeq;
    if (empty) {
      empty.style.display = "block";
      empty.textContent = "Checking availability…";
    }
    const extraDur = computeExtras().duration;
    try {
      const r = await fetch(
        `/api/slots?date=${encodeURIComponent(date)}&service_id=${state.selectedServiceId}&extra_duration=${extraDur}`
      );
      const data = await r.json();
      if (seq !== slotsSeq) return;
      if (!r.ok) throw new Error(data.detail || "Could not load slots");
      const slots = data.slots || [];
      if (!slots.length) {
        if (empty) {
          empty.style.display = "block";
          empty.textContent = "No open slots on this date — try another day or message us on WhatsApp.";
        }
      } else if (empty) {
        empty.style.display = "none";
      }
      slots.forEach((sl) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "slot-btn";
        btn.textContent = sl.time;
        btn.addEventListener("click", () => {
          state.selectedSlot = sl.time;
          grid.querySelectorAll(".slot-btn").forEach((b) => b.classList.toggle("selected", b === btn));
          if (window.studioAudio) window.studioAudio.tick(840, 0.03);
          updateSummary();
        });
        grid.appendChild(btn);
      });
    } catch (err) {
      if (seq !== slotsSeq) return;
      if (empty) {
        empty.style.display = "block";
        empty.textContent = "Could not load slots. Please try again.";
      }
    }
    updateSummary();
  }

  /* ---------------- Booking form ---------------- */
  function initVisitToggle() {
    const wrap = $("visit-toggle");
    const field = $("house-call-field");
    if (!wrap) return;
    wrap.querySelectorAll(".visit-option").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.visitType = btn.dataset.visit;
        wrap.querySelectorAll(".visit-option").forEach((b) => b.classList.toggle("active", b === btn));
        if (field) field.style.display = state.visitType === "house_call" ? "" : "none";
        updateSummary();
      });
    });
  }

  function showBookingError(msg) {
    const el = $("booking-error");
    if (!el) return;
    if (!msg) {
      el.style.display = "none";
      el.textContent = "";
      return;
    }
    el.style.display = "block";
    el.textContent = msg;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function submitBooking(e) {
    e.preventDefault();
    if (state.bookingInFlight) return;
    showBookingError("");

    const name = ($("client-name").value || "").trim();
    const phone = ($("client-phone").value || "").trim();
    const email = ($("client-email").value || "").trim();
    const date = $("date-input").value;
    const notes = ($("notes-input").value || "").trim();
    const location = ($("location-details").value || "").trim();

    if (name.length < 2) return showBookingError("Please enter your full name.");
    if (phone.replace(/\D/g, "").length < 9) return showBookingError("Please enter a valid WhatsApp phone number (e.g. 07XX XXX XXX).");
    if (!state.selectedServiceId) return showBookingError("Please choose a service.");
    if (!date) return showBookingError("Please choose a preferred date.");
    if (!state.selectedSlot) return showBookingError("Please pick an available time slot.");
    if (state.visitType === "house_call" && location.length < 3) return showBookingError("Please share your house call location / area.");

    const body = {
      client_name: name,
      client_phone: phone,
      client_email: email || null,
      service_id: Number(state.selectedServiceId),
      start_at: `${date}T${state.selectedSlot}`,
      visit_type: state.visitType,
      location_details: state.visitType === "house_call" ? location : null,
      nail_shape: state.handState ? state.handState.shape : "Almond",
      selected_design: state.design || ($("design-input").value || "").trim() || null,
      extras: Object.keys(state.extras)
        .filter((k) => Number(state.extras[k]) > 0)
        .map((k) => ({ service_id: Number(k), qty: Number(state.extras[k]) })),
      notes: notes || null,
    };

    state.bookingInFlight = true;
    const submitBtn = $("booking-submit");
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Checking slot…";
    }
    try {
      const r = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        const detail = typeof data.detail === "string" ? data.detail : "Could not create booking. Please check your details.";
        showBookingError(detail);
        if (r.status === 409) refreshSlots();
        return;
      }
      showConfirmation(data);
      if (window.studioAudio) window.studioAudio.chime();
    } catch (_) {
      showBookingError("Network error. Please try again or message us on WhatsApp.");
    } finally {
      state.bookingInFlight = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Request appointment";
      }
    }
  }

  function showConfirmation(data) {
    const box = $("booking-confirmation");
    if (!box) return;
    const icsUrl = `/api/appointments/${data.id}/ics?ref=${encodeURIComponent(data.reference_code)}`;
    box.style.display = "block";
    box.innerHTML = `
      <h4>Booking request received ✨</h4>
      <span class="ref-pill">${escapeHtml(data.reference_code)}</span>
      <p style="font-size:0.9rem;margin-bottom:0.75rem;">
        Thank you ${escapeHtml(data.client_name)}! Your <strong>${escapeHtml(data.service_name)}</strong> is requested for
        <strong>${escapeHtml(String(data.start_at).replace("T", " at "))}</strong>.
        Estimated total: <strong>${fmtKES(data.estimated_total)}</strong>.
      </p>
      <p style="font-size:0.86rem;margin-bottom:1rem;">
        <strong>One last step:</strong> tap the WhatsApp button below to send your booking summary to Joane so she can confirm your slot.
        Save your reference code — you can use it to track this booking.
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:0.6rem;">
        <a href="${data.whatsapp_url}" target="_blank" rel="noopener" class="btn btn-wa">Confirm on WhatsApp →</a>
        <a href="${icsUrl}" class="btn btn-outline-dark" download>Add to calendar (.ics)</a>
      </div>
    `;
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    // Reset slot selection so the same slot isn't double-booked from stale UI
    state.selectedSlot = null;
    const grid = $("slots-grid");
    if (grid) grid.querySelectorAll(".slot-btn").forEach((b) => b.classList.remove("selected"));
    refreshSlots();
    updateSummary();
  }

  /* ---------------- Booking lookup ---------------- */
  async function lookupBooking() {
    const ref = ($("lookup-ref").value || "").trim();
    const phone = ($("lookup-phone").value || "").trim();
    const out = $("lookup-result");
    if (!out) return;
    if (!ref || !phone) {
      out.style.display = "block";
      out.innerHTML = '<span style="color:var(--danger);">Enter both your reference code and phone number.</span>';
      return;
    }
    out.style.display = "block";
    out.textContent = "Checking…";
    try {
      const r = await fetch(
        `/api/bookings/lookup?ref=${encodeURIComponent(ref)}&phone=${encodeURIComponent(phone)}`
      );
      const data = await r.json();
      if (!r.ok) {
        out.innerHTML = `<span style="color:var(--danger);">${escapeHtml(data.detail || "Booking not found.")}</span>`;
        return;
      }
      const statusClass = "status-" + String(data.status).replace(/[^a-z_]/g, "");
      const extras = (data.extras || [])
        .map((x) => `${x.qty}× ${escapeHtml(x.name)}`)
        .join(", ");
      out.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.5rem;">
          <strong style="font-size:1rem;">${escapeHtml(data.reference_code)}</strong>
          <span class="status-badge ${statusClass}">${escapeHtml(data.status)}</span>
        </div>
        <div><strong>${escapeHtml(data.client_name)}</strong> · ${escapeHtml(data.service_name)}</div>
        <div>${escapeHtml(String(data.start_at).replace("T", " at "))} (${data.total_duration_min} min)</div>
        <div>Visit: ${data.visit_type === "studio" ? "In-Studio — " + escapeHtml(state.settings.address || "Kihunguro, next to Leestar Supermarket, stall no 11") : "House Call — " + escapeHtml(data.location_details || "location shared on WhatsApp")}</div>
        ${data.selected_design ? `<div>Design: ${escapeHtml(data.selected_design)} · Shape: ${escapeHtml(data.nail_shape || "Almond")}</div>` : ""}
        ${extras ? `<div>Extras: ${extras}</div>` : ""}
        <div style="margin-top:0.4rem;"><strong>Estimated total: ${fmtKES(data.estimated_total)}</strong></div>
        <div style="margin-top:0.75rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
          <a href="${data.whatsapp_url}" target="_blank" rel="noopener" class="btn btn-wa btn-sm">Message Joane on WhatsApp</a>
        </div>
      `;
    } catch (_) {
      out.innerHTML = '<span style="color:var(--danger);">Network error. Please try again.</span>';
    }
  }

  /* ---------------- Init ---------------- */
  async function init() {
    initChrome();
    await loadSettings();
    await loadServices();

    // Live hand preview
    if (window.InteractiveHandPreview) {
      window.hand = new InteractiveHandPreview();
      window.hand.onChange((st) => {
        state.handState = st;
        const ns = $("nail-shape-input");
        if (ns) ns.value = st.shape;
        updateSummary();
      });
      state.handState = window.hand.getState();
    }

    // Style grid
    renderStyleGrid();

    // Slot machine
    if (window.NailSlotMachine && window.hand) {
      window.slotMachine = new NailSlotMachine(window.hand, (meta) => {
        // "Book this set" from slot machine
        const primary = meta.styles && meta.styles[Math.floor(meta.styles.length / 2)];
        state.design = meta.label;
        const di = $("design-input");
        if (di) di.value = meta.label;
        const hs = window.hand.getState();
        const ns = $("nail-shape-input");
        if (ns) ns.value = hs.shape;
        const suggested = state.services.find(
          (s) => s.addon_type === "service" && s.name.toLowerCase() === String(meta.suggestedService || "").toLowerCase()
        );
        if (suggested) {
          state.selectedServiceId = suggested.id;
          const sel = $("service-select");
          if (sel) sel.value = String(suggested.id);
        }
        if (primary && primary.extraKeyword) {
          const extra = state.services.find(
            (s) => s.addon_type === "per_nail" && s.name.toLowerCase().includes(String(primary.extraKeyword).toLowerCase())
          ) || state.services.find((s) => s.addon_type === "per_nail" && s.name.toLowerCase().includes(String(meta.extraKeyword).toLowerCase()));
          if (extra) state.extras[extra.id] = state.extras[extra.id] || 5;
        }
        renderExtras();
        updateSummary();
        refreshSlots();
        toast("Slot set carried into your booking form.");
        const bookEl = document.getElementById("book");
        if (bookEl) bookEl.scrollIntoView({ behavior: "smooth" });
      });
    }

    // "Book this design" from hand card
    const handBook = $("hand-book-btn");
    if (handBook && window.hand) {
      handBook.addEventListener("click", () => {
        const hs = window.hand.getState();
        state.handState = hs;
        state.design = hs.isMixed ? hs.summary : `${hs.primaryStyle.name} — ${hs.shape}`;
        const di = $("design-input");
        if (di) di.value = state.design;
        const ns = $("nail-shape-input");
        if (ns) ns.value = hs.shape;
        if (!state.selectedServiceId) {
          const suggested = state.services.find(
            (s) => s.addon_type === "service" && s.name.toLowerCase() === String(hs.primaryStyle.suggestedService || "").toLowerCase()
          );
          if (suggested) {
            state.selectedServiceId = suggested.id;
            const sel = $("service-select");
            if (sel) sel.value = String(suggested.id);
          }
        }
        updateSummary();
        refreshSlots();
      });
    }

    // Visit toggle + form
    initVisitToggle();
    const dateInput = $("date-input");
    if (dateInput) {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, "0");
      const dd = String(today.getDate()).padStart(2, "0");
      dateInput.min = `${yyyy}-${mm}-${dd}`;
      dateInput.addEventListener("change", refreshSlots);
    }
    const form = $("booking-form");
    if (form) form.addEventListener("submit", submitBooking);

    const lookupBtn = $("lookup-btn");
    if (lookupBtn) lookupBtn.addEventListener("click", lookupBooking);
    const phoneEl = $("lookup-phone");
    if (phoneEl) {
      phoneEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          lookupBooking();
        }
      });
    }

    updateSummary();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
