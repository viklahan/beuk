/* /byok: the swarm of letters, the worked example and the provider picker. The page is server-rendered and reads whole
   without this script. Nothing here talks to a server: the key and the on/off switch are on /account#ai-key. */
(function () {
  "use strict";
  var all = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var one = function (sel, root) { return (root || document).querySelector(sel); };
  var press = function (buttons, chosen) {
    buttons.forEach(function (b) { b.setAttribute("aria-pressed", String(b === chosen)); });
  };
  all("[data-needs-script]").forEach(function (n) { n.hidden = false; });
  var calm = matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- the swarm: small letters that gather into a key or a name ---------- */
  function swarm(hero) {
    var canvas = one("[data-swarm-canvas]", hero), ctx = canvas.getContext("2d");
    var tell = one("[data-swarm-tell]", hero), play = one("[data-swarm-play]", hero), chips = all("[data-word]", hero);
    if (!ctx) { play.hidden = true; return; }
    var word = "key", moving = !calm.matches, seen = true, raf = 0, mouse = null, W = 0, H = 0, ratio = 1, zoom = 1;

    var sprites = [];
    ["#f2e9d8", "#e0b45c", "#8fcadb", "#f6d58c"].forEach(function (colour) {
      "abcdefghijklmnopqrstuvwxyz&;,".split("").forEach(function (letter) {
        var s = document.createElement("canvas"), x = s.getContext("2d");
        s.width = s.height = 32;
        x.fillStyle = colour; x.font = "600 24px Georgia, serif"; x.textAlign = "center"; x.textBaseline = "middle";
        x.fillText(letter, 16, 15);
        sprites.push(s);
      });
    });
    var bits = [];
    for (var i = 0; i < 2300; i++) {
      bits.push({ x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, s: sprites[(Math.random() * sprites.length) | 0], z: 8 + Math.random() * 7, f: Math.random() * 6.3, stray: i % 14 === 0 });
    }

    /* The shape, drawn once on a hidden 1200 x 460 canvas; every letter then picks a point inside it. */
    function shape() {
      var o = document.createElement("canvas"), x = o.getContext("2d", { willReadFrequently: true });
      o.width = 1200; o.height = 460; x.fillStyle = x.strokeStyle = "#fff";
      if (word === "key") {
        x.lineWidth = 38;
        [[250, 150], [180, 262], [320, 262]].forEach(function (c) { x.beginPath(); x.arc(c[0], c[1], 66, 0, 7); x.stroke(); });
        [[330, 206, 700, 44], [396, 184, 26, 88], [444, 192, 18, 72], [860, 240, 44, 104], [924, 240, 34, 74], [980, 240, 46, 120]]
          .forEach(function (r) { x.fillRect(r[0], r[1], r[2], r[3]); });
      } else {
        var size = 330;
        x.textAlign = "center"; x.textBaseline = "middle";
        do { size -= 10; x.font = "700 " + size + "px Literata, Georgia, serif"; } while (x.measureText(word).width > 1120);
        x.fillText(word, 600, 235);
      }
      var d = x.getImageData(0, 0, 1200, 460).data, hit = [];
      for (var j = 0; j < 460; j += 3) for (var k = 0; k < 1200; k += 3) if (d[(j * 1200 + k) * 4 + 3] > 120) hit.push(k, j);
      return hit;
    }
    function aim(settle) {
      if (!W) return;
      var hit = shape(), n = hit.length / 2, phone = W < 620;
      /* The gap between the heading and the buttons, whatever the window's height. */
      var top = one(".night-top", hero).getBoundingClientRect().bottom, dock = one(".night-dock", hero).getBoundingClientRect().top;
      var box = hero.getBoundingClientRect(), cy = (top + dock) / 2 - box.top, room = Math.max(120, dock - top - 24);
      var k = Math.min(W * (phone ? .98 : .84) / 1200, room / 300, .92);
      zoom = Math.max(.62, Math.min(1, k * 1.15));
      bits.forEach(function (q) {
        var h = ((Math.random() * n) | 0) * 2;
        q.tx = W / 2 + (hit[h] - 600 + Math.random() * 3) * k;
        q.ty = cy + (hit[h + 1] - 235 + Math.random() * 3) * k;
        if (q.stray) { q.tx = Math.random() * W; q.ty = H * (.3 + Math.random() * .4); }
        if (!moving) { q.x = q.tx; q.y = q.ty; q.vx = q.vy = 0; }
        else if (!settle) { q.vx += (Math.random() - .5) * 13; q.vy += (Math.random() - .5) * 13; }
      });
    }
    function size() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w) return;
      if (!W) bits.forEach(function (q) { q.x = Math.random() * w; q.y = Math.random() * h; });
      W = w; H = h; ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * ratio; canvas.height = h * ratio;
    }
    /* One step of the motion is one frame at 60 a second. A slow machine draws fewer frames, so it takes more steps per
       frame (`steps`): the letters gather in the same time instead of hanging over the heading. */
    function step(t) {
      bits.forEach(function (q) {
        var wob = q.stray ? 26 : 1.6;
        q.vx += (q.tx + Math.sin(t * .0009 + q.f) * wob - q.x) * .012;
        q.vy += (q.ty + Math.cos(t * .0011 + q.f) * wob - q.y) * .012;
        if (mouse) {
          var dx = q.x - mouse.x, dy = q.y - mouse.y, d = Math.hypot(dx, dy);
          if (d < 110 && d > .5) { var f = (1 - d / 110) * 2.6 / d; q.vx += dx * f - dy * f * .6; q.vy += dy * f + dx * f * .6; }
        }
        q.vx *= .9; q.vy *= .9; q.x += q.vx; q.y += q.vy;
      });
    }
    function paint(t, steps) {
      for (var i = 0; moving && i < steps; i++) step(t);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, W, H);
      bits.forEach(function (q) {
        var z = q.z * zoom * 1.5;
        ctx.globalAlpha = q.stray ? .45 : .95;
        ctx.drawImage(q.s, q.x - z / 2, q.y - z / 2, z, z);
      });
    }
    function run() {
      cancelAnimationFrame(raf);
      if (!W) return;
      if (!moving) return paint(0, 0);
      if (!seen) return;
      var last = 0;
      var loop = function (t) {
        paint(t, last ? Math.max(1, Math.min(60, Math.round((t - last) / 16.7))) : 1);
        last = t;
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    function show(chip) {
      word = chip.getAttribute("data-word");
      press(chips, chip);
      tell.textContent = chip.getAttribute("data-tell");
      canvas.setAttribute("aria-label", word === "key" ? "A swarm of small glowing letters in the shape of a key" : "A swarm of small glowing letters spelling " + word);
      aim(); run();
    }
    /* The tour names each model in turn until the reader picks one; Pause stops the tour and the motion. */
    var tour = !calm.matches;
    setInterval(function () {
      if (tour && moving && seen && !document.hidden) show(chips[(chips.findIndex(function (c) { return c.getAttribute("data-word") === word; }) + 1) % chips.length]);
    }, 4600);
    chips.forEach(function (c) { c.addEventListener("click", function () { tour = false; tell.setAttribute("aria-live", "polite"); show(c); }); });
    if (tour) tell.setAttribute("aria-live", "off"); /* a tour nobody asked for is not read out */
    function motion(on) { moving = on; play.textContent = on ? "Pause" : "Play"; if (!on) aim(); run(); }
    play.addEventListener("click", function () { tour = !moving; motion(!moving); });
    calm.addEventListener("change", function () { tour = !calm.matches; motion(!calm.matches); });
    play.textContent = moving ? "Pause" : "Play";

    function at(e) { var b = canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
    canvas.addEventListener("pointermove", function (e) { mouse = at(e); });
    canvas.addEventListener("pointerleave", function () { mouse = null; });
    canvas.addEventListener("pointerdown", function (e) {
      var m = at(e);
      if (moving) bits.forEach(function (q) {
        var dx = q.x - m.x, dy = q.y - m.y, d = Math.hypot(dx, dy) || 1;
        if (d < 260) { var f = (1 - d / 260) * 30 / d; q.vx += dx * f; q.vy += dy * f; }
      });
    });
    new ResizeObserver(function () { size(); aim(true); run(); }).observe(canvas);
    new IntersectionObserver(function (e) { seen = e[0].isIntersecting; run(); }).observe(canvas);
    /* The words are drawn in Literata: aim again once it is here. */
    if (document.fonts && document.fonts.load) document.fonts.load("700 100px Literata").then(function () { aim(true); run(); }, function () {});
  }

  /* ---------- the worked example ---------- */
  var OPEN = "The ferry left the harbour at first light, when the water was the colour of pewter and the gulls had not yet begun their arguing.";
  var LINE = "Mara stood at the rail with her father’s chart case held against her ribs like a shield, watching the town fold itself away behind the headland.";
  var TOOLS = {
    menu: [
      ["Write a beat", "The bell came across the water, thin as a coin. Mara did not turn toward it. She counted the pilings instead, the way her father had taught her, and came up one short."],
      ["Continue", "By the second buoy the town was a line of smoke. She opened the case, just far enough to see that the chart was still there, and shut it before anyone could ask."],
      ["Fill a gap", "No one else had come out on deck. The rail was wet, the benches were wet, and the only sound was the engine finding its pace."]
    ],
    select: [
      ["Rewrite", "Mara kept to the rail, her father’s chart case tight against her ribs, while the town folded itself behind the headland."],
      ["Expand", "Mara stood at the rail with her father’s chart case held against her ribs like a shield. The town folded itself away behind the headland, first the chapel, then the salt pans, then the long white wall of the warehouse."],
      ["Condense", "Mara stood at the rail, chart case to her ribs, and watched the town fold away."]
    ],
    read: [["Run the read", ""]]
  };
  function desk(root) {
    var sheet = one("[data-sheet]", root), using = one("[data-using]", root), tabs = all("[data-tool]", root);
    var model = root.getAttribute("data-model"), tool = "menu", pen = 0;

    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      return n;
    }
    function button(text, act, cls) { var b = el("button", cls, text); b.type = "button"; b.addEventListener("click", act); return b; }
    function row(cls, kids) { var n = el("div", cls); kids.forEach(function (k) { n.appendChild(k); }); return n; }
    /* Each step redraws the sheet; `focus` keeps the keyboard where the writer's hand was. */
    function draw(kids, focus) {
      sheet.textContent = "";
      sheet.appendChild(el("p", "", OPEN));
      kids.forEach(function (k) { sheet.appendChild(k); });
      if (focus) focus.focus({ preventScroll: true });
    }
    function line(cls) { var p = el("p"); p.appendChild(el("span", cls, LINE)); return p; }

    function start(e) {
      clearInterval(pen); using.textContent = "";
      var note = el("small"), mark = el("img");
      mark.src = "/byok/logos/openrouter.svg"; mark.alt = ""; mark.width = mark.height = 18;
      note.appendChild(mark);
      note.appendChild(document.createTextNode("Uses your OpenRouter key …1234 (" + model + ")"));
      var menu = row("menu", TOOLS[tool].map(function (a) { return button(a[0], function () { go(a); }); }).concat(note));
      draw([line(tool === "select" ? "sel" : ""), menu], e ? menu.firstChild : null);
    }
    function go(action) {
      using.textContent = "Using your key";
      var stop = button(tool === "read" ? "Abandon" : "Stop", start);
      if (tool === "read") {
        draw([line(""), row("acts", [stop])], stop);
        pen = setTimeout(report, calm.matches ? 0 : 1600);
        return;
      }
      var text = action[1], n = calm.matches ? text.length : 0, p = el("p", "draft");
      draw([line(tool === "select" ? "sel" : ""), p, row("acts", [stop])], stop);
      pen = setInterval(function () {
        n += 2; p.textContent = text.slice(0, n);
        if (n < text.length) return;
        clearInterval(pen); using.textContent = "";
        var insert = button("Insert", function () {
          var again = button("Start again", start), kept = el("p", "", text);
          draw((tool === "select" ? [kept] : [line(""), kept]).concat(row("acts", [again])), again);
        }, "go");
        draw([line(tool === "select" ? "sel" : ""), p, row("acts", [insert, button("Discard", start)])], insert);
      }, 38);
    }
    function report() {
      using.textContent = "";
      var one = el("div", "found"), two = el("div", "found", "1 finding thrown out. The model couldn’t quote your page to back it up."), again = button("Start again", start);
      one.appendChild(el("b", "", "Minor, continuity: "));
      one.appendChild(el("q", "", "the gulls had not yet begun their arguing"));
      one.appendChild(document.createTextNode(" The prologue has them loud before dawn."));
      draw([one, two, row("acts", [again])], again);
    }
    tabs.forEach(function (t) { t.addEventListener("click", function () { tool = t.getAttribute("data-tool"); press(tabs, t); start(); }); });
    start();
  }

  /* ---------- connect: one provider's steps at a time ---------- */
  function connect(root) {
    var picks = all("[data-pick]", root), steps = all("[data-steps]", root);
    function pick(b) {
      press(picks, b);
      steps.forEach(function (s) { s.hidden = s.getAttribute("data-steps") !== b.getAttribute("data-pick"); });
    }
    picks.forEach(function (b) { b.addEventListener("click", function () { pick(b); }); });
    pick(picks[0]);
  }

  desk(one("[data-desk]"));
  connect(one("[data-connect]"));
  swarm(one("[data-swarm]"));
})();
