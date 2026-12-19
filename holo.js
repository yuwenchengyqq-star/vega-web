/* Vega's hologram for the phone: the same design as the PC overlay (vega/overlay.py HoloRenderer), drawn on a
   canvas. Tilted discs that precess (inner ring, level meter, comet arcs, dial), three tumbling rings with a running
   light, a star core with a lens glint, ripples. States cross-fade; motion is integrated so nothing jumps.
   Usage: const h = new Holo(canvas); h.start(); h.state = 'listening'; h.level = 0.4; h.setColor('#46d9ff'). */
'use strict';
class Holo {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.state = 'idle'; this.level = 0; this.running = false;
    this.w = {idle: 1, listening: 0, thinking: 0, speaking: 0};
    this.spin = 0; this.rip = 0; this.lv = 0; this.last = null; this.t0 = performance.now();
    this.sx = 0; this.sv = 0; this.prevWant = 'idle';   // a small spring: the ring swells and settles when its state changes
    this.bars = new Float32Array(32).fill(2);
    this.setColor('#46d9ff');
    const ring = (r, n) => { const a = []; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2; a.push([Math.cos(t) * r, Math.sin(t) * r, t]); } return a; };
    // discs: points in their own plane (x, y) + tilt, precession speed/phase, spin, brightness
    this.discs = [
      {kind: 'line', pts: ring(21, 64), rad: 21, tilt: .85, prec: .50, ph: .3, spin: 0, bright: .62},
      {kind: 'bars', rad: 54, tilt: .60, prec: -.33, ph: 2.1, spin: 0, bright: .75},
      {kind: 'arcs', pts: ring(61, 180), rad: 61, tilt: .75, prec: .27, ph: 4.0, spin: 0, bright: .85},
      {kind: 'dial', rad: 76.5, tilt: .70, prec: -.21, ph: 5.2, spin: .05, bright: .85}];
    this.gyros = [[1.15, .50, .21, .13, .9], [1.15, -.50, -.17, .19, -.7], [.35, 1.30, .11, -.23, .5]];
    this.gyroPts = ring(93, 120);
    this.sparks = []; let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 10; i++) this.sparks.push([70 + rnd() * 42, .4 + rnd() * .6, -.8 + rnd() * 1.6, rnd() * 6.28, (.25 + rnd() * .65) * (rnd() < .5 ? -1 : 1)]);
  }
  // 字符画: the same hologram, redrawn entirely out of characters (like the PC)
  setLook(name) { this.look = name === '字符画' ? 'glyph' : 'line'; }
  static glyphSet() {
    if (Holo._gs) return Holo._gs;
    const cs = '!"#$%&()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]^_abcdefghijklmnopqrstuvwxyz{|}~';
    const c = document.createElement('canvas'); c.width = 12; c.height = 20; const x = c.getContext('2d', {willReadFrequently: true});
    x.font = '18px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const ink = [];
    for (const ch of cs) { x.clearRect(0, 0, 12, 20); x.fillStyle = '#fff'; x.fillText(ch, 6, 10);
      const d = x.getImageData(0, 0, 12, 20).data; let s = 0; for (let i = 3; i < d.length; i += 4) s += d[i]; ink.push([s, ch]); }
    const order = ink.filter(a => a[0] > 0).sort((a, b) => a[0] - b[0]).map(a => a[1]);
    const LV = 10, V = 6, table = [[]];                     // table[level][variant]
    for (let lv = 1; lv < LV; lv++) { const lo = Math.floor((lv - 1) / (LV - 1) * order.length), hi = Math.max(lo + 1, Math.floor(lv / (LV - 1) * order.length));
      const row = []; for (let v = 0; v < V; v++) row.push(order[lo + v % (hi - lo)]); table.push(row); }
    const seed = []; let r = 7; for (let i = 0; i < 4096; i++) { r = (r * 16807) % 2147483647; seed.push(r / 2147483647); }
    return (Holo._gs = {table, LV, V, seed, lines: ['-', '\\', '|', '/']});
  }
  _toGlyphs(W, H) {
    const o = this.off, ow = o.width, oh = o.height, cw = 6, ch = 10, gw = Math.floor(ow / cw), gh = Math.floor(oh / ch);
    const d = this.offCtx.getImageData(0, 0, ow, oh).data, G = Holo.glyphSet(), t = (performance.now() - this.t0) / 1000;
    const g = this.ctx; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H);
    const sx = W / ow, sy = H / oh, ox = (ow - gw * cw) / 2, oy = (oh - gh * ch) / 2;
    g.font = `${Math.max(6, Math.round(ch * sy * .95))}px ui-monospace, "Roboto Mono", "Droid Sans Mono", monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
      let tot = 0, pk = 0, mx = 0, my = 0, sxx = 0, syy = 0, sxy = 0, cr = 0, cg = 0, cb = 0;
      for (let yy = 0; yy < ch; yy++) {
        let i = ((oy + cy * ch + yy) * ow + ox + cx * cw) * 4;
        for (let xx = 0; xx < cw; xx++, i += 4) {
          const a = d[i + 3]; if (!a) continue;
          const r = d[i] * a / 255, gg = d[i + 1] * a / 255, b = d[i + 2] * a / 255, l = Math.max(r, gg, b);
          tot += l; if (l > pk) pk = l; mx += l * xx; my += l * yy; sxx += l * xx * xx; syy += l * yy * yy; sxy += l * xx * yy;
          if (r > cr) cr = r; if (gg > cg) cg = gg; if (b > cb) cb = b;
        }
      }
      if (pk <= 14) continue;
      mx /= tot; my /= tot; const vxx = sxx / tot - mx * mx, vyy = syy / tot - my * my, vxy = sxy / tot - mx * my;
      const aniso = Math.hypot(vxx - vyy, 2 * vxy) / (vxx + vyy + 1e-3), mL = tot / (cw * ch) / 255, pL = pk / 255;
      let chr, strength;
      if (aniso > .5 && mL < .45 * pL && pL > .22) {          // a thin line through the cell: - \ | / along it
        const k = ((Math.round(0.5 * Math.atan2(2 * vxy, vxx - vyy) / (Math.PI / 4)) % 4) + 4) % 4;
        chr = G.lines[k]; strength = pL;
      } else {                                                 // glow: lighter . : - to denser # @
        const L = Math.min(1, mL * 2.4) ** .75, lv = Math.min(G.LV - 1, Math.max(1, Math.floor(L * (G.LV - 1)) + 1));
        const n = cy * gw + cx, sd = G.seed[n % 4096];
        chr = G.table[lv][(Math.floor(sd * 50 + t * (.15 + sd * 1.45)) + Math.floor(sd * 997)) % G.V]; strength = L;
      }
      const m = Math.max(cr, cg, cb, 1), b = Math.min(1, .55 + .65 * strength) * 255 / m;
      g.fillStyle = `rgb(${cr * b | 0},${cg * b | 0},${cb * b | 0})`;
      g.fillText(chr, (ox + cx * cw + cw / 2) * sx, (oy + cy * ch + ch / 2) * sy);
    }
  }
  setColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const v = m ? parseInt(m[1], 16) : 0x46d9ff;
    const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255], mix = k => c.map(x => Math.round(x + (255 - x) * k));
    this.core = c; this.ringC = mix(.45); this.accent = mix(.85);
  }
  // full frame rate while it listens, thinks or talks (and a moment after); resting, half the frames — the motion is
  // timed by the clock so it moves the same, it just costs the battery half as much
  start() { if (this.running) return; this.running = true; const f = now => { if (!this.running) return;
    if (this.state !== 'idle' || this.level > 0.02) this.active = now;
    if (now - (this.active || 0) < 2500 || now - (this.drawn || 0) > 30) { this.drawn = now; try { this.frame(now); } catch (e) {} }
    requestAnimationFrame(f); }; requestAnimationFrame(f); }
  stop() { this.running = false; }
  // where a point of a tilted disc lands (x, y on screen, z = depth -1..1)
  static tilt(px, py, D, t, spin) {
    const al = D.tilt * (.85 + .15 * Math.sin(t * .37 + D.ph)), phi = D.ph + D.prec * spin;
    const ca = Math.cos(al), sa = Math.sin(al), cp = Math.cos(phi), sp = Math.sin(phi);
    const nd = (px * cp + py * sp) * (1 - ca);
    return [px * ca + cp * nd, py * ca + sp * nd, (py * cp - px * sp) * sa / D.rad];
  }
  frame(now) {
    const cv = this.cv, dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (!W || !H) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const glyph = this.look === 'glyph';                    // 字符画: draw small off screen, then as characters
    if (glyph) {
      if (!this.off) { this.off = document.createElement('canvas'); this.offCtx = this.off.getContext('2d', {willReadFrequently: true}); }
      const ow = Math.round(cv.clientWidth * 1.5), oh = Math.round(cv.clientHeight * 1.5);
      if (this.off.width !== ow || this.off.height !== oh) { this.off.width = ow; this.off.height = oh; }
    }
    const DW = glyph ? this.off.width : W, DH = glyph ? this.off.height : H;
    const t = (now - this.t0) / 1000, dt = this.last === null ? 0 : Math.min(.2, Math.max(0, t - this.last)); this.last = t;
    const want = this.w[this.state] === undefined ? 'idle' : this.state;
    if (want !== this.prevWant) { this.sv += want === 'idle' ? -1.2 : 2.4; this.prevWant = want; }
    for (let left = dt; left > 0; left -= 1 / 120) {                 // damped spring, small fixed steps (stable)
      const h = Math.min(left, 1 / 120); this.sv += (-160 * this.sx - 11 * this.sv) * h; this.sx += this.sv * h;
    }
    const pop = 1 + .3 * this.sx;                                    // ~4% swell at most
    for (const k in this.w) this.w[k] += ((k === want ? 1 : 0) - this.w[k]) * (dt ? Math.min(1, dt * 6) : 1);
    const {idle: wi, listening: wl, thinking: wt, speaking: ws} = this.w;
    const target = Math.max(0, Math.min(1, this.level || 0));
    this.lv += (target - this.lv) * Math.min(1, dt * (target > this.lv ? 18 : 7)); const level = this.lv;
    const speed = wi * 1 + wl * 1.6 + wt * 3.2 + ws * 1.4, breathe = .5 + .5 * Math.sin(t * 1.3);
    const energy = wi * (.55 + .12 * breathe) + wl * .85 + wt * (.8 + .15 * Math.sin(t * 6)) + ws * .75 + .6 * level;
    this.spin += speed * dt; const spin = this.spin;
    const g = glyph ? this.offCtx : this.ctx, k = Math.min(DW, DH) / 236, cx = DW / 2, cy = DH / 2;
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, DW, DH);
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    g.setTransform(k * pop, 0, 0, k * pop, cx, cy);             // logical units from here on, centre at 0,0
    // core glow and hot centre
    const sig = 15 + 9 * level + 2.5 * breathe * wi;
    let gr = g.createRadialGradient(0, 0, 0, 0, 0, sig * 2.2);
    gr.addColorStop(0, rgba(this.core, .62 * energy)); gr.addColorStop(.45, rgba(this.core, .62 * energy * .37)); gr.addColorStop(1, rgba(this.core, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, sig * 2.2, 0, 7); g.fill();
    const hr = (4.2 + 2.5 * level) * 2.6;
    gr = g.createRadialGradient(0, 0, 0, 0, 0, hr);
    gr.addColorStop(0, rgba(this.accent, 1)); gr.addColorStop(.35, rgba(this.accent, .55)); gr.addColorStop(1, rgba(this.accent, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, hr, 0, 7); g.fill();
    // lens glint
    const gl = (.35 + .25 * energy) * (.8 + .2 * Math.sin(t * 2.3));
    gr = g.createLinearGradient(-66, 0, 66, 0);
    gr.addColorStop(0, rgba(this.accent, 0)); gr.addColorStop(.5, rgba(this.accent, gl)); gr.addColorStop(1, rgba(this.accent, 0));
    g.fillStyle = gr; g.fillRect(-66, -.7, 132, 1.4);
    gr = g.createLinearGradient(0, -30, 0, 30);
    gr.addColorStop(0, rgba(this.accent, 0)); gr.addColorStop(.5, rgba(this.accent, gl * .6)); gr.addColorStop(1, rgba(this.accent, 0));
    g.fillStyle = gr; g.fillRect(-.7, -30, 1.4, 60);
    // ripple travelling out from the core
    this.rip = (this.rip + dt * (wi / 3.6 + wl / 1.6 + wt / 1.1 + ws / 1.3)) % 1; const f = this.rip;
    const amp = (1 - f) ** 2 * Math.min(1, f * 12) * (.22 + .5 * level * (ws + wl));
    g.strokeStyle = rgba(this.core, amp); g.lineWidth = 2 + 4 * f; g.beginPath(); g.arc(0, 0, 22 + 92 * f, 0, 7); g.stroke();
    const glow = .75 + .5 * energy;
    // level meter heights (32, mirrored left/right)
    const nb = 64, blen = 24;
    for (let i = 0; i < 32; i++) {
      const wob = .5 + .5 * Math.sin(i * 1.7 + t * 9) * Math.sin(i * .61 - t * 5.3);
      const h = 2 + (ws + wl) * blen * Math.min(1, level * 1.5) * (.25 + .75 * wob)
        + wt * 7 * (.5 + .5 * Math.cos(i * (2 * Math.PI / nb) * 3 - t * 5)) ** 3
        + wi * 2.6 * (.5 + .5 * Math.sin(i * .42 - t * 1.4)) ** 2;
      this.bars[i] += (h - this.bars[i]) * (dt ? Math.min(1, dt * (h > this.bars[i] ? 22 : 9)) : 1);
    }
    // the tilted discs
    for (const D of this.discs) {
      const lum = z => (.62 + .38 * z) * D.bright * glow;
      if (D.kind === 'line') {
        const boost = D === this.discs[0] ? 1 + wl * (.6 + 1.5 * level) : 1;
        g.lineWidth = 1.1; let prev = null;
        for (let i = 0; i <= D.pts.length; i++) {
          const p = D.pts[i % D.pts.length], q = Holo.tilt(p[0], p[1], D, t, spin);
          if (prev) { g.strokeStyle = rgba(this.ringC, lum((q[2] + prev[2]) / 2) * boost); g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(q[0], q[1]); g.stroke(); }
          prev = q;
        }
      } else if (D.kind === 'bars') {
        g.lineWidth = 1.3;
        for (let i = 0; i < nb; i++) {
          const a = (i + .5) / nb * Math.PI * 2, h = this.bars[Math.min(i, nb - 1 - i)], sx = Math.sin(a), sy = -Math.cos(a);
          const p0 = Holo.tilt(sx * 30, sy * 30, D, t, spin), p1 = Holo.tilt(sx * (30 + h), sy * (30 + h), D, t, spin);
          g.strokeStyle = rgba(this.ringC, lum(p0[2]) * .9); g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke();
        }
      } else if (D.kind === 'arcs') {
        g.lineWidth = 1.8; let prev = null;
        const shift = .5 * spin + .45 * Math.sin(t * .6);
        for (let i = 0; i <= D.pts.length; i++) {
          const p = D.pts[i % D.pts.length], q = Holo.tilt(p[0], p[1], D, t, spin);
          let fr = ((p[2] - shift) * 3 / (2 * Math.PI)) % 1; if (fr < 0) fr += 1;
          const head = Math.max(0, Math.min(1, (fr - .42) * 1.75)) ** 2;
          if (prev && head > .01) { g.strokeStyle = rgba(this.ringC, lum(q[2]) * head); g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(q[0], q[1]); g.stroke(); }
          prev = q;
        }
      } else if (D.kind === 'dial') {
        const rot = D.spin * spin;
        for (let i = 0; i < 120; i++) {
          const major = i % 10 === 0, a = i / 120 * Math.PI * 2 + rot, r0 = 70.6, r1 = major ? 76.5 : 72.6;
          const p0 = Holo.tilt(Math.sin(a) * r0, -Math.cos(a) * r0, D, t, spin), p1 = Holo.tilt(Math.sin(a) * r1, -Math.cos(a) * r1, D, t, spin);
          g.lineWidth = major ? 1.6 : .9; g.strokeStyle = rgba(this.ringC, lum(p0[2]) * (major ? 1 : .55));
          g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke();
        }
      }
    }
    // three big rings tumbling freely, each with a light running round it
    g.lineWidth = .9;
    for (const [ax, ay, wx, wy, bead] of this.gyros) {
      const a = ax + wx * spin, b = ay + wy * spin, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      const head = bead * spin * 1.3; let prev = null;
      for (let i = 0; i <= this.gyroPts.length; i++) {
        const p = this.gyroPts[i % this.gyroPts.length], y1 = p[1] * ca, z1 = p[1] * sa;
        const x = p[0] * cb + z1 * sb, z = (-p[0] * sb + z1 * cb) / 93;
        let d = (head - p[2]) % (2 * Math.PI); if (d < 0) d += 2 * Math.PI;
        if (prev) {
          const l = (.16 + .34 * (z + 1) / 2 + .9 * Math.exp(-d * 2.4)) * (.55 + .35 * energy);
          g.strokeStyle = rgba(this.ringC, l * 1.3); g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(x, y1); g.stroke();
        }
        prev = [x, y1];
      }
    }
    // sparks
    for (const [rad, ell, tl, ph, sp] of this.sparks) {
      const a = ph + sp * spin, u = rad * Math.cos(a), v = rad * Math.sin(a) * ell;
      const x = u * Math.cos(tl) - v * Math.sin(tl), y = u * Math.sin(tl) + v * Math.cos(tl);
      const tw = .55 + .45 * Math.sin(t * (1.5 + Math.abs(sp) * 3) + ph * 7);
      g.fillStyle = rgba(this.accent, (.45 + .4 * energy) * tw * .8); g.beginPath(); g.arc(x, y, 1.2, 0, 7); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    if (glyph) this._toGlyphs(W, H);
  }
}
window.Holo = Holo;
