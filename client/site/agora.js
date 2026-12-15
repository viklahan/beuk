/* Agora (/agora): the headline that gathers, and the time of day.
   The headline is real text in the page (h1#agora-head). This script reads
   where the browser set each word, samples that ink into grains, and draws
   the grains on a canvas laid over the hero: they lift off as four flocks
   (the four people the page names), fly, and settle back into the words;
   then the canvas fades and the real heading shows again. With reduced
   motion on, or no 2D canvas, nothing here runs and the heading simply
   stays. Plain 2D canvas, no library, no network. */
(function () {
  'use strict';
  var KEY = 'beuk.agora.theme';
  var root = document.documentElement;
  var hero = document.getElementById('agora-hero');
  var head = document.getElementById('agora-head');
  var stage = document.getElementById('agora-stage');
  var dawn = document.getElementById('agora-dawn');
  var dusk = document.getElementById('agora-dusk');
  if (!hero || !head || !stage) { return; }

class Swarm {
  constructor() { this._root = root; this._hero = hero; this._h1 = head; this._stage = stage; }

  boot() {
    if (this._booted) { return; }
    const self = this;
    const root = this._root, hero = this._hero, cv = this._stage, h1 = this._h1;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = cv.getContext ? cv.getContext('2d') : null;
    if (reduce || !ctx) { return; }
    this._booted = true;
    this.ctx = ctx;
    this.mode = 'rest';
    this.visible = true;
    this.clock = 0;
    this.ptr = { x: 0, y: 0, on: false };
    this.chips = root.querySelectorAll('[data-chip]');
    this.readColors();
    this._tick = function (now) { self.tick(now); };
    this._onMove = function (e) {
      const r = hero.getBoundingClientRect();
      const sc = (r.width / hero.offsetWidth) || 1;
      self.ptr.x = (e.clientX - r.left) / sc; self.ptr.y = (e.clientY - r.top) / sc; self.ptr.on = true;
    };
    this._onLeave = function () { self.ptr.on = false; };
    hero.addEventListener('pointermove', this._onMove);
    hero.addEventListener('pointerleave', this._onLeave);
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(function () {
        clearTimeout(self._rt);
        self._rt = setTimeout(function () { if (self.n) { self.rebuild(); } }, 180);
      });
      this._ro.observe(hero);
    }
    if (window.IntersectionObserver) {
      this._io = new IntersectionObserver(function (es) {
        self.visible = es[es.length - 1].isIntersecting;
        if (self.visible) { self.kick(); }
      });
      this._io.observe(hero);
    }
    const ready = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    ready.then(function () {
      self.build();
      self._auto = setTimeout(function () {
        self.fly();
        self._auto = setTimeout(function () { self.land(); }, 3200);
      }, 900);
    });
  }

  readColors() {
    if (!this._root) { return; }
    const cs = getComputedStyle(this._root);
    const g = function (n, d) { const v = cs.getPropertyValue(n).trim(); return v || d; };
    this.cHead = g('--head', '#0d4a5f');
    this.cFlock = [g('--f0', '#b7791f'), g('--f1', '#b3523a'), g('--f2', '#2f7a83'), g('--f3', '#7d4f86')];
  }

  build() {
    const hero = this._hero, cv = this._stage, h1 = this._h1;
    const W = hero.offsetWidth, H = hero.offsetHeight;
    if (!W || !H) { return; }
    const hr = hero.getBoundingClientRect();
    const sc = (hr.width / W) || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    this.W = W; this.H = H; this.dpr = dpr;

    const off = document.createElement('canvas');
    off.width = W; off.height = H;
    const o = off.getContext('2d', { willReadFrequently: true });
    const cs = getComputedStyle(h1);
    const fpx = parseFloat(cs.fontSize) || 48;
    o.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    if ('letterSpacing' in o && cs.letterSpacing !== 'normal') { o.letterSpacing = cs.letterSpacing; }
    o.textBaseline = 'alphabetic';
    o.fillStyle = '#000';
    const spans = [];
    const walker = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let node = walker.nextNode();
    while (node) {
      const txt = node.nodeValue;
      const re = /\S+/g;
      let m = re.exec(txt);
      while (m) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const r = range.getClientRects()[0];
        if (r) {
          const x = (r.left - hr.left) / sc, top = (r.top - hr.top) / sc, hgt = r.height / sc;
          const mt = o.measureText(m[0]);
          const asc = mt.fontBoundingBoxAscent || fpx * 0.8;
          const desc = mt.fontBoundingBoxDescent || fpx * 0.2;
          o.fillText(m[0], x, top + (hgt - (asc + desc)) / 2 + asc);
          spans.push({ x0: x - 3, x1: x + mt.width + 3, y0: top - 6, y1: top + hgt + 6 });
        }
        m = re.exec(txt);
      }
      node = walker.nextNode();
    }
    if (!spans.length) { this.n = 0; return; }
    let ya = H, yb = 0;
    for (let i = 0; i < spans.length; i++) { ya = Math.min(ya, spans[i].y0); yb = Math.max(yb, spans[i].y1); }
    ya = Math.max(0, Math.floor(ya)); yb = Math.min(H, Math.ceil(yb));
    const data = o.getImageData(0, ya, W, Math.max(1, yb - ya)).data;
    const rows = yb - ya;
    let ink = 0;
    for (let i = 3; i < data.length; i += 4) { if (data[i] > 110) { ink++; } }
    const cap = W < 700 ? 3600 : 9000;
    const step = Math.max(2, Math.ceil(Math.sqrt(ink / cap)));
    const pts = [];
    for (let y = (step >> 1); y < rows; y += step) {
      for (let x = (step >> 1); x < W; x += step) {
        if (data[(y * W + x) * 4 + 3] > 110) {
          const py = y + ya;
          let w = 0;
          for (let s = 0; s < spans.length; s++) {
            const sp = spans[s];
            if (x >= sp.x0 && x <= sp.x1 && py >= sp.y0 && py <= sp.y1) { w = s; break; }
          }
          pts.push(x, py, w);
        }
      }
    }
    const n = pts.length / 3;
    this.n = n; this.step = step; this.words = spans.length;
    this.hx = new Float32Array(n); this.hy = new Float32Array(n);
    this.x = new Float32Array(n); this.y = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.fl = new Uint8Array(n); this.st = new Uint8Array(n);
    this.wd = new Float32Array(n); this.rnd = new Float32Array(n);
    this.rad = new Float32Array(n); this.ph = new Float32Array(n); this.om = new Float32Array(n); this.kk = new Float32Array(n);
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      const hx = pts[i * 3], hy = pts[i * 3 + 1], w = pts[i * 3 + 2];
      this.hx[i] = hx; this.hy[i] = hy; this.x[i] = hx; this.y[i] = hy;
      this.fl[i] = w % 4; this.wd[i] = w; this.rnd[i] = Math.random();
      this.rad[i] = 16 + Math.sqrt(Math.random()) * Math.min(170, W * 0.16);
      this.ph[i] = Math.random() * 6.283;
      this.om[i] = (0.7 + Math.random() * 1.3) * ((w % 2) ? 1 : -1);
      this.kk[i] = 5 + Math.random() * 11;
      cx += hx; cy += hy;
    }
    this.cx = cx / Math.max(1, n); this.cy = cy / Math.max(1, n);
  }

  setLive(v) { this._live = v; this._hero.classList.toggle('live', v); }

  rebuild() {
    if (this._hero.offsetWidth === this.W && this._hero.offsetHeight === this.H) { return; }
    const was = this.mode;
    this.build();
    if (was !== 'rest') { this.mode = 'rest'; this.finish(true); }
  }

  fly() {
    if (!this._booted || !this.n) { return; }
    if (this.mode === 'fly') { return; }
    clearTimeout(this._ft);
    if (this.mode === 'rest') { this.clock = 0; }
    this.mode = 'fly';
    this.tm = 0;
    this._stage.style.opacity = '1';
    this.draw();
    this.setLive(true);
    this.kick();
  }

  land() {
    if (!this._booted || this.mode !== 'fly') { return; }
    this.mode = 'gather';
    this.tm = 0;
    this.kick();
  }

  finish(now) {
    const self = this;
    this.mode = 'rest';
    for (let i = 0; i < this.n; i++) { this.x[i] = this.hx[i]; this.y[i] = this.hy[i]; this.st[i] = 0; this.vx[i] = 0; this.vy[i] = 0; }
    this.setLive(false);
    this._stage.style.opacity = '0';
    for (let c = 0; c < this.chips.length; c++) { this.chips[c].style.opacity = '0'; }
    clearTimeout(this._ft);
    this._ft = setTimeout(function () { if (self.mode === 'rest') { self.ctx.clearRect(0, 0, self._stage.width, self._stage.height); } }, now ? 0 : 520);
  }

  kick() {
    if (!this._raf && this._booted && this.mode !== 'rest' && this.visible) {
      this._last = performance.now();
      this._raf = requestAnimationFrame(this._tick);
    }
  }

  tick(now) {
    this._raf = 0;
    const dt = Math.min((now - this._last) / 1000, 1 / 30);
    this._last = now;
    this.advance(dt);
    this.draw();
    if (this.mode !== 'rest' && this.visible) { this._raf = requestAnimationFrame(this._tick); }
  }

  attract(f, t) {
    const W = this.W, H = this.H, p = this.ptr;
    const sp = 0.8 + f * 0.13;
    let ax = W * (0.5 + 0.34 * Math.cos(t * 0.42 * sp + f * 1.7));
    let ay = H * (0.34 + 0.17 * Math.sin(t * 0.61 * sp + f * 2.3));
    if (p.on) { ax += (p.x - ax) * 0.4; ay += (p.y - ay) * 0.4; }
    return [ax, ay];
  }

  advance(dt) {
    this.clock += dt; this.tm += dt;
    const t = this.clock, tm = this.tm, n = this.n, gather = this.mode === 'gather';
    const A = [this.attract(0, t), this.attract(1, t), this.attract(2, t), this.attract(3, t)];
    this.A = A;
    let home = 0;
    for (let i = 0; i < n; i++) {
      let st = this.st[i];
      const f = this.fl[i];
      if (st === 0) {
        if (!gather && tm > this.wd[i] * 0.05 + this.rnd[i] * 0.6) {
          const dx = this.hx[i] - this.cx, dy = this.hy[i] - this.cy;
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          const s = 120 + this.rnd[i] * 260;
          this.vx[i] = dx / d * s + (Math.random() - 0.5) * 160;
          this.vy[i] = dy / d * s - 90 - Math.random() * 140;
          this.st[i] = st = 1;
        } else { home++; continue; }
      }
      let tx, ty, k, damp;
      const homing = gather && tm > this.wd[i] * 0.1 + this.rnd[i] * 0.8;
      if (homing) {
        tx = this.hx[i]; ty = this.hy[i]; k = 42; damp = 9.5;
      } else {
        const a = A[f], ang = this.ph[i] + t * this.om[i];
        tx = a[0] + this.rad[i] * Math.cos(ang);
        ty = a[1] + this.rad[i] * 0.55 * Math.sin(ang * 1.2 + f);
        k = this.kk[i]; damp = 2.4;
      }
      const ex = tx - this.x[i], ey = ty - this.y[i];
      this.vx[i] += (ex * k - this.vx[i] * damp) * dt;
      this.vy[i] += (ey * k - this.vy[i] * damp) * dt;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt;
      if (homing && ex * ex + ey * ey < 0.3 && this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i] < 30) {
        this.x[i] = tx; this.y[i] = ty; this.vx[i] = 0; this.vy[i] = 0; this.st[i] = 0; home++;
      }
    }
    const cmax = this.words * 0.1 + 0.8;
    if (gather && (home === n || tm > cmax + 4.5)) { this.finish(false); return; }
    const show = gather ? Math.max(0, 1 - tm / 1.2) : Math.min(1, tm / 0.8);
    for (let c = 0; c < this.chips.length; c++) {
      const el = this.chips[c], a = A[c % 4];
      const px = Math.max(8, Math.min(this.W - 140, a[0] - 50)), py = Math.max(8, a[1] - this.H * 0.16);
      el.style.transform = 'translate(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px)';
      el.style.opacity = show.toFixed(2);
    }
  }

  draw() {
    if (!this._booted || !this.n || this.mode === 'rest') { return; }
    const ctx = this.ctx, n = this.n, d = this.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    const s0 = this.step, h0 = s0 / 2;
    ctx.fillStyle = this.cHead;
    for (let i = 0; i < n; i++) {
      if (this.st[i] === 0) { ctx.fillRect(this.x[i] - h0, this.y[i] - h0, s0, s0); }
    }
    const s1 = Math.max(1.6, s0 * 0.85), h1 = s1 / 2;
    ctx.globalAlpha = 0.92;
    for (let f = 0; f < 4; f++) {
      ctx.fillStyle = this.cFlock[f];
      for (let i = 0; i < n; i++) {
        if (this.st[i] === 1 && this.fl[i] === f) { ctx.fillRect(this.x[i] - h1, this.y[i] - h1, s1, s1); }
      }
    }
    ctx.globalAlpha = 1;
  }
}

  var swarm = new Swarm();

  function setTheme(t, keep) {
    var isDusk = t === 'dusk';
    root.classList.toggle('dusk', isDusk);
    if (dawn && dusk) { dawn.setAttribute('aria-pressed', String(!isDusk)); dusk.setAttribute('aria-pressed', String(isDusk)); }
    if (keep) { try { localStorage.setItem(KEY, isDusk ? 'dusk' : 'dawn'); } catch (e) { /* private mode: the choice lasts for this visit */ } }
    if (swarm._booted) { swarm.readColors(); swarm.draw(); }
  }
  setTheme(root.classList.contains('dusk') ? 'dusk' : 'dawn', false);
  if (dawn) { dawn.addEventListener('click', function () { setTheme('dawn', true); }); }
  if (dusk) { dusk.addEventListener('click', function () { setTheme('dusk', true); }); }

  var scatter = document.getElementById('agora-scatter');
  var gather = document.getElementById('agora-gather');
  if (scatter) { scatter.addEventListener('click', function () { clearTimeout(swarm._auto); swarm.fly(); }); }
  if (gather) { gather.addEventListener('click', function () { clearTimeout(swarm._auto); swarm.land(); }); }

  swarm.boot();
})();
