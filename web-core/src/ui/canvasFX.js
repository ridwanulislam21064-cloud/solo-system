/**
 * Lightweight 2D Canvas Background FX Engine
 * - Capped at ~30 FPS for ultra-low GPU overhead on integrated graphics
 * - Auto-pauses when document is hidden
 * - Morphs cleanly across all 10 Solo Leveling Rank Tiers + Blood-Red Penalty Zone
 */
const COSMIC_RUNES = ['ᛟ', 'ᚦ', 'ᛉ', 'ᛊ', 'ᛞ', 'ᛈ', '◈', '✧', '⟁', 'Ω'];
const SHADOW_RUNES = ['ᛉ', 'ᚦ', 'ᛜ', 'ᛟ', 'ᛈ', '❖'];

export class CanvasFX {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.rank = null;
    this.penaltyMode = false;
    this.warningMode = false;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.particles = [];
    this.arcs = [];
    this.rotation = 0;
    this.lastFrameTime = 0;
    this.targetIntervalMs = 1000 / 32; // Smooth ~32 FPS, very light on integrated GPU
    this.rafId = null;

    this._handleResize = this._handleResize.bind(this);
    this._loop = this._loop.bind(this);
    window.addEventListener('resize', this._handleResize);
    this._handleResize();
  }

  _handleResize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5); // Cap DPR to 1.5 for GPU savings
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.rank) {
      this._initParticles();
    }
  }

  setProfile(rank, { penaltyMode = false, warningMode = false } = {}) {
    const rankChanged = !this.rank || this.rank.key !== rank.key;
    const modeChanged = this.penaltyMode !== penaltyMode || this.warningMode !== warningMode;
    this.rank = rank;
    this.penaltyMode = penaltyMode;
    this.warningMode = warningMode;
    if (rankChanged || modeChanged) {
      this._initParticles();
    }
  }

  _initParticles() {
    const profile = this.penaltyMode ? 'penalty_embers' : this.rank?.particleProfile || 'dust';
    let count = 32;
    if (profile === 'dust') count = 28;
    else if (profile === 'cosmic_sacred') count = 48;
    else if (profile === 'shadow_smoke') count = 38;
    else if (profile === 'penalty_embers') count = 45;

    this.particles = Array.from({ length: count }, () => this._spawnParticle(profile, true));
    this.arcs = [];
  }

  _spawnParticle(profile, randomY = false) {
    const x = Math.random() * this.width;
    const y = randomY ? Math.random() * this.height : this.height + 10 + Math.random() * 40;
    const isRune =
      (profile === 'cosmic_sacred' && Math.random() < 0.24) ||
      (profile === 'shadow_smoke' && Math.random() < 0.22);

    return {
      x,
      y: profile === 'halo_flares' && !randomY ? -15 : y,
      vx: (Math.random() - 0.5) * (profile === 'sparks' || profile === 'mana_sparks' ? 0.9 : 0.45),
      vy:
        profile === 'halo_flares'
          ? 0.35 + Math.random() * 0.55
          : -(0.25 + Math.random() * (profile === 'penalty_embers' ? 1.5 : 0.85)),
      size:
        profile === 'shadow_smoke'
          ? 12 + Math.random() * 24
          : profile === 'cosmic_sacred'
            ? 1.5 + Math.random() * 3.2
            : 1.5 + Math.random() * 2.8,
      alpha: 0.2 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      rune: isRune
        ? (profile === 'cosmic_sacred' ? COSMIC_RUNES : SHADOW_RUNES)[
            Math.floor(Math.random() * (profile === 'cosmic_sacred' ? COSMIC_RUNES.length : SHADOW_RUNES.length))
          ]
        : null
    };
  }

  start() {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this._loop);
  }

  stop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _loop(timestamp) {
    this.rafId = requestAnimationFrame(this._loop);
    if (document.hidden) return;
    if (timestamp - this.lastFrameTime < this.targetIntervalMs) return;
    const dt = Math.min(0.08, (timestamp - this.lastFrameTime) / 1000 || 0.032);
    this.lastFrameTime = timestamp;
    this._render(dt, timestamp / 1000);
  }

  _render(dt, t) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const profile = this.penaltyMode ? 'penalty_embers' : this.rank?.particleProfile || 'dust';
    const pal = this.rank?.palette || {
      primary: '#00e5ff',
      secondary: '#a855f7',
      bgTop: '#050c1f',
      bgBottom: '#03060f',
      particle: 'rgba(0, 229, 255, 0.5)'
    };

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (this.penaltyMode) {
      const pulse = 0.08 * Math.sin(t * 4);
      grad.addColorStop(0, `rgb(${Math.round(35 + pulse * 100)}, 4, 10)`);
      grad.addColorStop(1, '#080104');
    } else if (this.warningMode) {
      grad.addColorStop(0, '#1a1405');
      grad.addColorStop(1, '#080602');
    } else {
      grad.addColorStop(0, pal.bgTop);
      grad.addColorStop(1, pal.bgBottom);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle ambient aura glow behind center-right HUD
    const hudCenterX = w * 0.66;
    const hudCenterY = h * 0.5;
    const auraRadius = Math.min(w, h) * 0.52;
    const aura = ctx.createRadialGradient(hudCenterX, hudCenterY, 20, hudCenterX, hudCenterY, auraRadius);
    if (this.penaltyMode) {
      aura.addColorStop(0, 'rgba(239, 68, 68, 0.24)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else if (profile === 'crackling_arcs') {
      // S-Rank Shadow Awakening: cyan core + magenta/violet bleed from bottom
      const bottomAura = ctx.createRadialGradient(hudCenterX, h * 0.85, 30, hudCenterX, h * 0.85, auraRadius * 1.1);
      bottomAura.addColorStop(0, 'rgba(168, 85, 247, 0.34)');
      bottomAura.addColorStop(0.45, 'rgba(236, 72, 153, 0.14)');
      bottomAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bottomAura;
      ctx.fillRect(0, 0, w, h);

      aura.addColorStop(0, 'rgba(0, 229, 255, 0.14)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else if (profile === 'cosmic_sacred') {
      aura.addColorStop(0, 'rgba(192, 132, 252, 0.20)');
      aura.addColorStop(0.5, 'rgba(251, 191, 36, 0.08)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      aura.addColorStop(0, pal.particle.replace(/[\d.]+\)$/, '0.14)'));
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    }
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    // Special Rank-Specific Backdrop Layers
    if (!this.penaltyMode) {
      if (profile === 'cosmic_sacred') {
        this._drawSacredGeometry(ctx, hudCenterX, hudCenterY, Math.min(w, h) * 0.38, t);
      } else if (profile === 'halo_flares') {
        this._drawRulerHalo(ctx, hudCenterX, hudCenterY, Math.min(w, h) * 0.34, t);
      } else if (profile === 'crackling_arcs') {
        this._drawManaArcs(ctx, dt, hudCenterX, hudCenterY);
      }
    }

    // Particles / Runes / Smoke
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.x += p.vx + Math.sin(t + p.phase) * 0.18;
      p.y += p.vy;

      const outTop = p.y < -30;
      const outBottom = p.y > h + 40;
      if (outTop || outBottom || p.x < -40 || p.x > w + 40) {
        this.particles[i] = this._spawnParticle(profile, false);
        continue;
      }

      const flicker = 0.65 + 0.35 * Math.sin(t * 2.5 + p.phase);
      const alpha = p.alpha * flicker;

      if (p.rune) {
        ctx.save();
        ctx.font = `${profile === 'cosmic_sacred' ? 16 : 15}px Georgia, serif`;
        ctx.fillStyle =
          profile === 'cosmic_sacred'
            ? `rgba(251, 191, 36, ${alpha * 0.72})`
            : `rgba(192, 132, 252, ${alpha * 0.65})`;
        ctx.fillText(p.rune, p.x, p.y);
        ctx.restore();
      } else if (profile === 'shadow_smoke') {
        const sg = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.size);
        sg.addColorStop(0, `rgba(147, 51, 234, ${alpha * 0.32})`);
        sg.addColorStop(0.5, `rgba(35, 10, 58, ${alpha * 0.24})`);
        sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = this.penaltyMode
          ? `rgba(248, 113, 113, ${alpha})`
          : this.warningMode
            ? `rgba(250, 204, 21, ${alpha})`
            : pal.particle.replace(/[\d.]+\)$/, `${alpha.toFixed(2)})`);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _drawManaArcs(ctx, dt, cx, cy) {
    if (Math.random() < 0.1 && this.arcs.length < 4) {
      const startX = cx + (Math.random() - 0.5) * 460;
      const startY = cy + 120 + (Math.random() - 0.5) * 260;
      const pts = [{ x: startX, y: startY }];
      for (let s = 1; s <= 5; s++) {
        pts.push({
          x: pts[s - 1].x + (Math.random() - 0.5) * 46,
          y: pts[s - 1].y - 18 - Math.random() * 22
        });
      }
      this.arcs.push({ pts, life: 0.22, violet: Math.random() < 0.55 });
    }

    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const arc = this.arcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        this.arcs.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = arc.violet
        ? `rgba(192, 132, 252, ${arc.life * 3.8})`
        : `rgba(0, 229, 255, ${arc.life * 3.8})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      arc.pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawRulerHalo(ctx, cx, cy, r, t) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.06);
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.12)';
    ctx.setLineDash([8, 12]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawSacredGeometry(ctx, cx, cy, radius, t) {
    ctx.save();
    ctx.translate(cx, cy);

    // Outer slowly rotating magic circle
    ctx.save();
    ctx.rotate(t * 0.08);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(192, 132, 252, 0.22)';
    ctx.setLineDash([6, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inscribed hexagram (two equilateral triangles)
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const angle = (i * Math.PI * 2) / 3 + (k * Math.PI) / 3;
        const px = Math.cos(angle) * radius * 0.86;
        const py = Math.sin(angle) * radius * 0.86;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = k === 0 ? 'rgba(56, 189, 248, 0.18)' : 'rgba(245, 208, 254, 0.18)';
      ctx.stroke();
    }
    ctx.restore();

    // Inner counter-rotating octagon
    ctx.save();
    ctx.rotate(-t * 0.12);
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const angle = (i * Math.PI * 2) / 8;
      const px = Math.cos(angle) * radius * 0.54;
      const py = Math.sin(angle) * radius * 0.54;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }
}
