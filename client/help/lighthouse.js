/* BEUK:lighthouse — the Help & Status night harbour plate (three.js r128,
   Beuk's vendored copy; nothing loads from another origin).

   Rendered in linear HDR through a multisampled target and a Beuk printed-plate
   post-pass (soft optical halation, unified ACES filmic tone mapping, and subtle
   rag-paper tooth matched to the page's Paper or Candlelight palette).

   The lighthouse is the server: its brass Fresnel optic turns and its beam sweeps
   while /api/status/public answers, flickers amber when a part needs a look, and
   goes dark when the server does not answer. Each reported part is a weathered
   steel navigation buoy: sea-green up, harbour amber needs a look / not set up,
   signal red down. Drag to turn, right-drag to tilt, double-click to recentre,
   hover or tap a buoy for its reading.

   Kind to the machine: drawn only while the scene is on screen and the tab
   is visible, polled every 30 s only while visible, one still frame at a
   time for people who turn motion off. Without three.js or WebGL the
   server's plain reading underneath is opened instead. */
(function () {
  'use strict';

  function start() {
    var host = document.getElementById('lighthouse');
    if (!host) return;
    var reading = document.querySelector('.lh-reading');
    var meteorBtn = document.getElementById('lh-meteor');

    function plain() {
      host.hidden = true;
      // the frame, its caption and the colour key belong to the scene
      ['.lh-plate', '.lh-legend'].forEach(function (q) { var el = document.querySelector(q); if (el) el.hidden = true; });
      if (reading) reading.open = true;
      if (meteorBtn) meteorBtn.hidden = true;
    }
    if (!window.THREE) { plain(); return; }
    var T = THREE;

    var POLL_MS = 30000;
    var STATUS_URL = host.getAttribute('data-status-url') || '/api/status/public';
    // Not set up is not down: only down is red.
    // Beuk maritime signal colours: emerald-green up, warm lantern amber needs a look, crimson down.
    var COL = { ok: 0x4be08a, attention: 0xf2a13b, off: 0xe69838, down: 0xe8483c };
    var TAG_COL = { ok: '#56e393', attention: '#f0b156', off: '#e6a54a', down: '#f06458' };
    var WORD = { ok: 'up', attention: 'needs a look', off: 'not set up', down: 'down' };
    var PARTS = [
      { id: 'studio', name: 'Studio', state: 'ok', text: '' },
      { id: 'shelf', name: 'Shelf', state: 'ok', text: '' },
      { id: 'help', name: 'Help', state: 'ok', text: '' },
      { id: 'serverChecks', name: 'Server checks', state: 'ok', text: '' },
      { id: 'email', name: 'Email', state: 'ok', text: '' },
      { id: 'backups', name: 'Backups', state: 'ok', text: '' }
    ];
    var mode = 'up'; // up | warn | down
    var headline = '', overall = '', lastAnswer = 0, nextLook = 0;

    function stateOf(p) {
      if (mode === 'down') return p.id === 'studio' ? 'attention' : 'down';
      return COL[p.state] !== undefined ? p.state : 'attention';
    }
    function tipText(p) {
      if (mode === 'down') {
        return p.id === 'studio'
          ? 'Once loaded, the studio keeps working on your device without the server.'
          : 'No answer from the server right now.';
      }
      return p.text; // the server's own words, or none
    }

    var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    var onScreen = true, queued = false, contextLost = false;
    function running() { return onScreen && !document.hidden && !contextLost; }
    function kick() {
      if (!queued && running() && typeof frame === 'function') {
        queued = true;
        requestAnimationFrame(frame);
      }
    }

    /* ---------------- WebGL renderer + software WebGL guard ---------------- */
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (e) { plain(); return; }

    var gl = renderer.getContext();
    var dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    var glRenderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    var isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(glRenderer);
    var isWebGL2 = !!(renderer.capabilities && renderer.capabilities.isWebGL2);

    var dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.outputEncoding = T.LinearEncoding;
    renderer.toneMapping = T.NoToneMapping;
    renderer.physicallyCorrectLights = false;
    host.insertBefore(renderer.domElement, host.firstChild);

    /* ---------------- Render target + Beuk printed-plate post-pass ---------------- */
    function readPaperColor() {
      var cs = getComputedStyle(document.documentElement);
      var hex = (cs.getPropertyValue('--panel') || '#f8f4e9').trim();
      var col = new T.Color('#f8f4e9');
      try { col.set(hex); } catch (x) { /* fallback */ }
      var isCandle = document.documentElement.getAttribute('data-theme') === 'candlelight';
      return { color: col, isCandle: isCandle };
    }

    var hasFloatBuf = isWebGL2 && !isSoftwareGl && !!(gl && (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')));
    function createRenderTarget(w, h) {
      var opts = {
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
        format: T.RGBAFormat,
        type: hasFloatBuf ? T.HalfFloatType : T.UnsignedByteType,
        encoding: T.LinearEncoding,
        depthBuffer: true,
        stencilBuffer: false
      };
      var rt;
      if (isWebGL2 && !isSoftwareGl && typeof T.WebGLMultisampleRenderTarget === 'function') {
        rt = new T.WebGLMultisampleRenderTarget(w, h, opts);
        rt.samples = 4;
      } else {
        rt = new T.WebGLRenderTarget(w, h, opts);
      }
      return rt;
    }

    var rt = createRenderTarget(2, 2);
    var drawSize = new T.Vector2();
    var postScene = new T.Scene();
    var postCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    var paperInit = readPaperColor();
    var postU = {
      tScene: { value: rt.texture },
      uRes: { value: new T.Vector2(1, 1) },
      uPaper: { value: paperInit.color.clone() },
      uCandle: { value: paperInit.isCandle ? 1.0 : 0.0 },
      uExposure: { value: 0.72 }
    };

    var postMat = new T.ShaderMaterial({
      uniforms: postU,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        precision highp float;
        uniform sampler2D tScene;
        uniform vec2 uRes;
        uniform vec3 uPaper;
        uniform float uCandle, uExposure;
        varying vec2 vUv;

        float hash12(vec2 p){
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float vnoise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
            mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        // Guard every tap against NaN / Inf so no black artifact can ever appear or spread
        vec3 safeTex(vec2 uv){
          vec3 s = texture2D(tScene, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
          vec3 valid = vec3(
            (s.r >= 0.0 && s.r <= 64.0) ? s.r : 0.0,
            (s.g >= 0.0 && s.g <= 64.0) ? s.g : 0.0,
            (s.b >= 0.0 && s.b <= 64.0) ? s.b : 0.0
          );
          return clamp(valid, vec3(0.0), vec3(12.0));
        }

        vec3 acesFilm(vec3 x){
          const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          vec3 v = max(x, vec3(0.0));
          return clamp((v * (a * v + b)) / (v * (c * v + d) + e), 0.0, 1.0);
        }

        // Soft highlight extraction for natural lantern & buoy optical halation
        vec3 brightOf(vec2 uv){
          vec3 s = safeTex(uv);
          float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
          float knee = smoothstep(0.70, 2.0, lum);
          return s * knee;
        }

        void main(){
          vec2 px = 1.0 / max(uRes, vec2(1.0));
          vec3 c = safeTex(vUv);

          // Subtle micro-detail clarity without jagged halos
          vec3 n1 = safeTex(vUv + vec2(px.x, 0.0));
          vec3 n2 = safeTex(vUv - vec2(px.x, 0.0));
          vec3 n3 = safeTex(vUv + vec2(0.0, px.y));
          vec3 n4 = safeTex(vUv - vec2(0.0, px.y));
          vec3 avg = 0.25 * (n1 + n2 + n3 + n4);
          vec3 detail = clamp(c - avg, vec3(-0.06), vec3(0.06));
          c = max(c + detail * 0.22, vec3(0.0));

          // Multi-radius optical halation around bright lamps and moon
          vec3 bloom = vec3(0.0);
          vec2 r1 = px * 3.5;
          vec2 r2 = px * 8.0;
          vec2 r3 = px * 15.0;
          bloom += brightOf(vUv + vec2( r1.x,  r1.y)) + brightOf(vUv + vec2(-r1.x,  r1.y));
          bloom += brightOf(vUv + vec2( r1.x, -r1.y)) + brightOf(vUv + vec2(-r1.x, -r1.y));
          bloom += (brightOf(vUv + vec2( r2.x, 0.0)) + brightOf(vUv + vec2(-r2.x, 0.0))
                  + brightOf(vUv + vec2(0.0,  r2.y)) + brightOf(vUv + vec2(0.0, -r2.y))) * 0.72;
          bloom += (brightOf(vUv + vec2( r3.x,  r3.y)) + brightOf(vUv + vec2(-r3.x,  r3.y))
                  + brightOf(vUv + vec2( r3.x, -r3.y)) + brightOf(vUv + vec2(-r3.x, -r3.y))) * 0.42;
          c += bloom * 0.045;

          // Unified ACES filmic tone mapping
          c = acesFilm(c * uExposure);

          // Gentle Beuk maritime colour grading: deep sea-slate shadows, warm lantern gold highlights
          float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
          vec3 shadowTint = vec3(0.016, 0.042, 0.058);
          c = mix(c, max(c, shadowTint * 0.45), (1.0 - smoothstep(0.0, 0.22, lum)) * 0.22);
          c += vec3(0.014, 0.009, -0.005) * smoothstep(0.35, 0.92, lum) * 0.24;

          // Soft natural plate vignette
          vec2 q = vUv - 0.5;
          float vig = 1.0 - dot(q * vec2(1.02, 1.15), q * vec2(1.02, 1.15)) * 0.56;
          c *= clamp(vig, 0.58, 1.0);

          // Subtle cotton-rag paper tooth & laid grain (Beuk bookplate signature)
          vec2 gp = gl_FragCoord.xy;
          float tooth = (vnoise(gp * 0.58) - 0.5) * 0.018 + (hash12(gp * 0.91) - 0.5) * 0.008;
          float laid = (vnoise(vec2(gp.x * 0.08, gp.y * 0.72)) - 0.5) * 0.007;
          float grain = (tooth + laid) * mix(1.0, 0.75, uCandle);
          c += uPaper * grain;

          // Deep harbour floor (subtle lift in Paper mode without looking milky)
          vec3 floorCol = mix(vec3(0.010, 0.024, 0.034), vec3(0.006, 0.016, 0.024), uCandle);
          c = max(c, floorCol);

          // Linear -> sRGB output (safe base > 0)
          c = pow(clamp(c, vec3(0.0001), vec3(1.0)), vec3(1.0 / 2.2));
          gl_FragColor = vec4(c, 1.0);
        }
      `
    });
    postScene.add(new T.Mesh(new T.PlaneGeometry(2, 2), postMat));

    function syncTheme() {
      var p = readPaperColor();
      postU.uPaper.value.copy(p.color);
      postU.uCandle.value = p.isCandle ? 1.0 : 0.0;
      kick();
    }
    if (window.MutationObserver) {
      new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    /* ---------------- Scene, camera & procedural maritime PMREM IBL ---------------- */
    var scene = new T.Scene();
    var camera = new T.PerspectiveCamera(36, 2, 0.2, 650);
    var camAngle = 0.08, camTarget = 0.08, camDist = 27.5;
    var YAW_MAX = 0.65, TILT_MIN = -2.8, TILT_MAX = 8.5;
    var camTilt = 0, tiltTarget = 0;

    function placeCamera() {
      var y = 6.0 + (camDist - 27.5) * 0.08 + camTilt;
      camera.position.set(Math.sin(camAngle) * camDist, Math.max(2.6, y), Math.cos(camAngle) * camDist);
      camera.lookAt(0, 3.8, 0);
    }

    var MOON = new T.Vector3(-0.44, 0.25, -1.0).normalize();

    // Procedural PMREM environment map built strictly with MeshBasicMaterial so Three.js r128
    // applies its built-in RGBE encoding cleanly (never raw ShaderMaterial inside fromScene!).
    var pmremEnvRT = null;
    if (typeof T.PMREMGenerator === 'function') {
      try {
        var pmrem = new T.PMREMGenerator(renderer);
        var envScene = new T.Scene();
        envScene.background = new T.Color(0x06141b);

        var envObjs = [];
        // Misty teal horizon band
        var envHor = new T.Mesh(
          new T.CylinderGeometry(14, 14, 5.5, 24, 1, true),
          new T.MeshBasicMaterial({ color: 0x102833, side: T.BackSide })
        );
        envHor.position.y = 0.8;
        envScene.add(envHor); envObjs.push(envHor);

        // Deep indigo zenith dome
        var envTop = new T.Mesh(
          new T.CircleGeometry(14, 24),
          new T.MeshBasicMaterial({ color: 0x040d14, side: T.DoubleSide })
        );
        envTop.rotation.x = Math.PI / 2;
        envTop.position.y = 8;
        envScene.add(envTop); envObjs.push(envTop);

        // Dark sea nadir floor
        var envBot = new T.Mesh(
          new T.CircleGeometry(14, 24),
          new T.MeshBasicMaterial({ color: 0x030a0f, side: T.DoubleSide })
        );
        envBot.rotation.x = -Math.PI / 2;
        envBot.position.y = -4;
        envScene.add(envBot); envObjs.push(envBot);

        // Soft moonlit reflection panel toward MOON direction
        var envMoon = new T.Mesh(
          new T.CircleGeometry(3.2, 20),
          new T.MeshBasicMaterial({ color: 0x486a7c, side: T.DoubleSide })
        );
        envMoon.position.copy(MOON).multiplyScalar(11);
        envMoon.lookAt(0, 0, 0);
        envScene.add(envMoon); envObjs.push(envMoon);

        // Subtle warm harbour lantern reflection accent
        var envLantern = new T.Mesh(
          new T.CircleGeometry(2.6, 16),
          new T.MeshBasicMaterial({ color: 0x4a3316, side: T.DoubleSide })
        );
        envLantern.position.set(2.5, 1.5, 10.5);
        envLantern.lookAt(0, 0, 0);
        envScene.add(envLantern); envObjs.push(envLantern);

        pmremEnvRT = pmrem.fromScene(envScene, 0.06);
        scene.environment = pmremEnvRT.texture;
        envObjs.forEach(function (o) { o.geometry.dispose(); o.material.dispose(); });
        pmrem.dispose();
      } catch (e) { /* safe fallback */ }
    }

    /* ---------------- Procedural texture helpers (albedo + roughness + normal) ---------------- */
    function seededNoise2D(x, y) {
      var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
      return n - Math.floor(n);
    }
    function smoothNoise2D(x, y) {
      var ix = Math.floor(x), iy = Math.floor(y);
      var fx = x - ix, fy = y - iy;
      var ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
      var a = seededNoise2D(ix, iy), b = seededNoise2D(ix + 1, iy);
      var c = seededNoise2D(ix, iy + 1), d = seededNoise2D(ix + 1, iy + 1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    }
    function fbm2D(x, y, octaves) {
      var v = 0, amp = 0.5, freq = 1;
      for (var i = 0; i < octaves; i++) {
        v += amp * smoothNoise2D(x * freq, y * freq);
        freq *= 2.02;
        amp *= 0.5;
      }
      return v;
    }

    function makeCanvasTex(canvas, isColor, repeatX, repeatY) {
      var tex = new T.CanvasTexture(canvas);
      tex.wrapS = T.RepeatWrapping;
      tex.wrapT = T.RepeatWrapping;
      tex.repeat.set(repeatX || 1, repeatY || 1);
      tex.encoding = isColor ? T.sRGBEncoding : T.LinearEncoding;
      if (renderer.capabilities && renderer.capabilities.getMaxAnisotropy) {
        tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      }
      tex.needsUpdate = true;
      return tex;
    }

    function heightToNormalCanvas(heights, w, h, strength) {
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var ctx = cv.getContext('2d');
      var img = ctx.createImageData(w, h);
      var d = img.data;
      for (var y = 0; y < h; y++) {
        var ym = (y - 1 + h) % h, yp = (y + 1) % h;
        for (var x = 0; x < w; x++) {
          var xm = (x - 1 + w) % w, xp = (x + 1) % w;
          var dx = (heights[y * w + xp] - heights[y * w + xm]) * strength;
          var dy = (heights[yp * w + x] - heights[ym * w + x]) * strength;
          var nx = -dx, ny = -dy, nz = 1.0;
          var inv = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
          var idx = (y * w + x) * 4;
          d[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
          d[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
          d[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
          d[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      return cv;
    }

    /* ---------------- Shared GLSL (ocean swell + Beuk maritime sky) ---------------- */
    // Analytical wave function shared between JS (for buoy heave/pitch) and GLSL (for ocean surface)
    var WAVES = [
      { dx: 0.88, dz: 0.47, amp: 0.14, freq: 0.24, speed: 1.05 },
      { dx: -0.62, dz: 0.78, amp: 0.09, freq: 0.37, speed: 1.32 },
      { dx: 0.35, dz: -0.94, amp: 0.06, freq: 0.58, speed: 1.65 },
      { dx: -0.94, dz: -0.34, amp: 0.04, freq: 0.85, speed: 2.05 }
    ];
    function swellAt(x, z, t) {
      var h = 0, dhdx = 0, dhdz = 0;
      for (var i = 0; i < WAVES.length; i++) {
        var w = WAVES[i];
        var ph = (x * w.dx + z * w.dz) * w.freq + t * w.speed;
        var s = Math.sin(ph), c = Math.cos(ph);
        h += s * w.amp;
        dhdx += c * w.amp * w.freq * w.dx;
        dhdz += c * w.amp * w.freq * w.dz;
      }
      return { y: h, dx: dhdx, dz: dhdz };
    }

    var NOISE_GLSL = `
      float hash12(vec2 p){
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float hash13(vec3 p3){
        p3 = fract(p3 * 0.1031);
        p3 += dot(p3, p3.zyx + 31.32);
        return fract((p3.x + p3.y) * p3.z);
      }
      vec3 hash33(vec3 p3){
        p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yxz + 33.33);
        return fract((p3.xxy + p3.yxx) * p3.zyx);
      }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
          mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p){
        float s = 0.0, a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          s += a * vnoise(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return s;
      }
      // Beuk maritime twilight sky (deep voyage teal-indigo zenith -> misty sea-teal & faint warm horizon)
      vec3 skyBase(vec3 d, vec3 moon, float dark){
        float y = clamp(d.y, -0.25, 1.0);
        vec3 zen = mix(vec3(0.008, 0.026, 0.044), vec3(0.004, 0.012, 0.022), dark);
        vec3 mid = mix(vec3(0.024, 0.068, 0.094), vec3(0.012, 0.032, 0.048), dark);
        vec3 hor = mix(vec3(0.068, 0.138, 0.168), vec3(0.028, 0.058, 0.075), dark);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.24, max(y, 0.0)));
        c = mix(c, zen, pow(max(y, 0.0001), 0.52));
        // Faint lingering maritime amber band right on the horizon (echoing Beuk's brass/gold)
        float warmBand = exp(-abs(y - 0.015) * 18.0) * (1.0 - dark * 0.72);
        c += vec3(0.036, 0.026, 0.012) * warmBand;
        // Moon atmospheric scatter (safe pow base > 0)
        float m = max(dot(d, moon), 0.0001);
        c += vec3(0.20, 0.29, 0.34) * pow(m, 22.0) * 0.55;
        c += vec3(0.08, 0.13, 0.16) * pow(m, 4.5) * 0.34;
        return c;
      }
    `;

    /* ---------------- Sky dome: gradient, Milky Way, stars, moon, layered clouds, meteor ---------------- */
    var skyU = {
      uTime: { value: 0 },
      uMoon: { value: MOON },
      uDark: { value: 0 },
      uMH: { value: new T.Vector3(0, 1, 0) },
      uMT: { value: new T.Vector3(0, 1, 0) },
      uMA: { value: 0 }
    };
    var sky = new T.Mesh(
      new T.SphereGeometry(460, 64, 32),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        uniforms: skyU,
        vertexShader: 'varying vec3 vP; void main(){ vP = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
        fragmentShader: NOISE_GLSL + `
          uniform float uTime, uDark, uMA;
          uniform vec3 uMoon, uMH, uMT;
          varying vec3 vP;
          void main(){
            vec3 d = normalize(vP);
            vec3 c = skyBase(d, uMoon, uDark);
            float above = smoothstep(-0.01, 0.07, d.y);

            // Soft Milky Way veil
            vec3 bandN = normalize(vec3(0.52, 0.36, 0.77));
            float band = exp(-pow(dot(d, bandN) / 0.17, 2.0));
            vec2 bp = d.xz / (max(d.y, 0.04) + 0.35) * 2.8;
            float dust = fbm(bp * 2.1);
            float lanes = smoothstep(0.46, 0.76, fbm(bp * 3.8 + 3.1));
            c += vec3(0.052, 0.068, 0.084) * band * dust * (1.0 - 0.68 * lanes) * above;

            // Crisp stars with subtle scintillation
            vec3 sp = d * 185.0;
            vec3 cell = floor(sp);
            for (int i = 0; i < 2; i++) {
              vec3 cc = cell + float(i) * vec3(0.5);
              vec3 r = hash33(cc);
              if (r.z > 0.968) {
                vec3 sc = normalize(cc + 0.15 + r * 0.7);
                float dist = length(d - sc);
                float rad = mix(0.00055, 0.00175, pow(max(r.x, 0.0001), 3.2));
                float bri = smoothstep(rad, 0.0, dist);
                float tw = 0.78 + 0.22 * sin(uTime * (1.3 + r.y * 3.2) + r.x * 40.0);
                vec3 scol = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.89, 0.72), r.y);
                c += scol * bri * bri * tw * 1.45 * above;
              }
            }

            // Moon disc with maria shading + soft atmospheric corona
            float md = acos(clamp(dot(d, uMoon), -1.0, 1.0));
            float moonR = 0.0245;
            if (md < moonR * 1.4) {
              vec3 up = vec3(0.0, 1.0, 0.0);
              vec3 mx = normalize(cross(up, uMoon));
              vec3 my = cross(uMoon, mx);
              vec2 mp = vec2(dot(d - uMoon, mx), dot(d - uMoon, my)) / moonR;
              float r2 = dot(mp, mp);
              if (r2 < 1.0) {
                float edge = smoothstep(1.0, 0.86, r2);
                float maria = fbm(mp * 3.1 + vec2(2.3, 1.1));
                float limb = sqrt(max(0.0, 1.0 - r2));
                vec3 mcol = mix(vec3(0.70, 0.76, 0.80), vec3(1.18, 1.15, 1.06), smoothstep(0.32, 0.72, maria));
                mcol *= 0.65 + 0.35 * limb;
                c = mix(c, mcol * 1.45, edge);
              }
            }
            c += vec3(0.38, 0.47, 0.53) * exp(-md * 20.0) * 0.42;

            // Layered maritime night clouds with silver-moonlit rims
            if (d.y > 0.012) {
              vec2 cp = d.xz / (d.y + 0.14) * 0.78;
              vec2 drift = vec2(uTime * 0.0055, uTime * 0.0018);
              float n1 = fbm(cp + drift);
              float n2 = fbm(cp * 2.15 - drift * 0.7 + 4.3);
              float cloud = smoothstep(0.48, 0.82, n1 * 0.72 + n2 * 0.28);
              float horizonFade = smoothstep(0.015, 0.17, d.y) * smoothstep(0.88, 0.26, d.y);
              float lit = max(dot(d, uMoon), 0.0001);
              float silverEdge = smoothstep(0.44, 0.64, n1) * (1.0 - smoothstep(0.64, 0.84, n1));
              vec3 cDark = mix(vec3(0.018, 0.044, 0.062), vec3(0.009, 0.022, 0.032), uDark);
              vec3 cRim = vec3(0.16, 0.24, 0.29) * (0.28 + 1.15 * pow(lit, 3.2));
              vec3 cCol = cDark + cRim * (0.35 + silverEdge * 1.25);
              c = mix(c, cCol, cloud * horizonFade * 0.72);
            }

            // Shooting star
            if (uMA > 0.001) {
              vec3 ab = uMH - uMT;
              float l2 = max(dot(ab, ab), 1e-6);
              float s = clamp(dot(d - uMT, ab) / l2, 0.0001, 1.0);
              float dist = length(d - (uMT + ab * s));
              float core = exp(-dist * 1150.0) * pow(s, 1.6);
              float glow = exp(-dist * 240.0) * pow(s, 2.2) * 0.35;
              c += vec3(1.15, 1.08, 0.90) * (core * 2.4 + glow) * uMA;
            }

            gl_FragColor = vec4(c, 1.0);
          }
        `
      })
    );
    scene.add(sky);

    /* ---------------- Distant coastal headlands (soft misty flanks framing the open bay) ---------------- */
    var coastGeo = new T.CylinderGeometry(235, 240, 14, 96, 1, true);
    var cPos = coastGeo.attributes.position;
    for (var ci = 0; ci < cPos.count; ci++) {
      var cx = cPos.getX(ci), cy = cPos.getY(ci), cz = cPos.getZ(ci);
      var ang = Math.atan2(cz, cx);
      if (cy > 0) {
        // Leave the central open sea (-Z, ang = -PI/2) clear; raise soft headlands along the flanks
        var dCenter = Math.atan2(Math.sin(ang + Math.PI * 0.5), Math.cos(ang + Math.PI * 0.5));
        var flankMask = 1.0 - Math.exp(-Math.pow(dCenter / 0.62, 2.0));
        var ridge =
          Math.sin(ang * 3.0 + 0.6) * 2.8 +
          Math.sin(ang * 7.0 - 1.2) * 1.5 +
          fbm2D(Math.cos(ang) * 3.5 + 5.0, Math.sin(ang) * 3.5 + 5.0, 3) * 4.8;
        var hgt = -1.2 + Math.max(0.0, ridge + 2.4) * flankMask;
        cPos.setY(ci, hgt);
      } else {
        cPos.setY(ci, -3.0);
      }
    }
    coastGeo.computeVertexNormals();
    var coastU = { uDark: { value: 0 }, uMoon: { value: MOON } };
    var coast = new T.Mesh(
      coastGeo,
      new T.ShaderMaterial({
        side: T.BackSide,
        transparent: true,
        depthWrite: false,
        uniforms: coastU,
        vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: NOISE_GLSL + `
          uniform float uDark;
          uniform vec3 uMoon;
          varying vec3 vW;
          void main(){
            vec3 d = normalize(vW);
            vec3 haze = skyBase(vec3(d.x, 0.02, d.z), uMoon, uDark);
            vec3 land = mix(vec3(0.018, 0.044, 0.056), vec3(0.009, 0.022, 0.030), uDark);
            // Tiny distant harbour cottage lights tucked above the waterline
            float ang = atan(vW.z, vW.x);
            float cell = floor(ang * 65.0);
            float rnd = hash12(vec2(cell, 3.7));
            float lightBand = smoothstep(0.25, 0.9, vW.y) * smoothstep(2.2, 1.0, vW.y);
            float town = step(0.88, rnd) * lightBand * smoothstep(0.42, 0.0, abs(fract(ang * 65.0) - 0.5));
            vec3 col = mix(land, haze, 0.70) + vec3(0.95, 0.70, 0.36) * town * (0.42 - uDark * 0.22);
            float a = smoothstep(-0.4, 0.8, vW.y) * 0.85;
            gl_FragColor = vec4(col, a);
          }
        `
      })
    );
    scene.add(coast);

    /* ---------------- Ocean: analytical Gerstner swell + distance-filtered normals + Schlick Fresnel ---------------- */
    var seaLP = [], seaLC = [], buoyPosU = [];
    for (var li = 0; li < 7; li++) {
      seaLP.push(new T.Vector3(0, 10, 0));
      seaLC.push(new T.Vector3(0, 0, 0));
    }
    for (var bi = 0; bi < 6; bi++) {
      buoyPosU.push(new T.Vector2(999, 999));
    }
    var seaU = {
      uTime: { value: 0 },
      uMoon: { value: MOON },
      uDark: { value: 0 },
      uBeamDir: { value: new T.Vector2(1, 0) },
      uBeam: { value: 1 },
      uBeamCol: { value: new T.Color(0xffd890) },
      uLP: { value: seaLP },
      uLC: { value: seaLC },
      uBuoyXZ: { value: buoyPosU }
    };

    var seaGeo = new T.PlaneGeometry(520, 520, isSoftwareGl ? 72 : 136, isSoftwareGl ? 72 : 136);
    seaGeo.rotateX(-Math.PI / 2);
    var sea = new T.Mesh(
      seaGeo,
      new T.ShaderMaterial({
        uniforms: seaU,
        vertexShader: `
          uniform float uTime;
          varying vec3 vW;
          varying float vCrest;
          void main(){
            vec3 p = position;
            float dist = length(p.xz);
            float env = smoothstep(230.0, 18.0, dist);
            float w1 = sin(dot(p.xz, vec2(0.88, 0.47)) * 0.24 + uTime * 1.05) * 0.14;
            float w2 = sin(dot(p.xz, vec2(-0.62, 0.78)) * 0.37 + uTime * 1.32) * 0.09;
            float w3 = sin(dot(p.xz, vec2(0.35, -0.94)) * 0.58 + uTime * 1.65) * 0.06;
            float w4 = sin(dot(p.xz, vec2(-0.94, -0.34)) * 0.85 + uTime * 2.05) * 0.04;
            float h = (w1 + w2 + w3 + w4) * env;
            p.y += h;
            vCrest = h;
            vec4 wp = modelMatrix * vec4(p, 1.0);
            vW = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: NOISE_GLSL + `
          uniform float uTime, uDark, uBeam;
          uniform vec3 uMoon, uBeamCol;
          uniform vec2 uBeamDir;
          uniform vec3 uLP[7];
          uniform vec3 uLC[7];
          uniform vec2 uBuoyXZ[6];
          varying vec3 vW;
          varying float vCrest;

          // Analytical swell derivatives + distance-filtered capillary ripples (prevents far shimmer/aliasing)
          vec3 waterNormal(vec2 p, float dist){
            float dx = 0.0, dz = 0.0;
            float ph1 = dot(p, vec2(0.88, 0.47)) * 0.24 + uTime * 1.05;
            dx += cos(ph1) * 0.14 * 0.24 * 0.88; dz += cos(ph1) * 0.14 * 0.24 * 0.47;
            float ph2 = dot(p, vec2(-0.62, 0.78)) * 0.37 + uTime * 1.32;
            dx += cos(ph2) * 0.09 * 0.37 * -0.62; dz += cos(ph2) * 0.09 * 0.37 * 0.78;
            float ph3 = dot(p, vec2(0.35, -0.94)) * 0.58 + uTime * 1.65;
            dx += cos(ph3) * 0.06 * 0.58 * 0.35; dz += cos(ph3) * 0.06 * 0.58 * -0.94;
            float ph4 = dot(p, vec2(-0.94, -0.34)) * 0.85 + uTime * 2.05;
            dx += cos(ph4) * 0.04 * 0.85 * -0.94; dz += cos(ph4) * 0.04 * 0.85 * -0.34;

            // Fine capillary texture smoothly damped by distance so horizon stays silky
            float fineFade = smoothstep(130.0, 12.0, dist);
            float e = 0.28;
            vec2 q1 = p * 0.55 + vec2(uTime * 0.26, uTime * 0.15);
            vec2 q2 = p * 1.15 - vec2(uTime * 0.19, uTime * 0.31);
            float h0 = vnoise(q1) * 0.55 + vnoise(q2) * 0.30;
            float hx = vnoise(q1 + vec2(e, 0.0)) * 0.55 + vnoise(q2 + vec2(e, 0.0)) * 0.30;
            float hz = vnoise(q1 + vec2(0.0, e)) * 0.55 + vnoise(q2 + vec2(0.0, e)) * 0.30;
            dx += ((hx - h0) / e) * 0.16 * fineFade;
            dz += ((hz - h0) / e) * 0.16 * fineFade;

            float swellFade = smoothstep(235.0, 22.0, dist);
            return normalize(vec3(-dx * swellFade, 1.0, -dz * swellFade));
          }

          void main(){
            vec3 toCam = cameraPosition - vW;
            float dist = length(toCam);
            vec3 V = toCam / max(dist, 0.0001);
            vec3 N = waterNormal(vW.xz, dist);

            // Schlick Fresnel (F0 = 0.02 for seawater, safe multiplication)
            float NoV = clamp(dot(N, V), 0.0, 1.0);
            float om = 1.0 - NoV;
            float om2 = om * om;
            float F = 0.02 + 0.98 * (om2 * om2 * om);

            vec3 R = reflect(-V, N);
            R.y = max(R.y, 0.012);
            vec3 refl = skyBase(R, uMoon, uDark);

            // Deep Beuk harbour water body colour with subtle subsurface teal scatter on swell crests
            vec3 deepWater = mix(vec3(0.008, 0.032, 0.044), vec3(0.004, 0.015, 0.022), uDark);
            vec3 scatter = vec3(0.018, 0.072, 0.088) * smoothstep(-0.08, 0.22, vCrest) * (1.0 - uDark * 0.65);
            vec3 c = mix(deepWater + scatter, refl * 1.18, clamp(F * 1.05 + 0.04, 0.0, 0.96));

            // Moon glitter path across ocean facets
            vec3 H = normalize(uMoon + V);
            float NoH = max(dot(N, H), 0.0001);
            float moonGlint = pow(NoH, 260.0) * 2.0 + pow(NoH, 44.0) * 0.24;
            c += vec3(0.66, 0.80, 0.88) * moonGlint * (0.65 + 0.35 * (1.0 - uDark));

            // Dynamic reflections from lighthouse lantern (0) and 6 harbour buoys (1..6)
            for (int i = 0; i < 7; i++) {
              vec3 Lvec = uLP[i] - vW;
              float d = length(Lvec);
              vec3 L = Lvec / max(d, 0.001);
              vec3 LH = normalize(L + V);
              float lh = max(dot(N, LH), 0.0001);
              float spec = pow(lh, i == 0 ? 72.0 : 120.0);
              float sheen = pow(lh, i == 0 ? 14.0 : 24.0) * 0.22;
              float att = 1.0 / (1.0 + d * d * (i == 0 ? 0.0055 : 0.085));
              c += uLC[i] * (spec * 1.85 + sheen) * att;
            }

            // Sweeping lighthouse beam grazing the water surface
            float r2 = length(vW.xz);
            if (r2 > 2.2 && uBeam > 0.001) {
              vec2 dir2 = vW.xz / r2;
              float al = abs(dot(dir2, uBeamDir));
              float beamCone = smoothstep(0.92, 0.996, al);
              float waveCatch = 0.55 + 0.45 * smoothstep(0.88, 0.99, N.y);
              float falloff = exp(-r2 * 0.022) * smoothstep(2.4, 7.5, r2);
              c += uBeamCol * beamCone * falloff * waveCatch * uBeam * 0.34;
            }

            // Soft organic tidal surf & foam collar around the rocky skerry
            float rkAngle = atan(vW.z, vW.x);
            float rkRad = 5.15 + 0.55 * sin(rkAngle * 3.0 + 0.5) + 0.35 * cos(rkAngle * 5.0 - 0.8);
            float shoreDist = r2 - rkRad;
            if (shoreDist > -0.8 && shoreDist < 4.5) {
              float surge = sin(shoreDist * 2.6 - uTime * 2.1 + vnoise(vW.xz * 0.8) * 2.4);
              float lace = smoothstep(0.32, 0.72, fbm(vW.xz * 1.45 - vec2(uTime * 0.14)));
              float band = exp(-max(shoreDist, 0.0) * 0.95) * smoothstep(-0.6, 0.25, shoreDist);
              float foam = band * (0.48 + 0.52 * max(surge, 0.0)) * (0.45 + 0.55 * lace);
              vec3 foamCol = mix(vec3(0.18, 0.28, 0.32), vec3(0.08, 0.14, 0.17), uDark);
              c = mix(c, foamCol + uLC[0] * 0.05, clamp(foam * 0.72, 0.0, 0.75));
            }

            // Subtle ripple & foam rings around each buoy's hull
            for (int b = 0; b < 6; b++) {
              float bd = length(vW.xz - uBuoyXZ[b]);
              if (bd < 2.4) {
                float ring = sin(bd * 7.5 - uTime * 3.2) * 0.5 + 0.5;
                float collar = exp(-abs(bd - 0.78) * 3.6) * 0.32 + exp(-bd * 1.4) * ring * 0.12;
                vec3 bFoam = vec3(0.16, 0.24, 0.28) + uLC[b + 1] * 0.16;
                c += bFoam * collar * smoothstep(2.4, 0.65, bd);
              }
            }

            // Seamless horizon fog matching exact skyBase so water melts naturally into the distance
            vec3 haze = skyBase(vec3(-V.x, 0.015, -V.z), uMoon, uDark);
            float fogAmt = 1.0 - exp(-pow(max(dist * 0.0086, 0.0001), 1.55));
            c = mix(c, haze, clamp(fogAmt, 0.0, 1.0));

            gl_FragColor = vec4(c, 1.0);
          }
        `
      })
    );
    scene.add(sea);

    /* ---------------- Lighting (balanced moonlight key + maritime fill + dynamic lantern) ---------------- */
    var hemi = new T.HemisphereLight(0x3a6072, 0x08131a, 0.34);
    scene.add(hemi);

    var moonLight = new T.DirectionalLight(0x98c0d4, 0.72);
    moonLight.position.copy(MOON).multiplyScalar(65);
    scene.add(moonLight);

    // Subtle cool rim from behind-right to separate dark silhouettes cleanly from the night sky
    var rimLight = new T.DirectionalLight(0x3c687c, 0.24);
    rimLight.position.set(28, 16, -24);
    scene.add(rimLight);

    /* ---------------- Weathered Granite Skerry Rock Island (multi-rock + normal & roughness maps) ---------------- */
    function makeGraniteTextures() {
      var w = 256, h = 256;
      var colCv = document.createElement('canvas'); colCv.width = w; colCv.height = h;
      var colCtx = colCv.getContext('2d'); var colImg = colCtx.createImageData(w, h);
      var roughCv = document.createElement('canvas'); roughCv.width = w; roughCv.height = h;
      var roughCtx = roughCv.getContext('2d'); var roughImg = roughCtx.createImageData(w, h);
      var heights = new Float32Array(w * h);

      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var nx = x / w * 6.0, ny = y / h * 6.0;
          var n1 = fbm2D(nx, ny, 4);
          var cracks = Math.abs(fbm2D(nx * 2.1 + 7.1, ny * 2.1 + 3.4, 3) - 0.5) * 2.0;
          var grit = seededNoise2D(x * 1.7, y * 1.7);
          var elev = n1 * 0.65 + cracks * 0.25 + grit * 0.1;
          heights[y * w + x] = elev;

          var vNorm = y / h; // top to bottom
          var idx = (y * w + x) * 4;
          var base = 46 + n1 * 38 + (grit - 0.5) * 14;
          var r = base * 0.94, g = base * 0.98, b = base * 1.04;
          // Subtle coastal lichen patches
          if (n1 > 0.62 && cracks > 0.35) {
            r += 12; g += 15; b += 4;
          }
          // Dark fracture crevices
          var crev = Math.min(1, cracks * 2.6);
          r *= 0.62 + 0.38 * crev;
          g *= 0.62 + 0.38 * crev;
          b *= 0.64 + 0.36 * crev;

          colImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
          colImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
          colImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
          colImg.data[idx + 3] = 255;

          var rough = Math.round((0.74 + (1.0 - n1) * 0.2 + (1.0 - crev) * 0.08 - vNorm * 0.06) * 255);
          rough = Math.max(90, Math.min(248, rough));
          roughImg.data[idx] = rough;
          roughImg.data[idx + 1] = rough;
          roughImg.data[idx + 2] = rough;
          roughImg.data[idx + 3] = 255;
        }
      }
      colCtx.putImageData(colImg, 0, 0);
      roughCtx.putImageData(roughImg, 0, 0);
      var normCv = heightToNormalCanvas(heights, w, h, 3.2);
      return {
        map: makeCanvasTex(colCv, true, 2, 2),
        roughnessMap: makeCanvasTex(roughCv, false, 2, 2),
        normalMap: makeCanvasTex(normCv, false, 2, 2)
      };
    }

    var graniteTex = makeGraniteTextures();
    var rockMat = new T.MeshStandardMaterial({
      map: graniteTex.map,
      roughnessMap: graniteTex.roughnessMap,
      normalMap: graniteTex.normalMap,
      normalScale: new T.Vector2(1.1, 1.1),
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.7
    });

    function buildCragMesh(radiusX, radiusY, radiusZ, segs, seed, flattenTop) {
      var geo = new T.SphereGeometry(1, segs, Math.round(segs * 0.72));
      var pos = geo.attributes.position;
      var cols = [];
      var col = new T.Color();
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        var ang = Math.atan2(z, x);
        // Layered basalt displacement without flat ugly chopping
        var ridge =
          0.16 * Math.sin(ang * 3.0 + seed) +
          0.10 * Math.cos(ang * 5.0 - seed * 1.4) +
          0.07 * Math.sin(y * 4.5 + ang * 2.0 + seed) +
          (fbm2D(x * 2.4 + seed * 3.1, z * 2.4 + y * 1.8, 3) - 0.5) * 0.24;
        var sx = x * radiusX * (1.0 + ridge);
        var sz = z * radiusZ * (1.0 + ridge);
        var sy = y * radiusY * (1.0 + ridge * 0.42);
        // Natural coastal rock plateau on the main skerry for the granite plinth
        if (flattenTop && sy > 0.72) {
          var over = sy - 0.72;
          sy = 0.72 + Math.tanh(over * 1.1) * 0.42;
        }
        pos.setXYZ(i, sx, sy, sz);

        // Wet glossy tidal zone near waterline (dark slate-kelp) transitioning to dry coastal granite above
        var hWorld = sy + (flattenTop ? 0.22 : -0.15);
        if (hWorld < 0.35) {
          col.setRGB(0.28, 0.34, 0.32); // wet dark granite + kelp
        } else if (hWorld < 0.95) {
          var t = (hWorld - 0.35) / 0.6;
          col.setRGB(0.28 + t * 0.46, 0.34 + t * 0.44, 0.32 + t * 0.44);
        } else {
          col.setRGB(0.80, 0.81, 0.79);
        }
        cols.push(col.r, col.g, col.b);
      }
      geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
      geo.computeVertexNormals();
      return new T.Mesh(geo, rockMat);
    }

    var islandGroup = new T.Group();
    // Main granite skerry
    var mainRock = buildCragMesh(5.2, 2.05, 4.75, 48, 0.7, true);
    mainRock.position.set(0, -0.05, 0);
    islandGroup.add(mainRock);

    // Flanking tidal boulders & sea-stack shoulders for natural silhouette (zero clay-lump feel)
    var boulders = [
      { x: -4.4, y: -0.42, z: 1.5, rx: 1.9, ry: 1.1, rz: 1.6, s: 2.1 },
      { x: 4.3, y: -0.52, z: 1.8, rx: 1.8, ry: 0.95, rz: 1.5, s: 4.4 },
      { x: 3.1, y: -0.28, z: -3.2, rx: 2.2, ry: 1.35, rz: 1.9, s: 6.2 },
      { x: -3.4, y: -0.45, z: -2.9, rx: 1.7, ry: 1.15, rz: 1.5, s: 8.7 },
      { x: 0.8, y: -0.62, z: 4.1, rx: 1.5, ry: 0.8, rz: 1.25, s: 11.3 },
      { x: -1.9, y: -0.58, z: 3.9, rx: 1.2, ry: 0.68, rz: 1.1, s: 13.8 }
    ];
    boulders.forEach(function (b) {
      var m = buildCragMesh(b.rx, b.ry, b.rz, 24, b.s, false);
      m.position.set(b.x, b.y, b.z);
      islandGroup.add(m);
    });

    // Cut-stone landing apron & iron mooring bollard
    var apronMat = new T.MeshStandardMaterial({
      map: graniteTex.map,
      roughnessMap: graniteTex.roughnessMap,
      normalMap: graniteTex.normalMap,
      color: 0x9da5a3,
      roughness: 0.88,
      metalness: 0.05
    });
    var apron = new T.Mesh(new T.CylinderGeometry(2.55, 2.85, 0.52, 32), apronMat);
    apron.position.set(0, 1.02, 0);
    islandGroup.add(apron);

    // Dressed coping ring around the apron
    var coping = new T.Mesh(new T.TorusGeometry(2.56, 0.09, 10, 40), apronMat);
    coping.rotation.x = Math.PI / 2;
    coping.position.y = 1.27;
    islandGroup.add(coping);

    scene.add(islandGroup);

    /* ---------------- Lighthouse Architecture (15+ realistic parts, Fresnel optic, PBR masonry) ---------------- */
    function makeTowerTextures() {
      var w = 512, h = 512;
      var colCv = document.createElement('canvas'); colCv.width = w; colCv.height = h;
      var colCtx = colCv.getContext('2d'); var colImg = colCtx.createImageData(w, h);
      var roughCv = document.createElement('canvas'); roughCv.width = w; roughCv.height = h;
      var roughCtx = roughCv.getContext('2d'); var roughImg = roughCtx.createImageData(w, h);
      var heights = new Float32Array(w * h);

      for (var y = 0; y < h; y++) {
        var v = y / h; // 0 = top, 1 = bottom
        // Classic maritime bands: warm aged lime-white & Beuk deep oxblood-terracotta
        var isRedBand = (v > 0.16 && v < 0.42) || (v > 0.64 && v < 0.86);
        var bandEdgeDist = Math.min(
          Math.abs(v - 0.16), Math.abs(v - 0.42),
          Math.abs(v - 0.64), Math.abs(v - 0.86)
        );
        // Subtle horizontal masonry stone courses underneath lime plaster
        var courseY = v * 28.0;
        var courseFrac = courseY - Math.floor(courseY);
        var courseLine = (courseFrac < 0.065) ? 1.0 : 0.0;

        for (var x = 0; x < w; x++) {
          var u = x / w;
          var nx = u * 10.0, ny = v * 10.0;
          var plaster = fbm2D(nx, ny, 4);
          var streak = fbm2D(u * 26.0, v * 4.0 + 3.1, 3);
          var grit = seededNoise2D(x * 0.9, y * 0.9);
          var blockU = u * 18.0 + (Math.floor(courseY) % 2) * 0.5;
          var vJoint = ((blockU - Math.floor(blockU)) < 0.04) ? 0.6 : 0.0;

          var mortar = Math.max(courseLine, vJoint) * 0.35;
          heights[y * w + x] = plaster * 0.68 + grit * 0.15 - mortar * 0.45;

          var r, g, b;
          if (isRedBand) {
            r = 148 + (plaster - 0.5) * 26;
            g = 52 + (plaster - 0.5) * 16;
            b = 42 + (plaster - 0.5) * 14;
          } else {
            // Warm Beuk paper-lime plaster (#e4ddcc)
            r = 224 + (plaster - 0.5) * 22;
            g = 216 + (plaster - 0.5) * 20;
            b = 198 + (plaster - 0.5) * 18;
          }

          // Subtle weathering streaks from gallery eaves and salt-damp near base
          var rainStreak = Math.max(0, streak - 0.52) * 0.45 * (1.0 - v * 0.5);
          r *= 1.0 - rainStreak * 0.24 - mortar * 0.18;
          g *= 1.0 - rainStreak * 0.22 - mortar * 0.18;
          b *= 1.0 - rainStreak * 0.18 - mortar * 0.16;

          // Slight weathered paint bleed at band transitions
          if (bandEdgeDist < 0.008) {
            r *= 0.94; g *= 0.94; b *= 0.94;
          }

          // Salt spray & dark coastal dampness on the lowest 16%
          var damp = Math.max(0, (v - 0.84) / 0.16);
          if (damp > 0) {
            var dAmt = damp * (0.55 + 0.45 * plaster);
            r = r * (1.0 - dAmt * 0.52) + 28 * dAmt;
            g = g * (1.0 - dAmt * 0.46) + 38 * dAmt;
            b = b * (1.0 - dAmt * 0.48) + 34 * dAmt;
          }

          var idx = (y * w + x) * 4;
          colImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
          colImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
          colImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
          colImg.data[idx + 3] = 255;

          // Matte chalky lime plaster (0.88) vs damp stone base (0.42)
          var roughVal = (0.86 + (1.0 - plaster) * 0.10 - damp * 0.42);
          var rByte = Math.max(85, Math.min(246, Math.round(roughVal * 255)));
          roughImg.data[idx] = rByte;
          roughImg.data[idx + 1] = rByte;
          roughImg.data[idx + 2] = rByte;
          roughImg.data[idx + 3] = 255;
        }
      }
      colCtx.putImageData(colImg, 0, 0);
      roughCtx.putImageData(roughImg, 0, 0);
      var normCv = heightToNormalCanvas(heights, w, h, 2.2);
      return {
        map: makeCanvasTex(colCv, true, 1, 1),
        roughnessMap: makeCanvasTex(roughCv, false, 1, 1),
        normalMap: makeCanvasTex(normCv, false, 1, 1)
      };
    }

    var towerTex = makeTowerTextures();
    var tower = new T.Group();
    tower.position.y = 1.24;

    // 1. Cut-stone battered masonry plinth
    var plinth = new T.Mesh(new T.CylinderGeometry(1.72, 1.94, 0.95, 32), apronMat);
    plinth.position.y = 0.44;
    tower.add(plinth);
    var plinthMould = new T.Mesh(new T.CylinderGeometry(1.68, 1.76, 0.16, 32), apronMat);
    plinthMould.position.y = 0.96;
    tower.add(plinthMould);

    // 2. Smooth tapered lighthouse shaft (64 segments for silky silhouette)
    var shaftMat = new T.MeshStandardMaterial({
      map: towerTex.map,
      roughnessMap: towerTex.roughnessMap,
      normalMap: towerTex.normalMap,
      normalScale: new T.Vector2(0.75, 0.75),
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.65
    });
    var shaft = new T.Mesh(new T.CylinderGeometry(1.06, 1.66, 6.25, 64, 1), shaftMat);
    shaft.position.y = 4.12;
    tower.add(shaft);

    // 3. Shared weathered cast-iron & brass & verdigris-copper PBR materials
    var castIronMat = new T.MeshStandardMaterial({
      color: 0x1a282e,
      roughness: 0.44,
      metalness: 0.72,
      envMapIntensity: 1.15
    });
    var brassMat = new T.MeshStandardMaterial({
      color: 0xc99b3f,
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 1.35
    });
    var copperRoofMat = new T.MeshStandardMaterial({
      color: 0x26484b, // maritime verdigris-patinated copper (echoes Beuk's teal)
      roughness: 0.48,
      metalness: 0.56,
      envMapIntensity: 1.1
    });

    // 4. Real 3D arched entry door with stone surround & brass bulkhead light
    var doorGroup = new T.Group();
    doorGroup.position.set(0, 1.48, 1.64);
    var doorFrame = new T.Mesh(new T.BoxGeometry(0.68, 1.16, 0.22), apronMat);
    doorGroup.add(doorFrame);
    var doorPanelMat = new T.MeshStandardMaterial({ color: 0x251a14, roughness: 0.76, metalness: 0.12 });
    var doorPanel = new T.Mesh(new T.BoxGeometry(0.50, 0.98, 0.24), doorPanelMat);
    doorPanel.position.y = -0.02;
    doorGroup.add(doorPanel);
    var doorLintel = new T.Mesh(new T.BoxGeometry(0.80, 0.14, 0.28), apronMat);
    doorLintel.position.y = 0.62;
    doorGroup.add(doorLintel);
    var doorStep = new T.Mesh(new T.BoxGeometry(0.92, 0.16, 0.44), apronMat);
    doorStep.position.set(0, -0.58, 0.12);
    doorGroup.add(doorStep);
    var sconceMat = new T.MeshBasicMaterial({ color: 0xffd28a });
    var sconce = new T.Mesh(new T.SphereGeometry(0.055, 12, 10), sconceMat);
    sconce.position.set(0.36, 0.36, 0.14);
    doorGroup.add(sconce);
    tower.add(doorGroup);

    // 5. Recessed tower windows with warm interior keeper-room glow
    var winGlowMat = new T.MeshStandardMaterial({
      color: 0x3b2c1a,
      emissive: new T.Color(0xffb858),
      emissiveIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.1
    });
    var winSpecs = [
      { y: 3.15, ang: 0.32, r: 1.44 },
      { y: 4.75, ang: -0.45, r: 1.29 },
      { y: 6.05, ang: 0.18, r: 1.17 }
    ];
    winSpecs.forEach(function (ws) {
      var wg = new T.Group();
      wg.position.set(Math.sin(ws.ang) * ws.r, ws.y, Math.cos(ws.ang) * ws.r);
      wg.rotation.y = ws.ang;
      var surround = new T.Mesh(new T.BoxGeometry(0.42, 0.60, 0.16), apronMat);
      wg.add(surround);
      var pane = new T.Mesh(new T.BoxGeometry(0.28, 0.44, 0.18), winGlowMat);
      wg.add(pane);
      var sill = new T.Mesh(new T.BoxGeometry(0.50, 0.08, 0.22), apronMat);
      sill.position.set(0, -0.31, 0.03);
      wg.add(sill);
      tower.add(wg);
    });

    // 6. Stone corbel brackets supporting the cantilevered gallery deck
    var corbelCount = 16;
    var corbelGeo = new T.BoxGeometry(0.14, 0.40, 0.34);
    for (var k = 0; k < corbelCount; k++) {
      var ca = (k / corbelCount) * Math.PI * 2;
      var corb = new T.Mesh(corbelGeo, apronMat);
      corb.position.set(Math.cos(ca) * 1.18, 7.06, Math.sin(ca) * 1.18);
      corb.rotation.y = -ca + Math.PI / 2;
      corb.rotation.x = 0.28;
      tower.add(corb);
    }

    // 7. Cantilevered cast-iron gallery deck & slim stanchion railing
    var deckBase = new T.Mesh(new T.CylinderGeometry(1.56, 1.32, 0.20, 48), castIronMat);
    deckBase.position.y = 7.30;
    tower.add(deckBase);
    var deckRim = new T.Mesh(new T.TorusGeometry(1.56, 0.045, 10, 48), castIronMat);
    deckRim.rotation.x = Math.PI / 2;
    deckRim.position.y = 7.40;
    tower.add(deckRim);

    var railTop = new T.Mesh(new T.TorusGeometry(1.52, 0.026, 8, 48), castIronMat);
    railTop.rotation.x = Math.PI / 2;
    railTop.position.y = 8.06;
    tower.add(railTop);
    var railMid = new T.Mesh(new T.TorusGeometry(1.52, 0.018, 8, 48), castIronMat);
    railMid.rotation.x = Math.PI / 2;
    railMid.position.y = 7.74;
    tower.add(railMid);

    var postGeo = new T.CylinderGeometry(0.020, 0.024, 0.66, 8);
    for (var p = 0; p < 16; p++) {
      var pa = (p / 16) * Math.PI * 2;
      var post = new T.Mesh(postGeo, castIronMat);
      post.position.set(Math.cos(pa) * 1.52, 7.73, Math.sin(pa) * 1.52);
      tower.add(post);
    }

    // 8. Watch-room parapet & glazed lantern room with diagonal astragal mullions
    var parapet = new T.Mesh(new T.CylinderGeometry(1.00, 1.04, 0.56, 40), castIronMat);
    parapet.position.y = 7.66;
    tower.add(parapet);

    var glassMat = new T.MeshStandardMaterial({
      color: 0xdbe8ec,
      emissive: new T.Color(0xffd890),
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.34,
      roughness: 0.08,
      metalness: 0.12,
      envMapIntensity: 1.4,
      depthWrite: false
    });
    var lanternGlass = new T.Mesh(new T.CylinderGeometry(0.95, 0.95, 1.28, 40, 1, true), glassMat);
    lanternGlass.position.y = 8.56;
    tower.add(lanternGlass);

    // Slim diagonal astragal bars (authentic maritime lantern glazing)
    var barGeo = new T.CylinderGeometry(0.018, 0.018, 1.38, 8);
    for (var m = 0; m < 10; m++) {
      var ma = (m / 10) * Math.PI * 2;
      var bar = new T.Mesh(barGeo, castIronMat);
      bar.position.set(Math.cos(ma) * 0.96, 8.56, Math.sin(ma) * 0.96);
      bar.rotation.z = 0.20 * Math.cos(ma);
      bar.rotation.x = -0.20 * Math.sin(ma);
      tower.add(bar);
    }
    var lanternTopRing = new T.Mesh(new T.TorusGeometry(0.97, 0.04, 10, 40), castIronMat);
    lanternTopRing.rotation.x = Math.PI / 2;
    lanternTopRing.position.y = 9.20;
    tower.add(lanternTopRing);

    // 9. Rotating Brass Fresnel Optic Drum inside the lantern (rotates with the beam!)
    var opticGroup = new T.Group();
    opticGroup.position.y = 8.56;
    var coreMat = new T.MeshBasicMaterial({ color: new T.Color(2.8, 2.25, 1.35) });
    var core = new T.Mesh(new T.SphereGeometry(0.30, 20, 16), coreMat);
    opticGroup.add(core);
    // Brass Fresnel frame bands
    for (var fr = -1; fr <= 1; fr++) {
      var bandRing = new T.Mesh(new T.TorusGeometry(0.56, 0.028, 8, 28), brassMat);
      bandRing.rotation.x = Math.PI / 2;
      bandRing.position.y = fr * 0.34;
      opticGroup.add(bandRing);
    }
    // Two opposing bullseye Fresnel lens faces aligned with the dual light beams
    [-1, 1].forEach(function (side) {
      var bullseyeRim = new T.Mesh(new T.TorusGeometry(0.28, 0.032, 10, 24), brassMat);
      bullseyeRim.rotation.y = Math.PI / 2;
      bullseyeRim.position.x = side * 0.56;
      opticGroup.add(bullseyeRim);
      var innerRim = new T.Mesh(new T.TorusGeometry(0.16, 0.018, 8, 20), brassMat);
      innerRim.rotation.y = Math.PI / 2;
      innerRim.position.x = side * 0.57;
      opticGroup.add(innerRim);
    });
    tower.add(opticGroup);

    // 10. Patinated copper cupola dome (LatheGeometry), cornice eaves, brass ball finial & weathervane
    var domePts = [];
    for (var di = 0; di <= 14; di++) {
      var dt = di / 14;
      var dr = Math.cos(dt * Math.PI * 0.5) * 1.12;
      var dy = Math.sin(dt * Math.PI * 0.5) * 0.92;
      domePts.push(new T.Vector2(Math.max(0.01, dr), dy));
    }
    var cupola = new T.Mesh(new T.LatheGeometry(domePts, 40), copperRoofMat);
    cupola.position.y = 9.20;
    tower.add(cupola);
    var eaves = new T.Mesh(new T.CylinderGeometry(1.18, 1.16, 0.09, 40), castIronMat);
    eaves.position.y = 9.22;
    tower.add(eaves);
    var finialStem = new T.Mesh(new T.CylinderGeometry(0.04, 0.07, 0.32, 12), brassMat);
    finialStem.position.y = 10.22;
    tower.add(finialStem);
    var finialBall = new T.Mesh(new T.SphereGeometry(0.16, 18, 14), brassMat);
    finialBall.position.y = 10.42;
    tower.add(finialBall);
    var lightningRod = new T.Mesh(new T.CylinderGeometry(0.012, 0.018, 0.65, 8), brassMat);
    lightningRod.position.y = 10.85;
    tower.add(lightningRod);

    // Dynamic lantern point light + subtle atmospheric glow sprite
    var lampLight = new T.PointLight(0xffd890, 2.2, 24, 1.8);
    lampLight.position.y = 8.56;
    tower.add(lampLight);

    function glowTex() {
      var c = document.createElement('canvas'); c.width = c.height = 128;
      var g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)');
      gr.addColorStop(0.22, 'rgba(255,244,215,0.52)');
      gr.addColorStop(0.55, 'rgba(255,220,160,0.14)');
      gr.addColorStop(1, 'rgba(255,220,160,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      var t = new T.CanvasTexture(c);
      t.encoding = T.sRGBEncoding;
      return t;
    }
    var gTex = glowTex();
    var lampGlow = new T.Sprite(new T.SpriteMaterial({
      map: gTex,
      color: 0xffd890,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false
    }));
    lampGlow.position.y = 8.56;
    lampGlow.scale.set(5.4, 5.4, 1);
    tower.add(lampGlow);

    // 11. Smooth Volumetric Lighthouse Light Beams (non-degenerate tapered cylinder, zero pow(0) NaN!)
    var beamGroup = new T.Group();
    beamGroup.position.y = 8.56;
    var beamLen = 56;
    var beamMat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      uniforms: {
        uColor: { value: new T.Color(0xffd890) },
        uStrength: { value: 1.0 },
        uTime: { value: 0 }
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vN, vV, vW;
        void main(){
          vUv = uv;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: NOISE_GLSL + `
        uniform vec3 uColor;
        uniform float uStrength, uTime;
        varying vec2 vUv;
        varying vec3 vN, vV, vW;
        void main(){
          // Soft axial attenuation from lantern outward (pure multiplication — zero NaN at far rim!)
          float t = clamp(1.0 - vUv.y, 0.0, 1.0);
          float fade = 1.0 - t;
          float axial = smoothstep(0.0, 0.08, t) * fade * fade * fade;
          // Ultra-smooth cylindrical edge fade so beam never shows hard silhouette lines
          float ndv = abs(dot(normalize(vN), normalize(vV)));
          float edge = smoothstep(0.08, 0.90, ndv);
          edge = edge * edge;
          // Gentle sea-mist density drift inside the light cone
          float mist = 0.85 + 0.15 * vnoise(vW.xz * 0.14 + vec2(uTime * 0.15, -uTime * 0.08));
          float a = axial * edge * mist * 0.34 * uStrength;
          gl_FragColor = vec4(uColor * a * 1.4, a);
        }
      `
    });
    function makeBeam(dirSign) {
      // Tapered open-ended cylinder (non-zero apex radius = clean normals everywhere, zero tip degeneracy)
      var geo = new T.CylinderGeometry(0.42, 6.4, beamLen, 40, 1, true);
      geo.translate(0, -beamLen / 2, 0);
      geo.rotateZ(dirSign * Math.PI / 2);
      var mesh = new T.Mesh(geo, beamMat);
      mesh.position.x = dirSign * 0.62;
      return mesh;
    }
    beamGroup.add(makeBeam(1), makeBeam(-1));
    tower.add(beamGroup);
    scene.add(tower);

    /* ---------------- Realistic Weathered Steel Harbour Buoys (ZERO wireframe!) ---------------- */
    function makeBuoyPaintTexture(hullHex, stripeHex) {
      var w = 256, h = 256;
      var colCv = document.createElement('canvas'); colCv.width = w; colCv.height = h;
      var colCtx = colCv.getContext('2d');
      var roughCv = document.createElement('canvas'); roughCv.width = w; roughCv.height = h;
      var roughCtx = roughCv.getContext('2d');
      var baseCol = new T.Color(hullHex);
      var strCol = new T.Color(stripeHex);
      var colImg = colCtx.createImageData(w, h);
      var roughImg = roughCtx.createImageData(w, h);
      var heights = new Float32Array(w * h);

      for (var y = 0; y < h; y++) {
        var v = y / h;
        var inStripe = v > 0.34 && v < 0.50;
        var wetZone = Math.max(0, (v - 0.66) / 0.34);
        for (var x = 0; x < w; x++) {
          var n = fbm2D(x / w * 8.0, v * 8.0, 4);
          var rust = Math.max(0, fbm2D(x / w * 14.0 + 4.2, v * 14.0 + 1.9, 3) - 0.64) * 2.6;
          heights[y * w + x] = n * 0.6 + rust * 0.4;
          var c = inStripe ? strCol : baseCol;
          var r = c.r * 255, g = c.g * 255, b = c.b * 255;
          // Paint weathering & subtle salt/rust flecking
          r = r * (0.86 + n * 0.24) + rust * 65;
          g = g * (0.86 + n * 0.24) + rust * 22;
          b = b * (0.86 + n * 0.24) - rust * 15;
          // Dark algae & wet waterline grime
          if (wetZone > 0) {
            r *= 1.0 - wetZone * 0.55;
            g *= 1.0 - wetZone * 0.44;
            b *= 1.0 - wetZone * 0.48;
          }
          var idx = (y * w + x) * 4;
          colImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
          colImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
          colImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
          colImg.data[idx + 3] = 255;

          // Glossy wet waterline (0.24), semi-matte weathered marine paint above (0.64)
          var rough = Math.round((0.62 + rust * 0.28 - wetZone * 0.38) * 255);
          rough = Math.max(55, Math.min(240, rough));
          roughImg.data[idx] = rough;
          roughImg.data[idx + 1] = rough;
          roughImg.data[idx + 2] = rough;
          roughImg.data[idx + 3] = 255;
        }
      }
      colCtx.putImageData(colImg, 0, 0);
      roughCtx.putImageData(roughImg, 0, 0);
      return {
        map: makeCanvasTex(colCv, true, 1, 1),
        roughnessMap: makeCanvasTex(roughCv, false, 1, 1),
        normalMap: makeCanvasTex(heightToNormalCanvas(heights, w, h, 1.8), false, 1, 1)
      };
    }

    var buoyTexTeal = makeBuoyPaintTexture(0x164c5e, 0xe4dcc8); // Beuk harbour teal & warm cream
    var buoyTexRust = makeBuoyPaintTexture(0x7c3026, 0xe4dcc8); // Beuk maritime oxblood & warm cream

    var buoyHullMatTeal = new T.MeshStandardMaterial({
      map: buoyTexTeal.map,
      roughnessMap: buoyTexTeal.roughnessMap,
      normalMap: buoyTexTeal.normalMap,
      normalScale: new T.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.28,
      envMapIntensity: 1.05
    });
    var buoyHullMatRust = new T.MeshStandardMaterial({
      map: buoyTexRust.map,
      roughnessMap: buoyTexRust.roughnessMap,
      normalMap: buoyTexRust.normalMap,
      normalScale: new T.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.28,
      envMapIntensity: 1.05
    });

    // Shared LatheGeometry for authentic maritime buoy hull + submerged counterweight skirt
    var buoyHullPts = [
      new T.Vector2(0.01, -0.78),
      new T.Vector2(0.32, -0.74),
      new T.Vector2(0.46, -0.30),
      new T.Vector2(0.86, 0.04),
      new T.Vector2(0.88, 0.22),
      new T.Vector2(0.76, 0.42),
      new T.Vector2(0.52, 0.52),
      new T.Vector2(0.01, 0.54)
    ];
    var buoyHullGeo = new T.LatheGeometry(buoyHullPts, 32);
    var buoyFenderGeo = new T.TorusGeometry(0.87, 0.048, 10, 32);
    var buoyStrutGeo = new T.CylinderGeometry(0.024, 0.032, 1.24, 8);
    var buoyMidRingGeo = new T.TorusGeometry(0.32, 0.018, 8, 24);
    var buoyTopDeckGeo = new T.CylinderGeometry(0.28, 0.30, 0.07, 24);
    var buoyGuardGeo = new T.TorusGeometry(0.26, 0.016, 8, 24);
    var buoyLensGlassGeo = new T.CylinderGeometry(0.15, 0.16, 0.28, 20, 1, true);
    var buoyCapGeo = new T.ConeGeometry(0.20, 0.12, 20);
    var buoyBulbGeo = new T.SphereGeometry(0.11, 16, 12);

    var BUOY_POS = [
      [-11.8, 7.6], [-7.4, 10.6], [-2.5, 11.4],
      [2.6, 11.3], [7.5, 10.4], [11.9, 7.5]
    ];

    var buoys = PARTS.map(function (part, i) {
      var g = new T.Group();
      var xz = BUOY_POS[i];
      g.position.set(xz[0], 0, xz[1]);
      buoyPosU[i].set(xz[0], xz[1]);

      // 1. Weathered steel float hull + rubber fender ring
      var hullMat = (i % 2 === 0) ? buoyHullMatTeal : buoyHullMatRust;
      var hull = new T.Mesh(buoyHullGeo, hullMat);
      g.add(hull);
      var fender = new T.Mesh(buoyFenderGeo, castIronMat);
      fender.rotation.x = Math.PI / 2;
      fender.position.y = 0.16;
      g.add(fender);

      // 2. Real 3D 4-legged steel lattice tower (smooth cylindrical struts, zero wireframe!)
      for (var s = 0; s < 4; s++) {
        var sa = (s / 4) * Math.PI * 2 + Math.PI * 0.25;
        var strut = new T.Mesh(buoyStrutGeo, castIronMat);
        strut.position.set(Math.cos(sa) * 0.34, 1.06, Math.sin(sa) * 0.34);
        strut.rotation.z = Math.cos(sa) * 0.17;
        strut.rotation.x = -Math.sin(sa) * 0.17;
        g.add(strut);
      }
      var midRing = new T.Mesh(buoyMidRingGeo, castIronMat);
      midRing.rotation.x = Math.PI / 2;
      midRing.position.y = 1.12;
      g.add(midRing);

      // 3. Service platform, guard ring & brass lantern assembly
      var topDeck = new T.Mesh(buoyTopDeckGeo, castIronMat);
      topDeck.position.y = 1.66;
      g.add(topDeck);

      var guard = new T.Mesh(buoyGuardGeo, brassMat);
      guard.rotation.x = Math.PI / 2;
      guard.position.y = 1.98;
      g.add(guard);

      var lensGlass = new T.Mesh(buoyLensGlassGeo, new T.MeshStandardMaterial({
        color: 0xd8eaee,
        transparent: true,
        opacity: 0.38,
        roughness: 0.10,
        metalness: 0.15,
        depthWrite: false
      }));
      lensGlass.position.y = 1.84;
      g.add(lensGlass);

      var cap = new T.Mesh(buoyCapGeo, brassMat);
      cap.position.y = 2.04;
      g.add(cap);

      // 4. Internal HDR lamp bulb + soft point light + radial optical sprite
      var bulbMat = new T.MeshBasicMaterial({ color: COL.ok });
      var bulb = new T.Mesh(buoyBulbGeo, bulbMat);
      bulb.position.y = 1.84;
      g.add(bulb);

      var glow = new T.PointLight(COL.ok, 0.55, 7.5, 2.0);
      glow.position.y = 1.92;
      g.add(glow);

      var halo = new T.Sprite(new T.SpriteMaterial({
        map: gTex,
        color: COL.ok,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false
      }));
      halo.position.y = 1.84;
      halo.scale.set(2.1, 2.1, 1);
      g.add(halo);

      // Clean floating HTML tag anchored above buoy
      var tag = document.createElement('div');
      tag.className = 'tag';
      tag.setAttribute('aria-hidden', 'true');
      var dot = document.createElement('i');
      var nameSpan = document.createElement('span');
      nameSpan.className = 't-name';
      nameSpan.textContent = part.name;
      var word = document.createElement('small');
      tag.appendChild(dot);
      tag.appendChild(nameSpan);
      tag.appendChild(word);
      host.appendChild(tag);

      g.userData = {
        part: part,
        idx: i + 1,
        baseX: xz[0],
        baseZ: xz[1],
        bulbMat: bulbMat,
        glow: glow,
        halo: halo,
        tag: tag,
        dot: dot,
        name: nameSpan,
        word: word,
        phase: i * 1.15 + 0.4,
        color: new T.Color(COL.ok),
        state: 'ok'
      };
      g.traverse(function (o) { o.userData.buoy = g; });
      scene.add(g);
      return g;
    });

    /* ---------------- True 3D Distant Passing Vessel (replaces flat 2D cardboard cutouts) ---------------- */
    var ship = new T.Group();
    ship.position.set(0, 0.05, -138);
    var shipHullMat = new T.MeshStandardMaterial({
      color: 0x0f2029,
      roughness: 0.78,
      metalness: 0.18,
      envMapIntensity: 0.65
    });
    var shipCabinMat = new T.MeshStandardMaterial({
      color: 0x203843,
      roughness: 0.74,
      metalness: 0.12
    });
    // Tapered 3D cargo hull
    var shipHullShape = new T.Shape();
    shipHullShape.moveTo(-10.5, 0);
    shipHullShape.lineTo(10.0, 0);
    shipHullShape.lineTo(12.2, 2.3);
    shipHullShape.lineTo(7.4, 2.1);
    shipHullShape.lineTo(-9.2, 2.0);
    shipHullShape.lineTo(-10.8, 1.5);
    shipHullShape.closePath();
    var shipHullGeo = new T.ExtrudeGeometry(shipHullShape, {
      depth: 2.6,
      bevelEnabled: true,
      bevelThickness: 0.25,
      bevelSize: 0.22,
      bevelSegments: 2
    });
    shipHullGeo.translate(0, -0.3, -1.3);
    ship.add(new T.Mesh(shipHullGeo, shipHullMat));

    // Stepped bridge superstructure, cargo stacks, funnel & masts
    var shipBridge = new T.Mesh(new T.BoxGeometry(3.6, 2.8, 2.3), shipCabinMat);
    shipBridge.position.set(-5.4, 3.1, 0);
    ship.add(shipBridge);
    var shipBridgeTop = new T.Mesh(new T.BoxGeometry(2.4, 1.3, 2.0), shipCabinMat);
    shipBridgeTop.position.set(-5.2, 4.9, 0);
    ship.add(shipBridgeTop);
    var shipFunnel = new T.Mesh(new T.CylinderGeometry(0.45, 0.62, 2.2, 12), shipHullMat);
    shipFunnel.position.set(-6.4, 5.2, 0);
    shipFunnel.rotation.z = 0.14;
    ship.add(shipFunnel);
    var cargo1 = new T.Mesh(new T.BoxGeometry(4.4, 1.4, 2.1), shipHullMat);
    cargo1.position.set(0.8, 2.4, 0);
    ship.add(cargo1);
    var cargo2 = new T.Mesh(new T.BoxGeometry(3.8, 1.2, 2.0), shipHullMat);
    cargo2.position.set(5.4, 2.3, 0);
    ship.add(cargo2);
    var foreMast = new T.Mesh(new T.CylinderGeometry(0.08, 0.12, 4.4, 8), shipHullMat);
    foreMast.position.set(8.6, 3.8, 0);
    ship.add(foreMast);
    var mainMast = new T.Mesh(new T.CylinderGeometry(0.08, 0.12, 3.4, 8), shipHullMat);
    mainMast.position.set(-5.0, 6.8, 0);
    ship.add(mainMast);

    function navLight(hex, x, y, z, s) {
      var sp = new T.Sprite(new T.SpriteMaterial({
        map: gTex,
        color: hex,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false
      }));
      sp.position.set(x, y, z);
      sp.scale.set(s, s, 1);
      return sp;
    }
    var mastTop = navLight(0xfff1cf, -5.0, 8.6, 0, 2.4);
    ship.add(
      mastTop,
      navLight(0xffe8ba, 8.6, 6.1, 0, 1.8),
      navLight(0x52e089, 11.4, 2.2, 1.2, 1.7), // starboard green
      navLight(0xf2a54b, -5.2, 4.9, 1.2, 1.4)  // bridge cabin warm amber
    );
    for (var pl = 0; pl < 3; pl++) {
      ship.add(navLight(0xffcb78, -6.2 + pl * 0.9, 3.4, 1.22, 0.95));
    }
    scene.add(ship);

    /* ---------------- Status polling & tag placement ---------------- */
    var lineEl = document.getElementById('status-line');
    var sinceEl = document.getElementById('lh-since');
    var nowEl = document.getElementById('lh-now'); // the lamp beside the headline
    var vProj = new T.Vector3();

    /* Tags give way: each is placed over its buoy, then nudged up until it
       clears every tag nearer the front, easing there so a bobbing buoy
       never makes its name jump. A still scene has no next frame to ease
       in, so there each name goes straight to its place. */
    function placeTags() {
      var W = host.clientWidth, H = host.clientHeight, list = [], placed = [];
      if (!W || !H) return;
      buoys.forEach(function (b) {
        var ud = b.userData;
        vProj.set(0, 2.32, 0);
        b.localToWorld(vProj);
        vProj.project(camera);
        if (vProj.z > 1) { ud.tag.style.display = 'none'; return; }
        ud.tag.style.display = '';
        if (!ud.tw) { ud.tw = ud.tag.offsetWidth; ud.th = ud.tag.offsetHeight; }
        var x = Math.min(Math.max((vProj.x + 1) * 0.5 * W, ud.tw / 2 + 6), W - ud.tw / 2 - 6); // never cut off at the frame's edge
        list.push({ ud: ud, x: x, y: (1 - vProj.y) * 0.5 * H, w: ud.tw, h: ud.th });
      });
      list.sort(function (a, c) { return c.y - a.y; }); // front (lowest on screen) first
      list.forEach(function (g) {
        var y = g.y, moved = true;
        while (moved) {
          moved = false;
          for (var i = 0; i < placed.length; i++) {
            var o = placed[i];
            if (Math.abs(g.x - o.x) < (g.w + o.w) / 2 + 6 && y > o.y - o.h - 4 && y - g.h < o.y + 4) { y = o.y - o.h - 4; moved = true; }
          }
        }
        placed.push({ x: g.x, y: y, w: g.w, h: g.h });
        var want = y - g.y;
        g.ud.lift = reduce || g.ud.lift === undefined ? want : g.ud.lift + (want - g.ud.lift) * 0.2;
        g.ud.tag.style.transform = 'translate(' + g.x + 'px,' + (g.y + g.ud.lift) + 'px) translate(-50%, -100%)';
      });
    }

    function applyMode() {
      buoys.forEach(function (b) {
        var s = stateOf(b.userData.part);
        b.userData.state = s;
        b.userData.color.setHex(COL[s]);
        b.userData.glow.color.setHex(COL[s]);
        b.userData.halo.material.color.setHex(COL[s]);
        b.userData.dot.style.background = TAG_COL[s];
        b.userData.dot.style.color = TAG_COL[s];
        b.userData.name.textContent = b.userData.part.name;
        b.userData.word.textContent = WORD[s];
        b.userData.tw = 0; // measured again: the words may have changed
      });
      if (lineEl) {
        lineEl.textContent = mode === 'down'
          ? "The light is out. The server isn't answering. Anything already open in the studio keeps working on your device."
          : (lastAnswer ? 'The light is on. ' + headline : lineEl.textContent);
      }
      if (nowEl && (lastAnswer || mode === 'down')) {
        nowEl.className = 'lh-now is-' + (mode === 'down' ? 'down is-out' : overall === 'down' ? 'down' : overall === 'ok' ? 'well' : 'tidy');
      }
      tickSince();
      kick();
    }

    function ago(ms) {
      var s = Math.max(0, Math.round(ms / 1000));
      return s < 60 ? s + ' s' : Math.round(s / 60) + ' min';
    }
    function tickSince() {
      if (!sinceEl) return;
      var now = Date.now();
      sinceEl.textContent = (lastAnswer ? (mode === 'down' ? 'Last answer ' : 'Checked ') + ago(now - lastAnswer) + ' ago' : 'No answer yet') +
        ' · next look in ' + ago(Math.max(0, nextLook - now));
    }

    var pollTimer = null;
    function poll() {
      clearTimeout(pollTimer);
      var ctl = window.AbortController ? new AbortController() : null;
      var stop = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
      fetch(STATUS_URL, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !Array.isArray(d.components)) throw new Error('no reading');
          d.components.forEach(function (c) {
            var p = PARTS.filter(function (x) { return x.id === c.id; })[0];
            if (!p) return;
            p.name = String(c.name || p.name).replace(/\s*\(.*\)\s*$/, '');
            p.state = c.state;
            p.text = String(c.summary || '');
          });
          headline = String(d.headline || '');
          overall = String(d.overall || '');
          mode = d.overall === 'ok' ? 'up' : 'warn'; // it answered, so the light is on
          lastAnswer = Date.now();
        })
        .catch(function () { mode = 'down'; })
        .then(function () {
          clearTimeout(stop);
          nextLook = Date.now() + POLL_MS;
          applyMode();
          if (!document.hidden) pollTimer = setTimeout(poll, POLL_MS);
        });
    }
    setInterval(function () { if (!document.hidden) tickSince(); }, 1000);

    /* ---------------- Shooting stars ---------------- */
    var meteor = null, nextMeteor = 3.2;
    var meteorHead = new T.Vector3(), meteorTail = new T.Vector3();
    function launch(t) {
      var az = -Math.PI / 2 + (Math.random() - 0.5) * 1.1;
      var el = 0.14 + Math.random() * 0.13;
      var start = new T.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      var side = Math.random() < 0.5 ? -1 : 1;
      var dir = new T.Vector3(side * 0.9, -0.26, (Math.random() - 0.5) * 0.3).normalize();
      meteor = { t0: t, dur: 0.78 + Math.random() * 0.45, start: start, dir: dir, len: 0.22 + Math.random() * 0.12 };
      nextMeteor = t + 7 + Math.random() * 10;
    }
    if (meteorBtn) {
      meteorBtn.hidden = false;
      meteorBtn.addEventListener('click', function () {
        launch(clock.getElapsedTime());
        kick();
      });
    }

    /* ---------------- Hover, tap & drag camera controls ---------------- */
    var ray = new T.Raycaster(), mouse = new T.Vector2();
    var tip = document.getElementById('tip'), hovered = null;
    var pickables = [];
    buoys.forEach(function (b) { b.traverse(function (o) { if (o.isMesh) pickables.push(o); }); });

    function pick(ev) {
      var rc = renderer.domElement.getBoundingClientRect();
      if (!rc.width || !rc.height) return;
      mouse.set(((ev.clientX - rc.left) / rc.width) * 2 - 1, -((ev.clientY - rc.top) / rc.height) * 2 + 1);
      ray.setFromCamera(mouse, camera);
      var hit = ray.intersectObjects(pickables, false)[0];
      hovered = hit ? hit.object.userData.buoy : null;
      renderer.domElement.style.cursor = hovered ? 'pointer' : (drag ? 'grabbing' : 'grab');
      if (!tip) return;
      if (!hovered) { tip.classList.remove('show'); return; }
      var p = hovered.userData.part, s = hovered.userData.state;
      tip.textContent = '';
      var hb = document.createElement('b');
      hb.textContent = p.name + ' · ' + WORD[s];
      tip.appendChild(hb);
      tip.appendChild(document.createTextNode(tipText(p)));
      tip.classList.add('show');
    }

    var drag = null, cvs = renderer.domElement;
    var menuOwed = false, menuLapse = 0, MENU_LAPSE_MS = 500;
    cvs.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    window.addEventListener('contextmenu', function (ev) { if (menuOwed) { menuOwed = false; clearTimeout(menuLapse); ev.preventDefault(); } }, true);
    function dragOver() {
      drag = null;
      renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab';
      if (menuOwed) {
        clearTimeout(menuLapse);
        menuLapse = setTimeout(function () { menuOwed = false; }, MENU_LAPSE_MS);
      }
    }
    cvs.addEventListener('pointermove', function (ev) {
      kick();
      if (drag !== null) {
        camTarget = Math.max(-YAW_MAX, Math.min(YAW_MAX, drag.a + (ev.clientX - drag.x) * -0.0042));
        if (drag.tilt) {
          tiltTarget = Math.max(TILT_MIN, Math.min(TILT_MAX, drag.t + (ev.clientY - drag.y) * 0.028));
        }
      }
      pick(ev);
    });
    cvs.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 && ev.button !== 2) return;
      try { cvs.setPointerCapture(ev.pointerId); } catch (x) { /* synthetic */ }
      drag = { x: ev.clientX, y: ev.clientY, a: camTarget, t: tiltTarget, tilt: ev.button === 2 };
      if (ev.button === 2) { clearTimeout(menuLapse); menuOwed = true; }
      renderer.domElement.style.cursor = 'grabbing';
      pick(ev);
    });
    cvs.addEventListener('dblclick', function () {
      camTarget = 0.08;
      tiltTarget = 0;
      kick();
    });
    window.addEventListener('pointerup', dragOver);
    window.addEventListener('pointercancel', dragOver);
    cvs.addEventListener('pointerleave', function () {
      if (tip) tip.classList.remove('show');
      hovered = null;
    });

    /* ---------------- Context loss & resize handling ---------------- */
    cvs.addEventListener('webglcontextlost', function (ev) {
      ev.preventDefault();
      contextLost = true;
    });
    cvs.addEventListener('webglcontextrestored', function () {
      contextLost = false;
      size();
      kick();
    });

    function size() {
      var w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      renderer.getDrawingBufferSize(drawSize);
      var pw = Math.max(2, drawSize.x);
      var ph = Math.max(2, drawSize.y);
      rt.setSize(pw, ph);
      postU.uRes.value.set(pw, ph);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      var tanH = Math.tan(camera.fov * Math.PI / 360) * camera.aspect;
      camDist = Math.max(27.5, 20.5 / tanH);
      placeCamera();
      kick();
    }
    window.addEventListener('resize', size);
    size();

    /* ---------------- Render loop (zero per-frame allocations + software WebGL pacing) ---------------- */
    var clock = new T.Clock(), sweep = 0.55, last = 0;
    var lampWorld = new T.Vector3(), vScratch = new T.Vector3();
    var lampCol = new T.Color(), lampWarm = new T.Color(0xffd890), lampAmber = new T.Color(0xf2a94e);

    function afterDraw() {
      if (!running()) return;
      var needsAnim = !reduce || !!meteor || Math.abs(camTarget - camAngle) > 0.001 || Math.abs(tiltTarget - camTilt) > 0.01;
      if (!needsAnim) return;
      if (isSoftwareGl) {
        setTimeout(kick, 80);
      } else {
        kick();
      }
    }

    function frame() {
      queued = false;
      if (!running()) return;

      var t = clock.getElapsedTime();
      var dt = Math.min(Math.max(t - last, 0.001), 0.05);
      last = t;
      var tm = reduce ? 0 : t;

      // Frame-rate independent exponential camera damping
      var damp = 1.0 - Math.exp(-7.5 * dt);
      camAngle += (camTarget - camAngle) * damp;
      camTilt += (tiltTarget - camTilt) * damp;
      placeCamera();

      skyU.uTime.value = tm;
      seaU.uTime.value = tm;
      beamMat.uniforms.uTime.value = tm;

      var up = mode !== 'down';
      if (up && !reduce) {
        sweep += (mode === 'warn' ? 0.82 : 0.48) * dt;
      }
      beamGroup.rotation.y = sweep;
      opticGroup.rotation.y = sweep;
      seaU.uBeamDir.value.set(Math.cos(sweep), -Math.sin(sweep));

      var lamp = !up
        ? 0
        : (mode === 'warn'
            ? (0.52 + 0.48 * Math.abs(Math.sin(t * 6.2)) * (Math.sin(t * 1.4) > -0.25 ? 1 : 0.35))
            : (0.88 + 0.12 * Math.sin(t * 2.1)));
      lampCol.copy(mode === 'warn' ? lampAmber : lampWarm);

      glassMat.emissive.copy(lampCol);
      glassMat.emissiveIntensity = up ? (0.22 + lamp * 1.35) : 0.03;
      coreMat.color.copy(lampCol).multiplyScalar(up ? (1.1 + lamp * 1.9) : 0.08);
      lampLight.color.copy(lampCol);
      lampLight.intensity = up ? (lamp * 2.4) : 0.0;
      lampGlow.material.color.copy(lampCol);
      lampGlow.material.opacity = up ? (0.42 + lamp * 0.48) : 0.0;
      winGlowMat.emissiveIntensity = up ? 0.85 : 0.10;
      sconceMat.color.setHex(up ? 0xffd28a : 0x2a241b);

      beamMat.uniforms.uStrength.value = up ? lamp : 0;
      beamMat.uniforms.uColor.value.copy(lampCol);
      seaU.uBeam.value = up ? lamp : 0;
      seaU.uBeamCol.value.copy(lampCol);
      skyU.uDark.value = up ? 0 : 1;
      seaU.uDark.value = up ? 0 : 1;
      coastU.uDark.value = up ? 0 : 1;

      lampWorld.set(0, 8.56 + tower.position.y, 0);
      seaU.uLP.value[0].copy(lampWorld);
      seaU.uLC.value[0].set(lampCol.r, lampCol.g, lampCol.b).multiplyScalar(lamp * 1.45);

      // Buoy wave heave & slope pitching synced with ocean shader swell
      for (var bi = 0; bi < buoys.length; bi++) {
        var b = buoys[bi];
        var ud = b.userData;
        var sw = swellAt(ud.baseX, ud.baseZ, tm);
        b.position.y = sw.y - 0.06;
        b.rotation.z = -sw.dx * 0.85 + Math.sin(tm * 0.9 + ud.phase) * 0.035;
        b.rotation.x = sw.dz * 0.85 + Math.cos(tm * 0.78 + ud.phase) * 0.03;

        var s = ud.state;
        var pulse = s === 'off'
          ? (0.28 + 0.12 * Math.sin(t * 1.4 + ud.phase))
          : s === 'ok'
            ? (0.86 + 0.14 * Math.sin(t * 1.9 + ud.phase))
            : (0.35 + 0.65 * Math.abs(Math.sin(t * (s === 'down' ? 4.2 : 2.6) + ud.phase)));
        if (b === hovered) pulse = Math.max(pulse, 1.38);

        ud.bulbMat.color.copy(ud.color).multiplyScalar(0.55 + pulse * 1.65);
        ud.glow.intensity = 0.55 * pulse;
        ud.halo.material.opacity = Math.min(0.92, 0.25 + pulse * 0.55);

        vScratch.set(0, 1.84, 0);
        b.localToWorld(vScratch);
        seaU.uLP.value[ud.idx].copy(vScratch);
        seaU.uLC.value[ud.idx].set(ud.color.r, ud.color.g, ud.color.b).multiplyScalar(pulse * 0.95);
      }

      // Slow distant merchant vessel crossing every ~3 minutes
      ship.position.x = -155 + ((tm * 1.45 + 112) % 310);
      ship.position.y = Math.sin(tm * 0.8) * 0.08;
      ship.rotation.z = Math.sin(tm * 0.65) * 0.015;
      mastTop.material.opacity = 0.55 + 0.45 * (Math.sin(t * 2.9) > 0.55 ? 1 : 0.35);

      // Shooting star
      if (!reduce && t > nextMeteor && !meteor) launch(t);
      if (meteor) {
        var k = (t - meteor.t0) / meteor.dur;
        if (k >= 1) {
          meteor = null;
          skyU.uMA.value = 0;
        } else {
          var travel = 0.42 * k;
          meteorHead.copy(meteor.start).addScaledVector(meteor.dir, travel).normalize();
          meteorTail.copy(meteor.start).addScaledVector(meteor.dir, Math.max(0, travel - meteor.len * Math.min(1, k * 2.4))).normalize();
          skyU.uMH.value.copy(meteorHead);
          skyU.uMT.value.copy(meteorTail);
          skyU.uMA.value = Math.sin(Math.PI * Math.min(1, k * 1.15)) * 1.15;
        }
      }

      placeTags();
      if (hovered && tip) {
        vScratch.set(0, 2.38, 0);
        hovered.localToWorld(vScratch);
        vScratch.project(camera);
        tip.style.left = ((vScratch.x + 1) * 0.5 * host.clientWidth) + 'px';
        tip.style.top = ((1 - vScratch.y) * 0.5 * host.clientHeight) + 'px';
      }

      // Pass 1: linear HDR scene -> multisampled target
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      // Pass 2: Beuk printed-plate post-pass (optical bloom + ACES filmic + rag paper tooth) -> screen
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCam);

      afterDraw();
    }

    if (window.IntersectionObserver) {
      new IntersectionObserver(function (es) {
        onScreen = es[es.length - 1].isIntersecting;
        kick();
      }).observe(host);
    }
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { poll(); kick(); }
    });
    if (reduce && meteorBtn) meteorBtn.hidden = true;

    nextLook = Date.now() + POLL_MS;
    applyMode();
    poll();
    kick();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
