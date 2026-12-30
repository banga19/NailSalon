/* ==========================================================================
   JOANE'S NAILS — 5-Reel Nail Slot Machine ("Let the reels decide")
   Borrowed from @wesleyautomates reel concept, restyled in obsidian + gold.
   Features:
   - Interactive pull lever & spin button
   - Staggered reel stops updating the live hand preview finger by finger
   - Individual finger Lock / Unlock toggles
   - Freestyle Mix vs. Match All mode
   - Web Audio synthesized ticks & chime
   - "Book this set" carries the exact 5-finger design directly into booking
   ========================================================================== */

class NailSlotMachine {
  constructor(handPreview, onBookSet) {
    this.hand = handPreview;
    this.onBookSet = onBookSet;
    this.reelsGrid = document.getElementById("slot-reels-grid");
    this.spinBtn = document.getElementById("slot-spin-btn");
    this.leverBtn = document.getElementById("slot-lever");
    this.bookSetBtn = document.getElementById("slot-book-btn");
    this.resultTitle = document.getElementById("slot-result-title");
    this.resultSub = document.getElementById("slot-result-sub");
    this.modeButtons = document.querySelectorAll(".slot-mode-btn");

    this.mode = "freestyle"; // freestyle | match
    this.spinning = false;
    this.locked = [false, false, false, false, false];
    this.currentIds = [
      "gold-french",
      "pearl-chrome",
      "sculpted-3d",
      "obsidian-gold",
      "gold-french",
    ];
    this.itemHeight = window.innerWidth <= 520 ? 98 : 118;

    if (!this.reelsGrid) return;
    this.buildReels();
    this.bindEvents();
  }

  buildReels() {
    this.strips = [];
    this.lockBtns = [];
    this.reelsGrid.innerHTML = "";

    window.NAIL_FINGERS.forEach((finger, i) => {
      const col = document.createElement("div");
      col.className = "slot-reel-col";

      const win = document.createElement("div");
      win.className = "slot-window";

      const strip = document.createElement("div");
      strip.className = "slot-strip";

      // Repeat styles 3x for smooth spinning wrap
      const sequence = [...window.NAIL_STYLES, ...window.NAIL_STYLES, ...window.NAIL_STYLES];
      strip.innerHTML = sequence
        .map(
          (st) => `
          <div class="slot-item">
            <div class="slot-nail-chip" style="background:${st.cssPreview};"></div>
            <span class="slot-item-label">${st.shortName}</span>
          </div>`
        )
        .join("");

      win.appendChild(strip);
      col.appendChild(win);

      const tag = document.createElement("div");
      tag.className = "slot-finger-tag";
      tag.textContent = finger;
      col.appendChild(tag);

      const lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = "slot-lock-btn";
      lockBtn.textContent = "Unlock";
      lockBtn.setAttribute("aria-pressed", "false");
      lockBtn.addEventListener("click", () => {
        this.locked[i] = !this.locked[i];
        lockBtn.classList.toggle("locked", this.locked[i]);
        lockBtn.textContent = this.locked[i] ? "Locked" : "Unlock";
        lockBtn.setAttribute("aria-pressed", String(this.locked[i]));
        if (this.hand) this.hand.setLocked(this.locked);
        if (window.studioAudio) window.studioAudio.tick(this.locked[i] ? 880 : 520, 0.035);
      });
      col.appendChild(lockBtn);

      this.reelsGrid.appendChild(col);
      this.strips.push(strip);
      this.lockBtns.push(lockBtn);

      // Position initial face cleanly
      const idx = Math.max(0, window.NAIL_STYLES.findIndex((s) => s.id === this.currentIds[i]));
      this.setStripPosition(i, idx);
    });
  }

  setStripPosition(reelIndex, styleIndex, durationMs = 0) {
    const strip = this.strips[reelIndex];
    if (!strip) return;
    const h = window.innerWidth <= 520 ? 98 : 118;
    this.itemHeight = h;
    strip.style.transition = durationMs > 0 ? `transform ${durationMs}ms cubic-bezier(0.14, 0.88, 0.24, 1.04)` : "none";
    strip.style.transform = `translateY(-${styleIndex * h}px)`;
  }

  bindEvents() {
    this.modeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        this.mode = btn.dataset.mode;
        this.modeButtons.forEach((b) => b.classList.toggle("active", b === btn));
        if (window.studioAudio) window.studioAudio.tick(640, 0.03);
      });
    });

    if (this.spinBtn) this.spinBtn.addEventListener("click", () => this.spin());
    if (this.leverBtn) this.leverBtn.addEventListener("click", () => this.spin());

    if (this.bookSetBtn) {
      this.bookSetBtn.addEventListener("click", () => {
        if (window.studioAudio) window.studioAudio.chime();
        const state = this.buildComboMeta();
        if (typeof this.onBookSet === "function") this.onBookSet(state);
      });
    }

    window.addEventListener("resize", () => {
      window.NAIL_FINGERS.forEach((_, i) => {
        const idx = Math.max(0, window.NAIL_STYLES.findIndex((s) => s.id === this.currentIds[i]));
        this.setStripPosition(i, idx, 0);
      });
    });
  }

  buildComboMeta() {
    const unique = [...new Set(this.currentIds)];
    const styles = this.currentIds.map((id) => window.getNailStyleById(id));
    if (unique.length === 1) {
      return {
        label: styles[0].name,
        suggestedService: styles[0].suggestedService,
        extraKeyword: styles[0].extraKeyword,
        styles,
        isMatch: true,
      };
    }
    return {
      label:
        "Slot Freestyle — " +
        styles.map((s, i) => `${window.NAIL_FINGERS[i]}: ${s.shortName}`).join(" · "),
      suggestedService: "Overlays (Builder)",
      extraKeyword: styles.some((s) => s.extraKeyword === "3D Nail Art")
        ? "3D Nail Art"
        : styles.some((s) => s.extraKeyword === "French" || s.extraKeyword === "Cat Eye" || s.extraKeyword === "Ombre")
        ? "French"
        : "Chrome",
      styles,
      isMatch: false,
    };
  }

  spin() {
    if (this.spinning) return;
    const anyUnlocked = this.locked.some((l) => !l);
    if (!anyUnlocked) {
      if (this.resultSub) this.resultSub.textContent = "Unlock at least one finger to spin again.";
      return;
    }

    this.spinning = true;
    if (this.spinBtn) {
      this.spinBtn.disabled = true;
      this.spinBtn.textContent = "Spinning…";
    }
    if (this.leverBtn) {
      this.leverBtn.classList.add("pulling");
      setTimeout(() => this.leverBtn.classList.remove("pulling"), 380);
    }
    if (window.studioAudio) window.studioAudio.lever();

    const len = window.NAIL_STYLES.length;
    const sharedIdx = Math.floor(Math.random() * len);
    const targets = window.NAIL_FINGERS.map((_, i) => {
      if (this.locked[i]) return window.NAIL_STYLES.findIndex((s) => s.id === this.currentIds[i]);
      return this.mode === "match" ? sharedIdx : Math.floor(Math.random() * len);
    });

    // Tick audio pulse during spin
    let ticks = 0;
    const tickTimer = setInterval(() => {
      ticks++;
      if (window.studioAudio) window.studioAudio.tick(420 + (ticks % 6) * 65, 0.018);
      if (ticks > 20) clearInterval(tickTimer);
    }, 95);

    let landedCount = 0;
    const activeTotal = this.locked.filter((l) => !l).length;

    window.NAIL_FINGERS.forEach((_, i) => {
      if (this.locked[i]) return;
      const startIdx = Math.max(0, window.NAIL_STYLES.findIndex((s) => s.id === this.currentIds[i]));
      this.setStripPosition(i, startIdx, 0);

      const finalSlot = len * 2 + targets[i];
      const dur = 880 + i * 240;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          this.setStripPosition(i, finalSlot, dur);
        });
      });

      setTimeout(() => {
        this.currentIds[i] = window.NAIL_STYLES[targets[i]].id;
        this.setStripPosition(i, targets[i], 0);
        if (this.hand) this.hand.setFinger(i, this.currentIds[i], null);
        if (window.studioAudio) window.studioAudio.reelStop(i);

        landedCount++;
        if (landedCount === activeTotal) {
          clearInterval(tickTimer);
          this.spinning = false;
          if (this.spinBtn) {
            this.spinBtn.disabled = false;
            this.spinBtn.textContent = "Spin the reels";
          }
          const meta = this.buildComboMeta();
          if (meta.isMatch) {
            if (this.resultTitle) this.resultTitle.textContent = `5/5 Match — ${meta.label}!`;
            if (this.resultSub) this.resultSub.textContent = `All 5 nails synced live on the hand. Suggested base: ${meta.suggestedService}.`;
            if (window.studioAudio) window.studioAudio.chime();
          } else {
            if (this.resultTitle) this.resultTitle.textContent = "Custom Freestyle Ready";
            if (this.resultSub) this.resultSub.textContent = "Lock any finger you love and spin again, or book this exact set.";
          }
        }
      }, dur + 40);
    });
  }
}

window.NailSlotMachine = NailSlotMachine;
