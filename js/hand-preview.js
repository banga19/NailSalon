/* ==========================================================================
   JOANE'S NAILS — Interactive Sculpted Hand & Nail Preview
   Renders realistic gloss, French tip, chrome, cat eye, marble, foil, ombre,
   and 3D pearl accents live on all 5 fingers. Syncs directly with:
   - "Pick your set" style grid
   - 5-reel Nail Slot Machine
   - Booking form design summary
   ========================================================================== */

class InteractiveHandPreview {
  constructor() {
    this.stage = document.getElementById("hand-svg-stage");
    this.activeTitleEl = document.getElementById("hand-active-name");
    this.comboEl = document.getElementById("hand-combo-readout");
    this.shapePillsEl = document.getElementById("shape-pills");
    this.toneSwatchesEl = document.getElementById("tone-swatches");

    this.shape = "Almond";
    this.toneId = "warm";
    // 5 fingers: Thumb (0), Index (1), Middle (2), Ring (3), Pinky (4)
    this.fingers = [
      "gold-french",
      "gold-french",
      "gold-french",
      "gold-french",
      "gold-french",
    ];
    this.locked = [false, false, false, false, false];
    this.labelOverride = null;
    this.onChangeCallbacks = [];

    if (!this.stage) return;
    this.renderControls();
    this.renderHand();
  }

  onChange(cb) {
    this.onChangeCallbacks.push(cb);
  }

  emitChange() {
    const state = this.getState();
    this.onChangeCallbacks.forEach((cb) => cb(state));
  }

  getState() {
    const uniqueIds = [...new Set(this.fingers)];
    let summary = "";
    if (uniqueIds.length === 1) {
      summary = window.getNailStyleById(uniqueIds[0]).name;
    } else if (this.labelOverride) {
      summary = this.labelOverride;
    } else {
      summary =
        "Freestyle Mix: " +
        this.fingers
          .map((id, i) => `${window.NAIL_FINGERS[i]} ${window.getNailStyleById(id).shortName}`)
          .join(", ");
    }
    return {
      shape: this.shape,
      toneId: this.toneId,
      fingers: [...this.fingers],
      locked: [...this.locked],
      summary,
      primaryStyle: window.getNailStyleById(this.fingers[2]),
      isMixed: uniqueIds.length > 1,
    };
  }

  setAllFingers(styleId, label = null) {
    this.fingers = [styleId, styleId, styleId, styleId, styleId];
    this.labelOverride = label;
    this.renderHand();
    this.emitChange();
  }

  setFinger(index, styleId, label = null) {
    this.fingers[index] = styleId;
    this.labelOverride = label;
    this.renderHand();
    this.emitChange();
  }

  setCombo(styleIds, label = null) {
    this.fingers = styleIds.slice(0, 5);
    this.labelOverride = label;
    this.renderHand();
    this.emitChange();
  }

  setLocked(lockedArr) {
    this.locked = lockedArr.slice(0, 5);
    this.renderHand();
  }

  renderControls() {
    if (this.shapePillsEl) {
      this.shapePillsEl.innerHTML = window.NAIL_SHAPES.map(
        (sh) => `<button type="button" class="shape-pill ${sh.id === this.shape ? "active" : ""}" data-shape="${sh.id}">${sh.label}</button>`
      ).join("");
      this.shapePillsEl.querySelectorAll(".shape-pill").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.shape = btn.dataset.shape;
          this.shapePillsEl.querySelectorAll(".shape-pill").forEach((b) => b.classList.toggle("active", b === btn));
          if (window.studioAudio) window.studioAudio.tick(720, 0.03);
          this.renderHand();
          this.emitChange();
        });
      });
    }

    if (this.toneSwatchesEl) {
      this.toneSwatchesEl.innerHTML = window.SKIN_TONES.map(
        (t) => `<button type="button" class="tone-dot ${t.id === this.toneId ? "active" : ""}" data-tone="${t.id}" title="${t.label}" aria-label="Skin tone: ${t.label}" style="background:${t.base};"></button>`
      ).join("");
      this.toneSwatchesEl.querySelectorAll(".tone-dot").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.toneId = btn.dataset.tone;
          this.toneSwatchesEl.querySelectorAll(".tone-dot").forEach((b) => b.classList.toggle("active", b === btn));
          if (window.studioAudio) window.studioAudio.tick(560, 0.025);
          this.renderHand();
        });
      });
    }
  }

  buildNailPath(cx, cy, w, h, shape) {
    const hw = w / 2;
    const bot = cy + h * 0.42;
    const top = cy - h * 0.58;
    if (shape === "Square") {
      return `M ${cx - hw} ${bot - 6} Q ${cx - hw} ${bot} ${cx - hw + 6} ${bot} L ${cx + hw - 6} ${bot} Q ${cx + hw} ${bot} ${cx + hw} ${bot - 6} L ${cx + hw - 1} ${top + 5} Q ${cx + hw - 1} ${top} ${cx + hw - 6} ${top} L ${cx - hw + 6} ${top} Q ${cx - hw + 1} ${top} ${cx - hw + 1} ${top + 5} Z`;
    }
    if (shape === "Coffin") {
      return `M ${cx - hw} ${bot - 6} Q ${cx - hw} ${bot} ${cx} ${bot} Q ${cx + hw} ${bot} ${cx + hw} ${bot - 6} L ${cx + hw * 0.56} ${top + 3} Q ${cx + hw * 0.48} ${top} ${cx} ${top} Q ${cx - hw * 0.48} ${top} ${cx - hw * 0.56} ${top + 3} Z`;
    }
    if (shape === "Stiletto") {
      return `M ${cx - hw} ${bot - 7} Q ${cx - hw} ${bot} ${cx} ${bot} Q ${cx + hw} ${bot} ${cx + hw} ${bot - 7} Q ${cx + hw * 0.9} ${cy - 4} ${cx} ${top - 9} Q ${cx - hw * 0.9} ${cy - 4} ${cx - hw} ${bot - 7} Z`;
    }
    if (shape === "Oval") {
      return `M ${cx - hw} ${bot - 7} Q ${cx - hw} ${bot} ${cx} ${bot} Q ${cx + hw} ${bot} ${cx + hw} ${bot - 7} L ${cx + hw} ${cy - h * 0.12} C ${cx + hw} ${top}, ${cx - hw} ${top}, ${cx - hw} ${cy - h * 0.12} Z`;
    }
    // Almond default
    return `M ${cx - hw} ${bot - 7} Q ${cx - hw} ${bot} ${cx} ${bot} Q ${cx + hw} ${bot} ${cx + hw} ${bot - 7} C ${cx + hw} ${cy - h * 0.14}, ${cx + hw * 0.46} ${top - 2}, ${cx} ${top - 4} C ${cx - hw * 0.46} ${top - 2}, ${cx - hw} ${cy - h * 0.14}, ${cx - hw} ${bot - 7} Z`;
  }

  buildNailOverlayMarkup(idx, style, cx, cy, w, h, clipId) {
    const top = cy - h * 0.58 - 10;
    const bot = cy + h * 0.42;
    let decor = "";

    if (style.effect === "french") {
      decor = `<path d="M ${cx - w} ${top} L ${cx + w} ${top} L ${cx + w} ${cy - h * 0.25} Q ${cx} ${cy - h * 0.02} ${cx - w} ${cy - h * 0.25} Z" fill="${style.tip}" />`;
    } else if (style.effect === "ombre") {
      decor = `<rect x="${cx - w}" y="${top}" width="${w * 2}" height="${h * 1.4}" fill="url(#ombre-${idx})" />`;
    } else if (style.effect === "chrome") {
      decor = `<rect x="${cx - w}" y="${top}" width="${w * 2}" height="${h * 1.4}" fill="url(#chrome-${idx})" opacity="0.72" />`;
    } else if (style.effect === "cateye") {
      decor = `<rect x="${cx - w * 0.9}" y="${cy - h * 0.6}" width="${w * 1.8}" height="${h * 1.4}" fill="url(#cateye-${idx})" transform="rotate(-24 ${cx} ${cy})" />`;
    } else if (style.effect === "foil") {
      decor = `
        <path d="M ${cx - 8} ${cy - 18} l 7 -4 l 5 8 l -6 5 z" fill="#e6c37a" opacity="0.92"/>
        <path d="M ${cx + 2} ${cy + 2} l 6 -3 l 3 6 l -7 4 z" fill="#c99b44" opacity="0.88"/>
        <circle cx="${cx - 4}" cy="${cy + 11}" r="2.2" fill="#f0d598"/>
        <circle cx="${cx + 5}" cy="${cy - 12}" r="1.6" fill="#f0d598"/>`;
    } else if (style.effect === "marble") {
      decor = `
        <path d="M ${cx - w * 0.6} ${cy - h * 0.5} Q ${cx + 6} ${cy - 10} ${cx - 5} ${cy + 12} T ${cx + 8} ${bot}" stroke="#ab8054" stroke-width="2" fill="none" opacity="0.75"/>
        <path d="M ${cx + w * 0.5} ${cy - h * 0.45} Q ${cx - 4} ${cy - 2} ${cx + 5} ${cy + 18}" stroke="#ffffff" stroke-width="1.8" fill="none" opacity="0.7"/>`;
    } else if (style.effect === "lineart") {
      decor = `
        <path d="M ${cx - w * 0.42} ${cy + 8} C ${cx - 2} ${cy - 22}, ${cx + 4} ${cy + 16}, ${cx + w * 0.38} ${cy - 22}" stroke="#b88a3e" stroke-width="2" fill="none" stroke-linecap="round"/>
        <circle cx="${cx + 1}" cy="${cy - 2}" r="2.2" fill="#2a2018"/>`;
    } else if (style.effect === "3d") {
      decor = `
        <ellipse cx="${cx}" cy="${cy - 4}" rx="6.2" ry="7.2" fill="#c9a15a" opacity="0.55"/>
        <circle cx="${cx}" cy="${cy - 5}" r="4.6" fill="url(#pearl-orb)" stroke="#dfc07d" stroke-width="1.1"/>
        <circle cx="${cx - 4.5}" cy="${cy + 5}" r="2.2" fill="#f4e6cf" stroke="#d5af64" stroke-width="0.6"/>
        <circle cx="${cx + 4.5}" cy="${cy + 5}" r="2.2" fill="#f4e6cf" stroke="#d5af64" stroke-width="0.6"/>`;
    }

    // Crisp gloss studio highlight strip
    const gloss = `<path d="M ${cx - w * 0.28} ${cy - h * 0.42} Q ${cx - w * 0.34} ${cy} ${cx - w * 0.22} ${cy + h * 0.28}" stroke="rgba(255,255,255,0.62)" stroke-width="${Math.max(2, w * 0.14)}" stroke-linecap="round" fill="none" opacity="0.78"/>
      <ellipse cx="${cx + w * 0.22}" cy="${cy - h * 0.24}" rx="${w * 0.08}" ry="${h * 0.1}" fill="rgba(255,255,255,0.34)"/>`;

    return `<g clip-path="url(#${clipId})">${decor}${gloss}</g>`;
  }

  renderHand() {
    const tone = window.SKIN_TONES.find((t) => t.id === this.toneId) || window.SKIN_TONES[1];
    const fingerLayout = [
      { idx: 0, cx: 88, cy: 192, w: 30, h: 46, rot: -26, label: "Thumb" },
      { idx: 1, cx: 147, cy: 98, w: 27, h: 52, rot: -8, label: "Index" },
      { idx: 2, cx: 198, cy: 76, w: 28, h: 56, rot: 0, label: "Middle" },
      { idx: 3, cx: 249, cy: 98, w: 26, h: 52, rot: 8, label: "Ring" },
      { idx: 4, cx: 292, cy: 150, w: 22, h: 44, rot: 17, label: "Pinky" },
    ];

    const defs = fingerLayout
      .map((f) => {
        const st = window.getNailStyleById(this.fingers[f.idx]);
        const clipPath = this.buildNailPath(f.cx, f.cy, f.w, f.h, this.shape);
        return `
          <clipPath id="nail-clip-${f.idx}"><path d="${clipPath}"/></clipPath>
          <linearGradient id="nail-base-${f.idx}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${st.base}"/>
            <stop offset="100%" stop-color="${st.base2}"/>
          </linearGradient>
          <linearGradient id="ombre-${f.idx}" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="${st.tip}" stop-opacity="0.96"/>
            <stop offset="55%" stop-color="${st.base}" stop-opacity="0.5"/>
            <stop offset="100%" stop-color="${st.base}" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="chrome-${f.idx}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.9"/>
            <stop offset="35%" stop-color="${st.tip}" stop-opacity="0.25"/>
            <stop offset="58%" stop-color="#ffffff" stop-opacity="0.82"/>
            <stop offset="100%" stop-color="${st.base2}" stop-opacity="0.25"/>
          </linearGradient>
          <linearGradient id="cateye-${f.idx}" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="${st.tip}" stop-opacity="0"/>
            <stop offset="42%" stop-color="${st.tip}" stop-opacity="0.1"/>
            <stop offset="50%" stop-color="#fff4d6" stop-opacity="0.88"/>
            <stop offset="58%" stop-color="${st.tip}" stop-opacity="0.25"/>
            <stop offset="100%" stop-color="${st.tip}" stop-opacity="0"/>
          </linearGradient>`;
      })
      .join("");

    const nailsMarkup = fingerLayout
      .map((f) => {
        const st = window.getNailStyleById(this.fingers[f.idx]);
        const nailPath = this.buildNailPath(f.cx, f.cy, f.w, f.h, this.shape);
        const isLocked = this.locked[f.idx];
        return `
          <g class="nail-interactive" data-finger="${f.idx}" transform="rotate(${f.rot} ${f.cx} ${f.cy})" role="button" tabindex="0" aria-label="${f.label} nail: ${st.name}">
            <title>${f.label}: ${st.name} (click to cycle)</title>
            <path d="${nailPath}" fill="url(#nail-base-${f.idx})" stroke="${isLocked ? "#e1c489" : "rgba(255,255,255,0.28)"}" stroke-width="${isLocked ? 2.4 : 1}" />
            ${this.buildNailOverlayMarkup(f.idx, st, f.cx, f.cy, f.w, f.h, `nail-clip-${f.idx}`)}
            ${isLocked ? `<circle cx="${f.cx}" cy="${f.cy + f.h * 0.42 + 12}" r="7.5" fill="#171310" stroke="#e1c489" stroke-width="1.2"/><text x="${f.cx}" y="${f.cy + f.h * 0.42 + 15.5}" text-anchor="middle" fill="#e1c489" class="nail-lock-badge">L</text>` : ""}
          </g>`;
      })
      .join("");

    this.stage.innerHTML = `
      <svg viewBox="0 0 380 430" xmlns="http://www.w3.org/2000/svg" aria-label="Interactive live nail preview hand">
        <defs>
          <radialGradient id="hand-glow" cx="50%" cy="32%" r="58%">
            <stop offset="0%" stop-color="#e1c489" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#0d0b09" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="skin-grad" x1="15%" y1="0%" x2="90%" y2="100%">
            <stop offset="0%" stop-color="${tone.highlight}"/>
            <stop offset="48%" stop-color="${tone.mid}"/>
            <stop offset="100%" stop-color="${tone.shadow}"/>
          </linearGradient>
          <linearGradient id="gold-bracelet" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#8f6826"/>
            <stop offset="35%" stop-color="#f2d699"/>
            <stop offset="70%" stop-color="#c9a15a"/>
            <stop offset="100%" stop-color="#7c571d"/>
          </linearGradient>
          <radialGradient id="pearl-orb" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="65%" stop-color="#efe3d2"/>
            <stop offset="100%" stop-color="#c4ab8a"/>
          </radialGradient>
          ${defs}
        </defs>

        <rect width="380" height="430" fill="url(#hand-glow)"/>

        <!-- Soft silk cuff drape at wrist -->
        <ellipse cx="195" cy="405" rx="92" ry="40" fill="rgba(201,161,90,0.08)" stroke="rgba(225,196,137,0.18)"/>

        <!-- Sculpted Hand Silhouette -->
        <g>
          <!-- Wrist -->
          <path d="M 136 332 L 130 430 L 266 430 L 254 328 Z" fill="url(#skin-grad)"/>
          <!-- Thumb -->
          <path d="M 142 320 C 102 296, 72 246, 68 205 C 65 184, 86 178, 104 198 C 122 218, 138 250, 152 270 Z" fill="url(#skin-grad)"/>
          <!-- Index -->
          <path d="M 134 252 C 130 198, 128 134, 131 102 C 132 82, 162 82, 164 104 C 168 142, 174 202, 176 248 Z" fill="url(#skin-grad)"/>
          <!-- Middle -->
          <path d="M 176 246 C 176 184, 179 114, 182 82 C 183 62, 213 62, 215 84 C 218 118, 220 184, 219 246 Z" fill="url(#skin-grad)"/>
          <!-- Ring -->
          <path d="M 218 248 C 222 194, 228 134, 232 102 C 234 82, 264 84, 265 106 C 266 140, 260 202, 256 254 Z" fill="url(#skin-grad)"/>
          <!-- Pinky -->
          <path d="M 255 262 C 262 222, 272 178, 278 152 C 282 134, 307 138, 305 158 C 300 192, 286 246, 274 282 Z" fill="url(#skin-grad)"/>
          <!-- Palm & Knuckle Shade -->
          <path d="M 130 245 Q 198 228 274 274 Q 272 342 252 356 Q 194 374 138 352 Q 124 310 130 245 Z" fill="url(#skin-grad)"/>
          <!-- Subtle finger contour shadows -->
          <path d="M 175 232 Q 176 258 175 278" stroke="${tone.shadow}" stroke-width="2" opacity="0.24" stroke-linecap="round"/>
          <path d="M 217 230 Q 218 256 216 278" stroke="${tone.shadow}" stroke-width="2" opacity="0.24" stroke-linecap="round"/>
          <path d="M 255 244 Q 252 268 248 286" stroke="${tone.shadow}" stroke-width="2" opacity="0.22" stroke-linecap="round"/>
          <!-- Brushed gold luxury bracelet cuff -->
          <path d="M 129 370 Q 196 392 260 368 L 262 380 Q 196 405 129 382 Z" fill="url(#gold-bracelet)"/>
          <circle cx="196" cy="390" r="4" fill="#fff0c6"/>
        </g>

        <!-- Clickable live nails -->
        ${nailsMarkup}
      </svg>
    `;

    this.stage.querySelectorAll(".nail-interactive").forEach((el) => {
      const cycle = () => {
        const idx = parseInt(el.dataset.finger, 10);
        const curPos = window.NAIL_STYLES.findIndex((s) => s.id === this.fingers[idx]);
        const nextStyle = window.NAIL_STYLES[(curPos + 1) % window.NAIL_STYLES.length];
        this.setFinger(idx, nextStyle.id, null);
        if (window.studioAudio) window.studioAudio.tick(680 + idx * 55, 0.035);
      };
      el.addEventListener("click", cycle);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          cycle();
        }
      });
    });

    const state = this.getState();
    if (this.activeTitleEl) {
      this.activeTitleEl.textContent = state.isMixed ? "Custom 5-Finger Mix" : state.primaryStyle.name;
    }
    if (this.comboEl) {
      this.comboEl.innerHTML = this.fingers
        .map((id, i) => `<span class="hand-combo-pill"><strong>${window.NAIL_FINGERS[i]}:</strong> ${window.getNailStyleById(id).shortName}</span>`)
        .join("");
    }
  }
}

window.InteractiveHandPreview = InteractiveHandPreview;
