/* =====================================================================
   MIKDYAD — этап 1.1
   1) один стих на экран: скролл живёт только внутри стиха
   2) у каждого стиха своё лицо (сид из текста); названий и дат нет
   3) свет появляется при касании; шум и резкие углы — часть поля
   4) клик — цветное вторжение: картинка генерируется на месте
   5) переключение — кнопка-затвор «дальше» (и стрелки ← →)
   ===================================================================== */
(function () {
  'use strict';

  var POEMS = window.POEMS || [];
  var stage = document.getElementById('stage');
  var canvas = document.getElementById('field');
  var burstCanvas = document.getElementById('burst');
  var nextBtn = document.getElementById('next');
  var counterEl = document.getElementById('counter');
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var soundBtn = document.getElementById('sound');

  /* Аудио. В одностраничной сборке эти пути заменяются на data:URI. */
  var AUDIO_THEME_URL = 'audio/theme.mp3';
  var AUDIO_REV_URL = 'audio/reverse.mp3';

  function now() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  /* ------------------------------------------------------------------
     1. Сид из текста
     ------------------------------------------------------------------ */
  function hash(text) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function lerp(a, b, k) { return a + (b - a) * k; }

  /* Шесть жёстких пластин: 3 «плиты», 2 «полосы», 1 «осколок».
     Координаты центра — в долях экрана, размеры — в единицах высоты. */
  function makeSlabs(r) {
    var slabs = [], i, ang, vertical;
    for (i = 0; i < 3; i++) {
      ang = (r() - 0.5) * 1.7;
      if (r() < 0.35) ang += Math.PI / 2;
      slabs.push({
        ux: r(), uy: r(),
        hw: 0.06 + r() * 0.38, hh: 0.04 + r() * 0.30,
        ang: ang,
        h: (r() < 0.5 ? -1 : 1) * (0.05 + r() * 0.11),
        rim: 0.25 + r() * 0.8,
        dark: r() < 0.3 ? 0.25 + r() * 0.35 : 0
      });
    }
    for (i = 0; i < 2; i++) {
      vertical = r() < 0.35;
      slabs.push({
        ux: 0.35 + r() * 0.3, uy: 0.35 + r() * 0.3,
        hw: vertical ? 0.008 + r() * 0.022 : 1.2 + r() * 0.5,
        hh: vertical ? 0.7 + r() * 0.5 : 0.008 + r() * 0.028,
        ang: (r() - 0.5) * 0.05,
        h: 0,
        rim: 0.1 + r() * 0.25,
        dark: 0.55 + r() * 0.4
      });
    }
    slabs.push({
      ux: 0.08 + r() * 0.84, uy: 0.08 + r() * 0.84,
      hw: 0.03 + r() * 0.10, hh: 0.02 + r() * 0.08,
      ang: (r() - 0.5) * 2.4,
      h: (r() < 0.5 ? -1 : 1) * 0.12,
      rim: 0.6 + r() * 0.6,
      dark: 0
    });
    return slabs;
  }

  function makeFace(text) {
    var r = rng(hash(text || ''));
    return {
      scale: 0.9 + r() * 1.5,
      dark: 0.18 + r() * 0.45,
      ang: r() * 6.283185,
      salt: [r(), r()],
      slabs: makeSlabs(r)
    };
  }

  function cloneFace(f) {
    var s = f.slabs.map(function (x) {
      return { ux: x.ux, uy: x.uy, hw: x.hw, hh: x.hh, ang: x.ang, h: x.h, rim: x.rim, dark: x.dark };
    });
    return { scale: f.scale, dark: f.dark, ang: f.ang, salt: f.salt.slice(), slabs: s };
  }

  function skin(a, b, k) {
    a.scale = lerp(a.scale, b.scale, k);
    a.dark = lerp(a.dark, b.dark, k);
    var d = b.ang - a.ang;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    a.ang += d * k;
    a.salt[0] = lerp(a.salt[0], b.salt[0], k);
    a.salt[1] = lerp(a.salt[1], b.salt[1], k);
    var i, s, t;
    for (i = 0; i < a.slabs.length; i++) {
      s = a.slabs[i]; t = b.slabs[i];
      s.ux = lerp(s.ux, t.ux, k);
      s.uy = lerp(s.uy, t.uy, k);
      s.hw = lerp(s.hw, t.hw, k);
      s.hh = lerp(s.hh, t.hh, k);
      s.ang = lerp(s.ang, t.ang, k);
      s.h = lerp(s.h, t.h, k);
      s.rim = lerp(s.rim, t.rim, k);
      s.dark = lerp(s.dark, t.dark, k);
    }
  }

  var idx = 0;
  var faces = POEMS.map(function (p) { return makeFace(p.text || ''); });
  var cur = faces[0] ? cloneFace(faces[0])
    : { scale: 1.4, dark: 0.4, ang: 0.6, salt: [0.3, 0.7], slabs: makeSlabs(rng(7)) };
  var target = faces[0] || cur;

  /* ---- 2b. Порядок: случайный на сессию, без повторов до конца круга ---- */
  var SESSION_KEY = 'mikdyad.v12.session';
  var order = [];
  var pos = 0;

  function shuffleArray(arr, avoidFirst) {
    var i, j, t;
    for (i = arr.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    if (arr.length > 1 && arr[0] === avoidFirst) {
      j = 1 + Math.floor(Math.random() * (arr.length - 1));
      t = arr[0]; arr[0] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function freshOrder(avoidFirst) {
    var arr = [], i;
    for (i = 0; i < POEMS.length; i++) arr.push(i);
    order = shuffleArray(arr, avoidFirst);
  }

  function saveSession() {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        n: POEMS.length, order: order, pos: pos
      }));
    } catch (e) {}
  }

  function loadSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return false;
      var st = JSON.parse(raw);
      if (!st || st.n !== POEMS.length || !Array.isArray(st.order) ||
          st.order.length !== POEMS.length) return false;
      var seen = {}, i, v;
      for (i = 0; i < st.order.length; i++) {
        v = st.order[i];
        if (typeof v !== 'number' || v < 0 || v >= POEMS.length || seen[v]) return false;
        seen[v] = 1;
      }
      order = st.order;
      pos = Math.max(0, Math.min(POEMS.length - 1, st.pos | 0));
      return true;
    } catch (e) { return false; }
  }

  /* ------------------------------------------------------------------
     2. Один стих на экран: секция заполняет окно, скролл — внутри неё
     ------------------------------------------------------------------ */
  var io = null;

  function observeStanzas(root) {
    var items = [].slice.call(root.querySelectorAll('.stanza'));
    if (!('IntersectionObserver' in window) || reduce) {
      items.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    if (io) io.disconnect();
    io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });
    items.forEach(function (el) { io.observe(el); });
  }

  function buildPoem(i) {
    var p = POEMS[i] || { text: '' };
    while (stage.firstChild) stage.removeChild(stage.firstChild);

    var sec = document.createElement('section');
    sec.className = 'poem';
    sec.setAttribute('aria-label', 'Стих ' + (i + 1) + ' из ' + POEMS.length);

    var scroll = document.createElement('div');
    scroll.className = 'poem__scroll';
    scroll.tabIndex = 0;

    var art = document.createElement('article');
    art.className = 'poem__body';

    var chunks = String(p.text || '').replace(/\r/g, '').split(/\n[ \t]*\n/);
    chunks.forEach(function (chunk) {
      var el = document.createElement('p');
      el.className = 'stanza';
      el.textContent = chunk.replace(/\s+$/, '');
      art.appendChild(el);
    });

    scroll.appendChild(art);
    sec.appendChild(scroll);
    stage.appendChild(sec);
    scroll.scrollTop = 0;
    observeStanzas(art);

    scrawlText = String(p.text || '');
    drawScrawl(scrawlText);
    if (scrawlCanvas) {
      scrawlCanvas.classList.remove('on');
      void scrawlCanvas.offsetWidth;
      scrawlCanvas.classList.add('on');
    }
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function updateCounter() {
    if (counterEl) counterEl.textContent = pad2(pos + 1) + ' / ' + pad2(POEMS.length);
  }

  function showPoem(n) {
    if (!POEMS.length) return;
    idx = ((n % POEMS.length) + POEMS.length) % POEMS.length;
    buildPoem(idx);
    target = faces[idx];
    updateCounter();
    if (reduce && gl) { cur = cloneFace(target); draw(); }
  }

  /* ------------------------------------------------------------------
     3. Поле: монохром, слоистая эрозия, шлифовка, жёсткие пластины,
        чёрные полосы, зерно. Металл здесь — оттиск, а не хром.
     ------------------------------------------------------------------ */
  var VERT = [
    'attribute vec2 aPos;',
    'void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');

  var FRAG = [
    'precision highp float;',
    '',
    'uniform vec2  uRes;',
    'uniform float uTime;',
    'uniform vec2  uPtr;',
    'uniform float uPtrLight;',
    'uniform float uScale;',
    'uniform float uDark;',
    'uniform float uAngle;',
    'uniform vec2  uSalt;',
    'uniform vec4  uSlabA[6];',
    'uniform vec4  uSlabB[6];',
    '',
    'float h21(vec2 p){',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    'float vn(vec2 p){',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = h21(i);',
    '  float b = h21(i + vec2(1.0, 0.0));',
    '  float c = h21(i + vec2(0.0, 1.0));',
    '  float d = h21(i + vec2(1.0, 1.0));',
    '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
    '}',
    'float fbm(vec2 p){',
    '  float s = 0.0;',
    '  float a = 0.5;',
    '  for (int i = 0; i < 4; i++){',
    '    s += a * vn(p);',
    '    p = p * 2.03 + 7.7;',
    '    a *= 0.5;',
    '  }',
    '  return s;',
    '}',
    'float ridge(vec2 p){',
    '  float s = 0.0;',
    '  float a = 0.5;',
    '  for (int i = 0; i < 3; i++){',
    '    float n = vn(p);',
    '    s += a * (1.0 - abs(n * 2.0 - 1.0));',
    '    p = p * 2.11 + vec2(3.7, 1.9);',
    '    a *= 0.5;',
    '  }',
    '  return s;',
    '}',
    'float base(vec2 uv){',
    '  float ar = uRes.x / max(uRes.y, 1.0);',
    '  vec2 p = (uv - 0.5) * vec2(ar, 1.0) * (1.6 + uScale * 1.7);',
    '  float c = cos(uAngle), s = sin(uAngle);',
    '  p = mat2(c, -s, s, c) * p;',
    '  float t = uTime * 0.022;',
    '  vec2 w = vec2(',
    '    fbm(p * 0.85 + vec2(uSalt.x * 9.0, t)),',
    '    fbm(p * 0.85 + vec2(5.2 + uSalt.y * 7.0, -t))',
    '  );',
    '  p += (w - 0.5) * 2.1;',
    '  float strata = ridge(vec2(p.x * 0.62, p.y * 2.0));',
    '  float body   = fbm(p * 1.75);',
    '  float brush  = vn(vec2(p.x * 30.0, p.y * 0.85));',
    '  return strata * 0.60 + body * 0.40 + brush * 0.16;',
    '}',
    'float slabH(vec2 uv){',
    '  vec2 q0 = (uv - 0.5) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);',
    '  float s = 0.0;',
    '  for (int i = 0; i < 6; i++) {',
    '    vec2 c = uSlabA[i].xy;',
    '    vec2 b = uSlabA[i].zw;',
    '    float a = uSlabB[i].x;',
    '    float ca = cos(a), sa = sin(a);',
    '    vec2 p = mat2(ca, -sa, sa, ca) * (q0 - c);',
    '    vec2 d = abs(p) - b;',
    '    float sd = max(d.x, d.y);',
    '    s += (1.0 - smoothstep(0.0, 0.0025, sd)) * uSlabB[i].y;',
    '  }',
    '  return s;',
    '}',
    'float H(vec2 uv){',
    '  float h = base(uv) + slabH(uv);',
    '  vec2 q = (uv - uPtr) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);',
    '  h += uPtrLight * 0.42 * exp(-dot(q, q) * 34.0);',
    '  return h;',
    '}',
    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  float ar = uRes.x / max(uRes.y, 1.0);',
    '  float e = 0.0022;',
    '  float h  = H(uv);',
    '  float hx = H(uv + vec2(e, 0.0));',
    '  float hy = H(uv + vec2(0.0, e));',
    '  vec3 n = normalize(vec3(-(hx - h) * 34.0, -(hy - h) * 34.0, 1.0));',
    '  vec3 L = normalize(vec3(-0.42, 0.55, 0.72));',
    '  float diff = max(dot(n, L), 0.0);',
    '  vec3 Hv = normalize(L + vec3(0.0, 0.0, 1.0));',
    '  float nh = max(dot(n, Hv), 0.0);',
    '  float spec  = pow(nh, 42.0) * 1.55;',
    '  float gloss = pow(nh, 5.0) * 0.22;',
    '  float streak = vn(vec2(uv.x * uScale * 46.0, uv.y * 2.4));',
    '  float aniso = 0.55 + 0.9 * streak;',
    '  vec2 qp = (uv - uPtr) * vec2(ar, 1.0);',
    '  float touch = exp(-dot(qp, qp) * 22.0) * uPtrLight;',
    '  vec2 q0 = (uv - 0.5) * vec2(ar, 1.0);',
    '  float rim = 0.0;',
    '  float darkMask = 0.0;',
    '  for (int i = 0; i < 6; i++) {',
    '    vec2 c = uSlabA[i].xy;',
    '    vec2 b = uSlabA[i].zw;',
    '    float a = uSlabB[i].x;',
    '    float ca = cos(a), sa = sin(a);',
    '    vec2 p = mat2(ca, -sa, sa, ca) * (q0 - c);',
    '    vec2 d = abs(p) - b;',
    '    float sd = max(d.x, d.y);',
    '    rim += (1.0 - smoothstep(0.0, 0.004, abs(sd))) * uSlabB[i].z;',
    '    float inside = 1.0 - smoothstep(0.0, 0.0025, sd);',
    '    darkMask = max(darkMask, inside * uSlabB[i].w);',
    '  }',
    '  float lum = 0.024;',
    '  lum += diff * 0.26;',
    '  lum += spec * aniso * (0.75 + touch * 1.6);',
    '  lum += gloss * aniso;',
    '  lum += rim * 0.42 * (0.35 + 0.65 * aniso);',
    '  lum += touch * 0.10 * (0.4 + diff);',
    '  lum *= (1.0 - uDark * 0.55);',
    '  lum *= (1.0 - darkMask * 0.94);',
    '  lum = max(lum, 0.012);',
    '  float g  = h21(gl_FragCoord.xy * 0.85 + vec2(1.3, 4.1) + uSalt * 31.0);',
    '  float g2 = h21(floor(gl_FragCoord.xy * 0.33) + uSalt * 17.0);',
    '  lum += (g - 0.5) * 0.075;',
    '  lum += (g2 - 0.5) * 0.05;',
    '  float v = smoothstep(1.15, 0.20, length((uv - 0.5) * vec2(1.12, 1.0)));',
    '  lum *= mix(0.35, 1.0, v);',
    '  lum = clamp(lum, 0.0, 1.0);',
    '  lum = pow(lum, 0.94);',
    '  vec3 col = vec3(lum * 0.985, lum * 0.992, lum * 1.0);',
    '  col += vec3(0.004, 0.002, -0.002) * (lum * lum);',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  var gl = null, prog = null, U = {}, raf = 0;
  var ptr = { x: 0.5, y: 0.6 };
  var ptrLight = 0;
  var t0 = now();
  var quality = 1;          // адаптивное качество поля
  var lastQ = 0;
  var dtSmooth = 16;
  var lastFrameT = now();
  var burstOn = false;      // пока идёт вторжение, поле не перерисовываем
  var slabA = new Float32Array(24);
  var slabB = new Float32Array(24);

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('[field] shader:', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function initGL() {
    try {
      gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'default' })
        || canvas.getContext('experimental-webgl');
    } catch (e) { gl = null; }
    if (!gl) return false;

    var vs = compile(gl.VERTEX_SHADER, VERT);
    var fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;

    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('[field] link:', gl.getProgramInfoLog(prog));
      return false;
    }
    gl.useProgram(prog);

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    ['uRes', 'uTime', 'uPtr', 'uPtrLight', 'uScale', 'uDark', 'uAngle', 'uSalt', 'uSlabA', 'uSlabB']
      .forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });

    return true;
  }

  function resize() {
    if (!gl) return;
    var w = window.innerWidth || 1;
    var h = window.innerHeight || 1;
    var q = Math.min(window.devicePixelRatio || 1, 1.5);
    var W = Math.round(w * q * quality);
    var H = Math.round(h * q * quality);
    var maxPx = 900 * 1000;
    if (W * H > maxPx) {
      var k = Math.sqrt(maxPx / (W * H));
      W = Math.round(W * k);
      H = Math.round(H * k);
    }
    canvas.width = W;
    canvas.height = H;
    gl.viewport(0, 0, W, H);
    draw();
  }

  function fillSlabs() {
    var ar = canvas.width / Math.max(canvas.height, 1);
    for (var i = 0; i < 6; i++) {
      var s = cur.slabs[i];
      var o = i * 4;
      slabA[o + 0] = (s.ux - 0.5) * ar;
      slabA[o + 1] = s.uy - 0.5;
      slabA[o + 2] = s.hw;
      slabA[o + 3] = s.hh;
      slabB[o + 0] = s.ang;
      slabB[o + 1] = s.h;
      slabB[o + 2] = s.rim;
      slabB[o + 3] = s.dark;
    }
  }

  function draw() {
    if (!gl || !prog) return;
    fillSlabs();
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uTime, (now() - t0) / 1000);
    gl.uniform2f(U.uPtr, ptr.x, ptr.y);
    gl.uniform1f(U.uPtrLight, ptrLight);
    gl.uniform1f(U.uScale, cur.scale);
    gl.uniform1f(U.uDark, cur.dark);
    gl.uniform1f(U.uAngle, cur.ang);
    gl.uniform2f(U.uSalt, cur.salt[0], cur.salt[1]);
    gl.uniform4fv(U.uSlabA, slabA);
    gl.uniform4fv(U.uSlabB, slabB);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ------------------------------------------------------------------
     4. Свет только при касании
     ------------------------------------------------------------------ */
  function movePointer(x, y) {
    ptr.x = Math.min(1, Math.max(0, x / (window.innerWidth || 1)));
    ptr.y = 1 - Math.min(1, Math.max(0, y / (window.innerHeight || 1)));
    ptrLight = 1;
  }
  window.addEventListener('pointermove', function (e) { movePointer(e.clientX, e.clientY); }, { passive: true });
  window.addEventListener('pointerdown', function (e) { movePointer(e.clientX, e.clientY); }, { passive: true });
  window.addEventListener('touchmove', function (e) {
    if (e.touches && e.touches[0]) movePointer(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });

  /* ------------------------------------------------------------------
     4b. Скрайб: мотивы с картин — летящая рука, схемы, рваные формы,
         редкие цветные акценты. Слой лежит между полем и текстом.
     ------------------------------------------------------------------ */
  var scrawlCanvas = document.getElementById('scrawl');
  var scrawlCtx = scrawlCanvas ? scrawlCanvas.getContext('2d') : null;
  var scrawlPar = { x: 0, y: 0 };
  var scrawlText = '';
  var ACCENTS = ['#c8983f', '#cf3d5e', '#8fe04a', '#62c6d2', '#a86bdb', '#e0493a'];

  function drawScrawlWord(g, r, x0, y0, span, h, color, alpha, lw) {
    g.save();
    g.strokeStyle = color;
    g.globalAlpha = alpha;
    g.lineWidth = lw;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    var x = x0;
    while (x < x0 + span) {
      var cwd = h * (0.35 + r() * 0.5);
      var chh = h * (0.5 + r() * 0.7);
      g.beginPath();
      g.moveTo(x, y0);
      g.bezierCurveTo(x + cwd * 0.25, y0 - chh, x + cwd * 0.55, y0 - chh * 0.8, x + cwd, y0 - (r() - 0.5) * h * 0.3);
      g.quadraticCurveTo(x + cwd * 1.28, y0 + chh * 0.35, x + cwd * 0.55, y0 + chh * 0.1);
      g.quadraticCurveTo(x + cwd * 0.15, y0, x, y0);
      g.stroke();
      x += cwd * (0.85 + r() * 0.55) + (r() < 0.07 ? h * 0.9 : 0);
    }
    g.restore();
  }

  function drawDiagram(g, r, cx, cy, w, h, rot, color, alpha) {
    g.save();
    g.translate(cx, cy);
    g.rotate(rot);
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = 1;
    g.strokeRect(-w / 2, -h / 2, w, h);
    var cols = 2 + Math.floor(r() * 3), rows = 2 + Math.floor(r() * 3), i;
    for (i = 1; i < cols; i++) {
      g.beginPath(); g.moveTo(-w / 2 + w * i / cols, -h / 2); g.lineTo(-w / 2 + w * i / cols, h / 2); g.stroke();
    }
    for (i = 1; i < rows; i++) {
      g.beginPath(); g.moveTo(-w / 2, -h / 2 + h * i / rows); g.lineTo(w / 2, -h / 2 + h * i / rows); g.stroke();
    }
    g.fillStyle = color;
    g.globalAlpha = Math.min(1, alpha * 1.4);
    g.font = Math.max(9, Math.round(h * 0.22)) + 'px "Plex Mono", monospace';
    var glyphs = '0123456789+=-/<>AXZ?';
    var str = '';
    var n = 1 + Math.floor(r() * 4);
    for (i = 0; i < n; i++) str += glyphs[Math.floor(r() * glyphs.length)];
    g.fillText(str, -w / 2 + 4, h / 2 - 5);
    g.restore();
  }

  function drawShard(g, r, cx, cy, size, fillStyle) {
    var n = 10 + Math.floor(r() * 8), i, a, rr, px, py;
    g.beginPath();
    for (i = 0; i < n; i++) {
      a = (i / n) * Math.PI * 2;
      rr = size * (0.55 + r() * 0.7);
      px = cx + Math.cos(a) * rr * 1.25;
      py = cy + Math.sin(a) * rr;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
    g.fillStyle = fillStyle;
    g.fill();
  }

  function drawLoops(g, r, cx, cy, rad, color, alpha) {
    g.save();
    g.strokeStyle = color;
    g.globalAlpha = alpha;
    g.lineWidth = 1;
    var k = 2 + Math.floor(r() * 3), i, px, py;
    for (i = 0; i < k; i++) {
      g.beginPath();
      g.ellipse(cx + (r() - 0.5) * rad, cy + (r() - 0.5) * rad * 0.6,
        rad * (0.35 + r() * 0.6), rad * (0.3 + r() * 0.5), r() * 3.14, 0, 6.2832);
      g.stroke();
    }
    g.beginPath();
    for (i = 0; i < 220; i++) {
      var t = i / 220 * Math.PI * 5;
      var rr = rad * 0.05 + t * rad * 0.055;
      px = cx + Math.cos(t) * rr;
      py = cy + Math.sin(t) * rr * 0.7;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke();
    g.restore();
  }

  function drawSplatter(g, r, cx, cy, rad, color, alpha) {
    g.save();
    g.fillStyle = color;
    var n = 18 + Math.floor(r() * 26), i, a, d;
    for (i = 0; i < n; i++) {
      a = r() * 6.2832;
      d = Math.pow(r(), 1.6) * rad;
      g.globalAlpha = alpha * (0.4 + r() * 0.6);
      g.beginPath();
      g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7, 0.6 + r() * 1.9, 0, 6.2832);
      g.fill();
    }
    g.restore();
  }

  function drawSmear(g, r, x1, y1, x2, y2, w, color, alpha) {
    g.save();
    g.strokeStyle = color;
    g.globalAlpha = alpha;
    g.lineCap = 'butt';
    var mx = (x1 + x2) / 2 + (r() - 0.5) * w * 2.2;
    var my = (y1 + y2) / 2 + (r() - 0.5) * w * 1.4;
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(mx, my, x2, y2); g.stroke();
    g.globalAlpha = alpha * 0.6;
    g.lineWidth = w * 0.35;
    g.beginPath();
    g.moveTo(x1 + (r() - 0.5) * w, y1 + (r() - 0.5) * w);
    g.quadraticCurveTo(mx, my, x2, y2 + (r() - 0.5) * w);
    g.stroke();
    g.restore();
  }

  function drawScrawl(text) {
    if (!scrawlCanvas || !scrawlCtx) return;
    var W = window.innerWidth || 1200;
    var H = window.innerHeight || 800;
    var q = Math.min(window.devicePixelRatio || 1, 2);
    var cw = Math.round(W * q), ch = Math.round(H * q);
    var maxPx = 2200 * 1000;
    if (cw * ch > maxPx) {
      var k = Math.sqrt(maxPx / (cw * ch));
      cw = Math.round(cw * k); ch = Math.round(ch * k);
    }
    scrawlCanvas.width = cw;
    scrawlCanvas.height = ch;
    var g = scrawlCtx;
    g.setTransform(cw / W, 0, 0, ch / H, 0, 0);
    g.clearRect(0, 0, W, H);

    var r = rng(((hash(text || '') ^ 0x9e3779b9) >>> 0) || 1);
    var acc1 = ACCENTS[Math.floor(r() * ACCENTS.length)];
    var acc2 = ACCENTS[Math.floor(r() * ACCENTS.length)];
    var i, m = Math.min(W, H);

    /* мазки: уголь и мел */
    drawSmear(g, r, -W * 0.05, H * (0.16 + r() * 0.22), W * 1.05, H * (0.2 + r() * 0.3), H * 0.10, '#dfe3e6', 0.05);
    drawSmear(g, r, W * 0.1, H * (0.58 + r() * 0.25), W * 0.95, H * (0.52 + r() * 0.3), H * 0.07, '#c8cdd1', 0.045);

    /* рваные формы: светлая и цветная */
    drawShard(g, r, W * (0.14 + r() * 0.72), H * (0.14 + r() * 0.72), m * (0.16 + r() * 0.14), 'rgba(226,222,212,0.075)');
    drawShard(g, r, W * (0.18 + r() * 0.64), H * (0.18 + r() * 0.64), m * (0.09 + r() * 0.10), rgba(acc1, 0.14));

    /* схемы */
    for (i = 0; i < 3; i++) {
      drawDiagram(g, r, W * (0.08 + r() * 0.84), H * (0.08 + r() * 0.84),
        70 + r() * m * 0.15, 48 + r() * m * 0.11,
        (r() - 0.5) * 0.24, 'rgba(232,229,222,1)', 0.42);
    }

    /* рука: псевдо-письмо */
    var anchors = [
      [0.03, 0.17, 0.30], [0.60, 0.10, 0.36], [0.05, 0.55, 0.24],
      [0.66, 0.42, 0.30], [0.09, 0.87, 0.32], [0.56, 0.80, 0.33]
    ];
    for (i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      var isAccent = (i === 2 || i === 4);
      drawScrawlWord(g, r,
        W * (a[0] + (r() - 0.5) * 0.04),
        H * (a[1] + (r() - 0.5) * 0.04),
        W * a[2] * (0.8 + r() * 0.35),
        17 + r() * 22,
        isAccent ? (i === 2 ? acc1 : acc2) : '#e6e2d9',
        isAccent ? 0.78 : (0.42 + r() * 0.28),
        isAccent ? 2.2 : (1.1 + r() * 1.5));
    }

    /* петли и брызги */
    drawLoops(g, r, W * (0.12 + r() * 0.76), H * (0.18 + r() * 0.64), m * (0.06 + r() * 0.07), '#e4e1d9', 0.4);
    drawLoops(g, r, W * (0.1 + r() * 0.8), H * (0.2 + r() * 0.6), m * (0.04 + r() * 0.06), '#e4e1d9', 0.32);
    drawSplatter(g, r, W * (0.15 + r() * 0.7), H * (0.15 + r() * 0.7), m * (0.04 + r() * 0.05), acc1, 0.85);
    drawSplatter(g, r, W * (0.15 + r() * 0.7), H * (0.15 + r() * 0.7), m * (0.03 + r() * 0.04), '#e6e2d9', 0.6);
  }

  function loop() {
    var tnow = now();
    var dt = tnow - lastFrameT;
    lastFrameT = tnow;
    dtSmooth += (Math.min(dt, 220) - dtSmooth) * 0.05;
    if (dtSmooth > 42 && quality > 0.55 && (tnow - lastQ) > 1500) {
      quality *= 0.78;
      lastQ = tnow;
      resize();
    }

    ptrLight += (0.10 - ptrLight) * 0.012;
    skin(cur, target, 0.05);
    if (!burstOn) draw();
    if (scrawlCanvas) {
      var tx = (ptr.x - 0.5) * 16;
      var ty = (0.5 - ptr.y) * 11;
      scrawlPar.x += (tx - scrawlPar.x) * 0.05;
      scrawlPar.y += (ty - scrawlPar.y) * 0.05;
      scrawlCanvas.style.transform = 'translate3d(' + scrawlPar.x.toFixed(2) + 'px,' + scrawlPar.y.toFixed(2) + 'px,0)';
    }
    raf = requestAnimationFrame(loop);
  }

  /* ------------------------------------------------------------------
     5. Вторжение: цветные аналоговые картинки, генерируются на месте
     ------------------------------------------------------------------ */
  var PALETTES = [
    { sky: ['#0a0014', '#3d0b55', '#150020'], ground: '#05010b', a: '#ff2fa8', b: '#39f3ff', c: '#ffe14d' },
    { sky: ['#020a10', '#0d3c4f', '#01060a'], ground: '#010509', a: '#ff5a1f', b: '#00ffb3', c: '#ffef5e' },
    { sky: ['#100000', '#52001a', '#0a0000'], ground: '#060000', a: '#ff1744', b: '#00d0ff', c: '#ffe600' },
    { sky: ['#050014', '#2712a8', '#02010a'], ground: '#020010', a: '#ff00c8', b: '#00ffe1', c: '#fff04a' },
    { sky: ['#000d06', '#0a4a2e', '#000603'], ground: '#010402', a: '#9dff00', b: '#ff2bd6', c: '#ff6a00' }
  ];

  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function renderLandscape(g, W, H, r) {
    var P = PALETTES[Math.floor(r() * PALETTES.length)];
    var i, unit = Math.min(W, H);

    var sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, P.sky[0]);
    sky.addColorStop(0.55, P.sky[1]);
    sky.addColorStop(1, P.sky[2]);
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    var hy = H * (0.56 + r() * 0.20);

    for (i = 0; i < 90; i++) {
      g.fillStyle = rgba('#ffffff', 0.05 + r() * 0.30);
      g.fillRect(Math.floor(r() * W), Math.floor(r() * hy), 1, 1);
    }

    /* светило: 0 — шар, 1 — затмение, 2 — глаз */
    var ox = W * (0.22 + r() * 0.56);
    var oy = H * (0.16 + r() * 0.22);
    var orad = unit * (0.15 + r() * 0.16);
    var kind = Math.floor(r() * 3);

    var halo = g.createRadialGradient(ox, oy, orad * 0.2, ox, oy, orad * 3.2);
    halo.addColorStop(0, rgba(P.a, 0.9));
    halo.addColorStop(0.35, rgba(P.a, 0.3));
    halo.addColorStop(1, rgba(P.a, 0));
    g.fillStyle = halo;
    g.fillRect(ox - orad * 3.2, oy - orad * 3.2, orad * 6.4, orad * 6.4);

    if (kind === 0) {
      var sun = g.createRadialGradient(ox, oy, 0, ox, oy, orad);
      sun.addColorStop(0, '#ffffff');
      sun.addColorStop(0.5, P.c);
      sun.addColorStop(1, rgba(P.a, 0));
      g.fillStyle = sun;
      g.beginPath(); g.arc(ox, oy, orad, 0, 6.2832); g.fill();
    } else if (kind === 1) {
      g.fillStyle = P.c;
      g.beginPath(); g.arc(ox, oy, orad, 0, 6.2832); g.fill();
      g.fillStyle = '#05030a';
      g.beginPath(); g.arc(ox + orad * 0.26, oy - orad * 0.08, orad * 0.96, 0, 6.2832); g.fill();
    } else {
      g.save();
      g.translate(ox, oy);
      g.rotate((r() - 0.5) * 1.0);
      var ew = orad * 1.75, eh = orad * 0.9;
      g.fillStyle = '#efe8d8';
      g.beginPath(); g.ellipse(0, 0, ew, eh, 0, 0, 6.2832); g.fill();
      g.fillStyle = P.b;
      g.beginPath(); g.arc(0, 0, eh * 0.8, 0, 6.2832); g.fill();
      g.fillStyle = '#000000';
      g.beginPath(); g.arc(0, 0, eh * 0.36, 0, 6.2832); g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(eh * 0.2, -eh * 0.2, eh * 0.09, 0, 6.2832); g.fill();
      g.restore();
    }

    /* земля */
    g.fillStyle = P.ground;
    g.fillRect(0, hy, W, H - hy);

    /* перспективная сетка */
    var vx = W * (0.25 + r() * 0.5);
    g.save();
    g.beginPath(); g.rect(0, hy, W, H - hy); g.clip();
    g.strokeStyle = rgba(P.b, 0.5);
    g.lineWidth = 1;
    for (i = -14; i <= 14; i++) {
      g.beginPath();
      g.moveTo(vx, hy);
      g.lineTo(vx + i * W * 0.17, H);
      g.stroke();
    }
    for (i = 1; i <= 9; i++) {
      var yy = hy + (H - hy) * Math.pow(i / 9, 2.0);
      g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke();
    }
    g.restore();

    /* портал: дверь из света */
    if (r() < 0.78) {
      var dw = W * (0.07 + r() * 0.10);
      var dh = (H - hy) * (0.55 + r() * 0.45);
      var dx = W * (0.12 + r() * 0.76);
      var dtop = hy - dh;
      var beam = g.createLinearGradient(0, hy, 0, H);
      beam.addColorStop(0, rgba(P.c, 0.20));
      beam.addColorStop(1, rgba(P.c, 0));
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(dx - dw / 2, hy); g.lineTo(dx + dw / 2, hy);
      g.lineTo(dx + dw * 2.4, H); g.lineTo(dx - dw * 2.4, H);
      g.closePath(); g.fill();

      var dgr = g.createLinearGradient(0, dtop, 0, hy);
      dgr.addColorStop(0, '#ffffff');
      dgr.addColorStop(0.5, P.a);
      dgr.addColorStop(1, P.c);
      g.fillStyle = dgr;
      g.fillRect(dx - dw / 2, dtop, dw, dh);
      g.strokeStyle = '#000000';
      g.lineWidth = Math.max(1.5, dw * 0.07);
      g.strokeRect(dx - dw / 2, dtop, dw, dh);
    }

    /* фигура в капюшоне */
    if (r() < 0.72) {
      var fx = W * (0.18 + r() * 0.64);
      var fh = (H - hy) * (0.28 + r() * 0.30);
      var fw = fh * 0.16;
      g.fillStyle = '#000000';
      g.beginPath();
      g.moveTo(fx - fw * 0.9, hy);
      g.lineTo(fx - fw * 0.55, hy - fh * 0.62);
      g.lineTo(fx + fw * 0.55, hy - fh * 0.62);
      g.lineTo(fx + fw * 0.9, hy);
      g.closePath(); g.fill();
      g.beginPath();
      g.moveTo(fx, hy - fh);
      g.lineTo(fx + fw * 0.62, hy - fh * 0.55);
      g.lineTo(fx - fw * 0.62, hy - fh * 0.55);
      g.closePath(); g.fill();
      g.fillStyle = '#ffffff';
      g.fillRect(fx - fw * 0.30, hy - fh * 0.66, Math.max(1, fw * 0.22), Math.max(1, fw * 0.12));
      g.fillRect(fx + fw * 0.08, hy - fh * 0.66, Math.max(1, fw * 0.22), Math.max(1, fw * 0.12));
    }

    /* пики по краям */
    for (i = 0; i < 9; i++) {
      var tx = (r() < 0.5) ? r() * W * 0.3 : W - r() * W * 0.3;
      var th = (H - hy) * (0.5 + r() * 1.1);
      var tw = th * (0.09 + r() * 0.12);
      g.fillStyle = '#020203';
      g.beginPath();
      g.moveTo(tx, hy - th); g.lineTo(tx + tw, hy); g.lineTo(tx - tw, hy);
      g.closePath(); g.fill();
    }

    /* парящий треугольник */
    if (r() < 0.62) {
      var sx = W * (0.1 + r() * 0.8), sy = H * (0.08 + r() * 0.3);
      var ss = unit * (0.05 + r() * 0.08);
      var rot = r() * 6.28;
      g.strokeStyle = rgba(P.c, 0.92);
      g.lineWidth = Math.max(1, unit * 0.008);
      g.beginPath();
      for (i = 0; i < 3; i++) {
        var aa = rot + i * 2.094;
        var px = sx + Math.cos(aa) * ss, py = sy + Math.sin(aa) * ss;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath(); g.stroke();
    }

    /* резкие лучи через кадр */
    for (i = 0; i < 3; i++) {
      if (r() < 0.6) {
        g.strokeStyle = rgba(P.b, 0.55);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(r() * W, 0);
        g.lineTo(r() * W, H);
        g.stroke();
      }
    }

    /* мотив с картин: рука, схема, цветной прямоугольник */
    if (r() < 0.4) {
      g.save();
      g.translate(W * (0.15 + r() * 0.7), H * (0.15 + r() * 0.7));
      g.rotate((r() - 0.5) * 0.7);
      g.fillStyle = rgba([P.a, P.b, P.c][Math.floor(r() * 3)], 0.5);
      g.fillRect(-W * 0.1, -H * 0.16, W * (0.1 + r() * 0.18), H * (0.2 + r() * 0.3));
      g.restore();
    }
    if (r() < 0.65) {
      var nw = 1 + Math.floor(r() * 2), q1;
      for (q1 = 0; q1 < nw; q1++) {
        drawScrawlWord(g, r, W * (0.05 + r() * 0.45), H * (0.15 + r() * 0.7),
          W * (0.2 + r() * 0.4), H * (0.04 + r() * 0.05), '#f3efe6', 0.5, Math.max(1, W * 0.0016));
      }
    }
    if (r() < 0.5) {
      drawDiagram(g, r, W * (0.15 + r() * 0.7), H * (0.15 + r() * 0.7),
        W * 0.18, H * 0.2, (r() - 0.5) * 0.3, '#f3efe6', 0.5);
    }

    /* служебные надписи VHS */
    var fs = Math.max(9, Math.round(H * 0.042));
    g.font = 'bold ' + fs + 'px "Courier New", monospace';
    g.textBaseline = 'top';
    g.textAlign = 'left';
    g.fillStyle = 'rgba(235,240,240,0.92)';
    g.fillText('PLAY', 10, 8);
    var tw0 = g.measureText('PLAY').width;
    g.beginPath();
    g.moveTo(14 + tw0, 8 + fs * 0.14);
    g.lineTo(14 + tw0, 8 + fs * 0.86);
    g.lineTo(14 + tw0 + fs * 0.55, 8 + fs * 0.5);
    g.closePath();
    g.fill();
    g.textAlign = 'right';
    g.fillText('00:0' + Math.floor(r() * 10) + ':0' + Math.floor(r() * 10), W - 10, 8);
    g.textAlign = 'left';
    g.fillText('SP', 10, H - fs - 8);
    g.textAlign = 'right';
    g.fillText('0' + Math.floor(r() * 9 + 1), W - 10, H - fs - 8);
  }


  /* ------------------------------------------------------------------
     5b. Другие вторжения: лицо, шкаф со странной геометрией, взрыв,
         чёрный ящик, НЛО. Плюс общие надписи/мотивы для них.
     ------------------------------------------------------------------ */
  function overlays(g, W, H, r, P) {
    if (r() < 0.4) {
      g.save();
      g.translate(W * (0.15 + r() * 0.7), H * (0.15 + r() * 0.7));
      g.rotate((r() - 0.5) * 0.7);
      g.fillStyle = rgba([P.a, P.b, P.c][Math.floor(r() * 3)], 0.5);
      g.fillRect(-W * 0.1, -H * 0.16, W * (0.1 + r() * 0.18), H * (0.2 + r() * 0.3));
      g.restore();
    }
    if (r() < 0.65) {
      var nw = 1 + Math.floor(r() * 2), q1;
      for (q1 = 0; q1 < nw; q1++) {
        drawScrawlWord(g, r, W * (0.05 + r() * 0.45), H * (0.15 + r() * 0.7),
          W * (0.2 + r() * 0.4), H * (0.04 + r() * 0.05), '#f3efe6', 0.5, Math.max(1, W * 0.0016));
      }
    }
    if (r() < 0.5) {
      drawDiagram(g, r, W * (0.15 + r() * 0.7), H * (0.15 + r() * 0.7),
        W * 0.18, H * 0.2, (r() - 0.5) * 0.3, '#f3efe6', 0.5);
    }
    var fs = Math.max(9, Math.round(H * 0.042));
    g.font = 'bold ' + fs + 'px "Courier New", monospace';
    g.textBaseline = 'top';
    g.textAlign = 'left';
    g.fillStyle = 'rgba(235,240,240,0.92)';
    g.fillText('PLAY', 10, 8);
    var tw0 = g.measureText('PLAY').width;
    g.beginPath();
    g.moveTo(14 + tw0, 8 + fs * 0.14);
    g.lineTo(14 + tw0, 8 + fs * 0.86);
    g.lineTo(14 + tw0 + fs * 0.55, 8 + fs * 0.5);
    g.closePath();
    g.fill();
    g.textAlign = 'right';
    g.fillText('00:0' + Math.floor(r() * 10) + ':0' + Math.floor(r() * 10), W - 10, 8);
    g.textAlign = 'left';
    g.fillText('SP', 10, H - fs - 8);
    g.textAlign = 'right';
    g.fillText('0' + Math.floor(r() * 9 + 1), W - 10, H - fs - 8);
  }

  function renderFace(g, W, H, r, P) {
    var i;
    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, P.sky[0]);
    bg.addColorStop(0.55, P.sky[1]);
    bg.addColorStop(1, '#030208');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    var hx = W * (0.44 + r() * 0.12), hy0 = H * 0.44;
    var hg = g.createRadialGradient(hx, hy0, 10, hx, hy0, H * 0.8);
    hg.addColorStop(0, rgba(P.a, 0.5));
    hg.addColorStop(0.5, rgba(P.a, 0.12));
    hg.addColorStop(1, rgba(P.a, 0));
    g.fillStyle = hg;
    g.fillRect(0, 0, W, H);

    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (i = 0; i < 14; i++) {
      g.fillRect(0, Math.floor(r() * H), W, 1 + Math.floor(r() * 3));
    }

    var cx = W * (0.42 + r() * 0.16);
    var cy = H * (0.46 + r() * 0.08);
    var fw = Math.min(W, H) * (0.23 + r() * 0.07);
    var fh = fw * (1.22 + r() * 0.18);

    /* плечи и шея */
    g.fillStyle = '#06040c';
    g.beginPath();
    g.ellipse(cx, cy + fh * 1.55, fw * 2.1, fh * 0.9, 0, 0, 6.2832);
    g.fill();
    g.fillRect(cx - fw * 0.34, cy + fh * 0.7, fw * 0.68, fh * 0.7);

    /* голова */
    g.fillStyle = '#e6dccb';
    g.beginPath();
    g.ellipse(cx, cy, fw, fh, 0, 0, 6.2832);
    g.fill();

    var fsh = g.createRadialGradient(cx - fw * 0.35, cy - fh * 0.35, fw * 0.2, cx, cy, fh * 1.05);
    fsh.addColorStop(0, 'rgba(255,255,255,0.16)');
    fsh.addColorStop(0.55, 'rgba(0,0,0,0)');
    fsh.addColorStop(1, 'rgba(0,0,0,0.72)');
    g.fillStyle = fsh;
    g.beginPath(); g.ellipse(cx, cy, fw, fh, 0, 0, 6.2832); g.fill();

    /* глазницы */
    var ey = cy - fh * 0.2, exd = fw * 0.46;
    g.fillStyle = '#060409';
    g.beginPath(); g.ellipse(cx - exd, ey, fw * 0.32, fh * 0.19, -0.08, 0, 6.2832); g.fill();
    g.beginPath(); g.ellipse(cx + exd, ey, fw * 0.32, fh * 0.19, 0.08, 0, 6.2832); g.fill();

    /* точки зрачков */
    g.fillStyle = '#f6f2e6';
    g.beginPath(); g.arc(cx - exd + fw * 0.03, ey + fh * 0.02, fw * 0.045, 0, 6.2832); g.fill();
    g.beginPath(); g.arc(cx + exd - fw * 0.03, ey + fh * 0.02, fw * 0.045, 0, 6.2832); g.fill();
    g.fillStyle = '#000000';
    g.beginPath(); g.arc(cx - exd + fw * 0.03, ey + fh * 0.02, fw * 0.02, 0, 6.2832); g.fill();
    g.beginPath(); g.arc(cx + exd - fw * 0.03, ey + fh * 0.02, fw * 0.02, 0, 6.2832); g.fill();

    /* нос */
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.beginPath();
    g.moveTo(cx, ey + fh * 0.18);
    g.lineTo(cx - fw * 0.12, cy + fh * 0.12);
    g.lineTo(cx + fw * 0.12, cy + fh * 0.12);
    g.closePath(); g.fill();
    g.fillStyle = '#060409';
    g.beginPath(); g.ellipse(cx - fw * 0.08, cy + fh * 0.15, fw * 0.05, fh * 0.03, 0, 0, 6.2832); g.fill();
    g.beginPath(); g.ellipse(cx + fw * 0.08, cy + fh * 0.15, fw * 0.05, fh * 0.03, 0, 0, 6.2832); g.fill();

    /* улыбка */
    var my = cy + fh * 0.38;
    g.strokeStyle = '#14030a';
    g.lineWidth = Math.max(2, fh * 0.075);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - fw * 0.6, my - fh * 0.04);
    g.quadraticCurveTo(cx, my + fh * 0.42, cx + fw * 0.6, my - fh * 0.04);
    g.stroke();

    /* зубы */
    g.fillStyle = '#efe8da';
    var tw = fw * 0.105;
    for (i = -3; i <= 3; i++) {
      var px = cx + i * tw * 1.1;
      var yy = my + fh * 0.1 * (1 - Math.abs(i) / 4);
      g.fillRect(px - tw / 2, yy, tw * 0.86, fh * 0.075);
    }

    /* морщины */
    g.strokeStyle = 'rgba(20,10,18,0.4)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx - exd - fw * 0.38, ey - fh * 0.09);
    g.lineTo(cx - exd - fw * 0.2, ey - fh * 0.13);
    g.moveTo(cx + exd + fw * 0.38, ey - fh * 0.09);
    g.lineTo(cx + exd + fw * 0.2, ey - fh * 0.13);
    g.stroke();
  }

  function renderShelf(g, W, H, r, P) {
    var i, j;
    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, P.sky[0]);
    bg.addColorStop(0.6, P.sky[1]);
    bg.addColorStop(1, '#040208');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);

    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(0, H * 0.72, W, H * 0.28);
    g.strokeStyle = rgba(P.b, 0.25);
    g.lineWidth = 1;
    for (i = 0; i <= 12; i++) {
      g.beginPath();
      g.moveTo(W * i / 12, H * 0.72);
      g.lineTo(W * 0.5 + (i - 6) * W * 0.2, H);
      g.stroke();
    }

    var BOOKS = ['#a33b4e', '#c8983f', '#4e8a6b', '#3f6ea3', '#8e5cb0', '#d0c8b8', '#1c1c22', '#d3375e', '#6fbf73'];

    function shelfPanel(px, py, pw, ph, rot, rows) {
      g.save();
      g.translate(px, py);
      g.rotate(rot);
      g.fillStyle = 'rgba(6,5,10,0.82)';
      g.fillRect(0, 0, pw, ph);
      g.strokeStyle = rgba(P.c, 0.75);
      g.lineWidth = Math.max(1, pw * 0.008);
      g.strokeRect(0, 0, pw, ph);
      var rh = ph / rows;
      for (var a = 0; a < rows; a++) {
        g.strokeStyle = 'rgba(230,226,216,0.65)';
        g.lineWidth = Math.max(1, ph * 0.012);
        g.beginPath(); g.moveTo(0, (a + 1) * rh); g.lineTo(pw, (a + 1) * rh); g.stroke();
        var x = 2;
        while (x < pw - 2) {
          var bw = Math.max(2, pw * (0.015 + r() * 0.045));
          if (r() < 0.14) { x += bw * 2.2; continue; }
          var bh = rh * (0.45 + r() * 0.5);
          var lean = (r() < 0.2) ? (r() - 0.5) * 0.35 : 0;
          g.save();
          g.translate(x, (a + 1) * rh);
          g.rotate(lean);
          g.fillStyle = BOOKS[Math.floor(r() * BOOKS.length)];
          g.globalAlpha = 0.85;
          g.fillRect(0, -bh, bw, bh);
          g.globalAlpha = 0.35;
          g.fillStyle = '#ffffff';
          g.fillRect(0, -bh, bw, Math.max(1, bh * 0.05));
          g.restore();
          x += bw + 1.5;
        }
      }
      g.restore();
    }

    var pw = W * (0.46 + r() * 0.12), ph = H * (0.7 + r() * 0.18);
    shelfPanel(W * (-0.04 + r() * 0.1), H * (0.1 + r() * 0.1), pw, ph, (r() - 0.5) * 0.12, 3 + Math.floor(r() * 2));
    shelfPanel(W * (0.5 - r() * 0.12), H * (0.06 + r() * 0.12), pw * 0.9, ph * 0.92, (r() - 0.5) * 0.2, 3 + Math.floor(r() * 2));

    /* «невозможная» лестница-полка поперёк */
    g.save();
    g.translate(W * 0.5, H * 0.52);
    g.rotate((r() - 0.5) * 0.5);
    g.strokeStyle = rgba(P.b, 0.85);
    g.lineWidth = Math.max(2, W * 0.006);
    var stW = W * 0.34, stH = H * 0.26, n = 7;
    g.beginPath();
    for (i = 0; i <= n; i++) {
      var sx = -stW / 2 + stW * i / n;
      var sy = stH / 2 - stH * i / n;
      if (i === 0) g.moveTo(sx, sy);
      else { g.lineTo(sx, sy); g.lineTo(sx, sy + stH / n); }
    }
    g.stroke();
    g.restore();

    g.fillStyle = rgba(P.c, 0.9);
    g.fillRect(W * (0.1 + r() * 0.8), H * 0.04, 2, H * 0.1);
  }

  function renderBlast(g, W, H, r, P) {
    var i;
    g.fillStyle = '#040207';
    g.fillRect(0, 0, W, H);

    var cx = W * (0.38 + r() * 0.24), cy = H * (0.38 + r() * 0.24);
    var R = Math.min(W, H) * (0.42 + r() * 0.16);

    var halo = g.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 1.6);
    halo.addColorStop(0, '#ffffff');
    halo.addColorStop(0.22, P.c);
    halo.addColorStop(0.45, P.a);
    halo.addColorStop(0.8, rgba(P.a, 0.18));
    halo.addColorStop(1, rgba(P.a, 0));
    g.fillStyle = halo;
    g.fillRect(0, 0, W, H);

    for (var layer = 0; layer < 3; layer++) {
      var pts = 26 + Math.floor(r() * 16);
      var rr = R * (1.0 - layer * 0.24);
      g.beginPath();
      for (i = 0; i < pts * 2; i++) {
        var ang = i / (pts * 2) * 6.2832;
        var rad = rr * (i % 2 ? 0.66 : 1.0) * (0.8 + r() * 0.4);
        var px = cx + Math.cos(ang) * rad;
        var py = cy + Math.sin(ang) * rad * 0.92;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
      g.fillStyle = layer === 0 ? rgba(P.a, 0.85) : (layer === 1 ? rgba(P.c, 0.9) : 'rgba(255,255,255,0.95)');
      g.fill();
    }

    g.strokeStyle = rgba(P.c, 0.8);
    for (i = 0; i < 46; i++) {
      var a2 = r() * 6.2832;
      var r1 = R * (0.3 + r() * 0.5);
      var r2 = R * (1.1 + r() * 1.3);
      g.lineWidth = (i % 5 === 0) ? 2 : 1;
      g.beginPath();
      g.moveTo(cx + Math.cos(a2) * r1, cy + Math.sin(a2) * r1);
      g.lineTo(cx + Math.cos(a2) * r2, cy + Math.sin(a2) * r2);
      g.stroke();
    }

    for (i = 0; i < 150; i++) {
      var a3 = r() * 6.2832, d3 = R * (0.55 + r() * 1.5);
      g.fillStyle = r() < 0.5 ? rgba(P.b, 0.85) : rgba(P.c, 0.9);
      var s3 = 1 + r() * 3;
      g.fillRect(cx + Math.cos(a3) * d3, cy + Math.sin(a3) * d3, s3, s3);
    }

    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 1.5;
    for (i = 0; i < 3; i++) {
      g.beginPath();
      g.arc(cx, cy, R * (0.5 + i * 0.28 + r() * 0.08), 0, 6.2832);
      g.stroke();
    }
  }

  function renderBox(g, W, H, r, P) {
    var i;
    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, P.sky[0]);
    bg.addColorStop(0.6, P.sky[1]);
    bg.addColorStop(1, '#030207');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);

    for (i = 0; i < 70; i++) {
      g.fillStyle = rgba('#ffffff', 0.1 + r() * 0.4);
      g.fillRect(Math.floor(r() * W), Math.floor(r() * H * 0.62), 1, 1);
    }

    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(0, H * 0.68, W, H * 0.32);
    g.strokeStyle = rgba(P.b, 0.3);
    g.lineWidth = 1;
    for (i = -6; i <= 6; i++) {
      g.beginPath();
      g.moveTo(W * 0.5, H * 0.68);
      g.lineTo(W * 0.5 + i * W * 0.18, H);
      g.stroke();
    }
    for (i = 1; i < 6; i++) {
      var yy = H * 0.68 + H * 0.32 * Math.pow(i / 6, 2);
      g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke();
    }

    var cx = W * (0.44 + r() * 0.12), top = H * (0.14 + r() * 0.08), base = H * 0.68;
    var s = Math.min(W, H) * (0.2 + r() * 0.08);
    var hh = s * 0.6, hw = s * 0.72;

    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath();
    g.ellipse(cx, base + 4, hw * 1.05, hh * 0.35, 0, 0, 6.2832);
    g.fill();

    g.fillStyle = '#050409';
    g.beginPath();
    g.moveTo(cx, top);
    g.lineTo(cx + hw, top + hh);
    g.lineTo(cx, top + hh * 2);
    g.lineTo(cx - hw, top + hh);
    g.closePath(); g.fill();

    g.fillStyle = '#07060c';
    g.beginPath();
    g.moveTo(cx - hw, top + hh);
    g.lineTo(cx, top + hh * 2);
    g.lineTo(cx, base);
    g.lineTo(cx - hw, base - hh);
    g.closePath(); g.fill();

    g.fillStyle = '#040309';
    g.beginPath();
    g.moveTo(cx + hw, top + hh);
    g.lineTo(cx, top + hh * 2);
    g.lineTo(cx, base);
    g.lineTo(cx + hw, base - hh);
    g.closePath(); g.fill();

    g.strokeStyle = rgba(P.b, 0.55);
    g.lineWidth = Math.max(1, s * 0.012);
    g.beginPath();
    g.moveTo(cx, top); g.lineTo(cx + hw, top + hh); g.lineTo(cx + hw, base - hh);
    g.lineTo(cx, base); g.lineTo(cx - hw, base - hh); g.lineTo(cx - hw, top + hh);
    g.closePath(); g.stroke();
    g.beginPath();
    g.moveTo(cx - hw, top + hh); g.lineTo(cx, top + hh * 2); g.lineTo(cx + hw, top + hh);
    g.stroke();
    g.beginPath(); g.moveTo(cx, top + hh * 2); g.lineTo(cx, base); g.stroke();

    var glow = g.createRadialGradient(cx, base - s * 0.4, 4, cx, base - s * 0.4, s * 0.9);
    glow.addColorStop(0, rgba(P.c, 0.5));
    glow.addColorStop(1, rgba(P.c, 0));
    g.fillStyle = glow;
    g.fillRect(cx - s, base - s * 1.3, s * 2, s * 1.8);

    var slit = g.createLinearGradient(cx, top + hh, cx, base);
    slit.addColorStop(0, '#ffffff');
    slit.addColorStop(0.4, P.c);
    slit.addColorStop(1, rgba(P.a, 0.2));
    g.fillStyle = slit;
    g.fillRect(cx - s * 0.035, top + hh * 1.35, s * 0.07, base - (top + hh * 1.35) - hh * 0.4);
  }

  function renderUfo(g, W, H, r, P) {
    var i;
    var sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, P.sky[0]);
    sky.addColorStop(0.55, P.sky[1]);
    sky.addColorStop(1, P.sky[2]);
    g.fillStyle = sky; g.fillRect(0, 0, W, H);

    for (i = 0; i < 110; i++) {
      g.fillStyle = rgba('#ffffff', 0.06 + r() * 0.4);
      g.fillRect(Math.floor(r() * W), Math.floor(r() * H * 0.7), 1, 1);
    }

    var hy = H * (0.68 + r() * 0.12);
    g.fillStyle = '#030208';
    g.fillRect(0, hy, W, H - hy);
    g.strokeStyle = rgba(P.b, 0.28);
    g.lineWidth = 1;
    for (i = -6; i <= 6; i++) {
      g.beginPath(); g.moveTo(W * 0.5, hy); g.lineTo(W * 0.5 + i * W * 0.2, H); g.stroke();
    }

    var cx = W * (0.36 + r() * 0.28), cy = H * (0.2 + r() * 0.12);
    var rx = Math.min(W, H) * (0.24 + r() * 0.07), ry = rx * 0.28;

    var beam = g.createLinearGradient(0, cy, 0, H);
    beam.addColorStop(0, rgba(P.c, 0.45));
    beam.addColorStop(1, rgba(P.c, 0));
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(cx - rx * 0.35, cy);
    g.lineTo(cx + rx * 0.35, cy);
    g.lineTo(cx + rx * 1.2, H);
    g.lineTo(cx - rx * 1.2, H);
    g.closePath(); g.fill();

    g.fillStyle = '#0a0a12';
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 6.2832); g.fill();
    g.strokeStyle = rgba(P.a, 0.9);
    g.lineWidth = Math.max(1.5, rx * 0.02);
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 6.2832); g.stroke();

    g.fillStyle = 'rgba(210,225,225,0.25)';
    g.beginPath(); g.ellipse(cx, cy - ry * 0.25, rx * 0.34, ry * 0.95, 0, Math.PI, 0); g.fill();
    g.strokeStyle = rgba(P.b, 0.8);
    g.beginPath(); g.ellipse(cx, cy - ry * 0.25, rx * 0.34, ry * 0.95, 0, Math.PI, 0); g.stroke();

    for (i = -4; i <= 4; i++) {
      g.fillStyle = (i % 2 === 0) ? P.c : P.b;
      g.beginPath();
      g.arc(cx + i * rx * 0.19, cy + ry * 0.36, Math.max(1, rx * 0.035), 0, 6.2832);
      g.fill();
    }

    for (i = 0; i < 8; i++) {
      var tx = (r() < 0.5 ? r() * W * 0.3 : W - r() * W * 0.3);
      var th = (H - hy) * (0.4 + r() * 0.9);
      var tw2 = th * 0.12;
      g.fillStyle = '#010102';
      g.beginPath();
      g.moveTo(tx, hy - th); g.lineTo(tx + tw2, hy); g.lineTo(tx - tw2, hy);
      g.closePath(); g.fill();
    }
  }

  function renderScene(g, W, H, r) {
    var t = r();
    var kind;
    if (t < 0.55) kind = 'landscape';
    else if (t < 0.66) kind = 'face';
    else if (t < 0.76) kind = 'shelf';
    else if (t < 0.85) kind = 'blast';
    else if (t < 0.93) kind = 'box';
    else kind = 'ufo';

    if (kind === 'landscape') {
      renderLandscape(g, W, H, r);
    } else {
      var P = PALETTES[Math.floor(r() * PALETTES.length)];
      if (kind === 'face') renderFace(g, W, H, r, P);
      else if (kind === 'shelf') renderShelf(g, W, H, r, P);
      else if (kind === 'blast') renderBlast(g, W, H, r, P);
      else if (kind === 'box') renderBox(g, W, H, r, P);
      else renderUfo(g, W, H, r, P);
      overlays(g, W, H, r, P);
    }
    if (burstCanvas) burstCanvas.dataset.kind = kind;
  }

  function makeScan(W, H) {
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var x = c.getContext('2d');
    x.fillStyle = 'rgba(0,0,0,0.5)';
    for (var y = 0; y < H; y += 2) x.fillRect(0, y, W, 1);
    return c;
  }

  function makeVignette(W, H) {
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var x = c.getContext('2d');
    var g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.8);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.78)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    return c;
  }

  function makeNoise(size) {
    var c = document.createElement('canvas');
    c.width = size; c.height = size;
    var x = c.getContext('2d');
    var im = x.createImageData(size, size);
    var d = im.data;
    for (var i = 0; i < d.length; i += 4) {
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = Math.floor(Math.random() * 255);
    }
    x.putImageData(im, 0, 0);
    return c;
  }

  function channelOf(src, color) {
    var c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    var x = c.getContext('2d');
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    return c;
  }

  function drawBurstFrame(ctx, R, G, B, scan, vig, noisePat, W, H, t, r) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    /* полосы со сдвигами и хроматикой */
    ctx.globalCompositeOperation = 'lighter';
    var y = 0;
    var baseShift = 1.5 + 5.0 * Math.abs(Math.sin(t * 39.0 + 0.7));
    while (y < H) {
      var hh = Math.max(2, Math.round(H * (0.02 + r() * 0.10)));
      if (y + hh > H) hh = H - y;
      var roll = r();
      var tear = 0;
      if (roll < 0.16) tear = (r() - 0.5) * W * 0.34;
      else if (roll < 0.45) tear = (r() - 0.5) * W * 0.02;
      var s = baseShift + (roll < 0.16 ? r() * 9.0 : 0);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, y, W, hh); ctx.clip();
      ctx.drawImage(R, 0, y, W, hh, tear + s, y, W, hh);
      ctx.drawImage(G, 0, y, W, hh, tear, y, W, hh);
      ctx.drawImage(B, 0, y, W, hh, tear - s, y, W, hh);
      ctx.restore();
      y += hh;
    }

    /* бегущая полоса трекинга */
    var by = (((t * 1.9) + 0.1) % 1) * H;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = noisePat;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, by, W, 10); ctx.clip();
    ctx.translate(-((r() * 90) | 0), -((r() * 90) | 0));
    ctx.fillRect(0, by, W + 90, 10);
    ctx.restore();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(0, by, W, 1);

    /* зерно */
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = noisePat;
    ctx.save();
    ctx.translate(-((r() * 160) | 0), -((r() * 160) | 0));
    ctx.fillRect(0, 0, W + 160, H + 160);
    ctx.restore();
    ctx.globalAlpha = 1;

    /* скан-линии */
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(scan, 0, 0);

    /* негатив-вспышка */
    if (r() < 0.10) {
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
    }

    /* виньетка */
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(vig, 0, 0);

    /* стартовая белая вспышка */
    if (t < 0.05) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(0, 0, W, H);
    }
  }

  var burstRaf = 0;
  var burstHideT = 0;

  function burst(opts) {
    if (!burstCanvas || !burstCanvas.getContext) return;
    var ctx = burstCanvas.getContext('2d');
    if (!ctx) return;

    sfxBurst();

    if (opts && typeof opts.onMid === 'function') {
      setTimeout(opts.onMid, reduce ? 120 : 240);
    }

    var vw = window.innerWidth || 360;
    var vh = window.innerHeight || 640;
    var W, H;
    if (vw >= vh) { W = 420; H = Math.max(120, Math.round(W * vh / vw)); }
    else { H = 420; W = Math.max(120, Math.round(H * vw / vh)); }

    burstCanvas.width = W;
    burstCanvas.height = H;
    burstCanvas.classList.add('on');
    burstOn = true;
    if (burstRaf) { cancelAnimationFrame(burstRaf); burstRaf = 0; }
    clearTimeout(burstHideT);

    var seed = (Math.random() * 4294967296) >>> 0;
    var r = rng(seed);

    var scene = document.createElement('canvas');
    scene.width = W; scene.height = H;
    renderScene(scene.getContext('2d'), W, H, r);

    var scan = makeScan(W, H);
    var vig = makeVignette(W, H);

    if (reduce) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(scene, 0, 0);
      ctx.drawImage(scan, 0, 0);
      ctx.drawImage(vig, 0, 0);
      burstHideT = setTimeout(function () {
        burstCanvas.classList.remove('on');
        ctx.clearRect(0, 0, W, H);
        burstOn = false;
      }, 700);
      return;
    }

    var chR = channelOf(scene, '#ff0000');
    var chG = channelOf(scene, '#00ff00');
    var chB = channelOf(scene, '#0000ff');
    var noises = [makeNoise(160), makeNoise(160)];
    var noisePat = ctx.createPattern(noises[0], 'repeat');

    var start = 0;
    var frames = 0;
    var duration = 880;

    function frame(ts) {
      if (!start) start = ts;          // отсчёт от первого реально нарисованного кадра
      frames++;
      var t = (ts - start) / duration;
      if ((t >= 1 && frames >= 8) || frames >= 46) {
        burstCanvas.classList.remove('on');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, W, H);
        burstRaf = 0;
        burstOn = false;
        return;
      }
      drawBurstFrame(ctx, chR, chG, chB, scan, vig, noisePat, W, H,
        Math.max(0, Math.min(1, t)), r);
      burstRaf = requestAnimationFrame(frame);
    }
    burstRaf = requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------
     5c. Звук: фоновая дорожка (loop, тихо), реверс и шум/щелчки на вторжении
     ------------------------------------------------------------------ */
  var SOUND_KEY = 'mikdyad.v14.sound';
  var soundOn = true;
  try { if (localStorage.getItem(SOUND_KEY) === '0') soundOn = false; } catch (e) {}

  var musicEl = null, revEl = null, actxS = null, noiseBufS = null;
  var audioWoke = false;

  function fadeAudio(el, to, ms, thenPause) {
    if (!el) return;
    if (el._fade) clearInterval(el._fade);
    var from = el.volume, t0 = now();
    el._fade = setInterval(function () {
      var k = Math.min(1, (now() - t0) / Math.max(1, ms));
      var v = from + (to - from) * k;
      el.volume = v < 0 ? 0 : (v > 1 ? 1 : v);
      if (k >= 1) {
        clearInterval(el._fade); el._fade = 0;
        if (thenPause) { try { el.pause(); } catch (e2) {} }
      }
    }, 30);
  }

  function getMusic() {
    if (musicEl) return musicEl;
    musicEl = new Audio(AUDIO_THEME_URL);
    musicEl.loop = true;
    musicEl.preload = 'auto';
    musicEl.volume = 0;
    musicEl.hidden = true;
    try { document.body.appendChild(musicEl); } catch (e) {}
    return musicEl;
  }

  function getRev() {
    if (revEl) return revEl;
    revEl = new Audio(AUDIO_REV_URL);
    revEl.preload = 'auto';
    revEl.loop = true;          // дорожка короткая, для длинных вторжений пусть крутится
    revEl.volume = 0;
    revEl.hidden = true;
    try { document.body.appendChild(revEl); } catch (e) {}
    return revEl;
  }

  function getActx() {
    if (actxS) return actxS;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { actxS = new AC(); } catch (e) { return null; }
    var len = Math.floor(actxS.sampleRate * 0.7), i;
    noiseBufS = actxS.createBuffer(1, len, actxS.sampleRate);
    var d = noiseBufS.getChannelData(0);
    for (i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 0.5);
    return actxS;
  }

  function sfxNoise(freq, q, dur, gain, when, type) {
    var a = getActx(); if (!a || !noiseBufS) return;
    var src = a.createBufferSource(); src.buffer = noiseBufS;
    var f = a.createBiquadFilter(); f.type = type || 'bandpass';
    f.frequency.value = freq; f.Q.value = q || 0.8;
    var g = a.createGain();
    var t0 = a.currentTime + (when || 0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(a.destination);
    try { src.start(t0); src.stop(t0 + dur + 0.03); } catch (e) {}
  }

  function sfxTone(freq, dur, gain, when, type) {
    var a = getActx(); if (!a) return;
    var o = a.createOscillator(), g = a.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, a.currentTime);
    var t0 = a.currentTime + (when || 0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(a.destination);
    try { o.start(t0); o.stop(t0 + dur + 0.03); } catch (e) {}
  }

  function sfxBurst() {
    if (!soundOn) return;
    var a = getActx();
    if (a && a.state === 'suspended') { try { a.resume(); } catch (e) {} }

    /* щелчки: статика и треск */
    sfxNoise(2600, 1.4, 0.07, 0.34, 0.00);
    sfxTone(1900 + Math.random() * 2600, 0.035, 0.14, 0.00, 'square');
    sfxNoise(1200, 0.7, 0.16, 0.22, 0.02);
    sfxNoise(4200, 2.2, 0.30, 0.16, 0.08, 'highpass');
    sfxTone(120 + Math.random() * 50, 0.42, 0.22, 0.00, 'sine');
    for (var i = 0; i < 5; i++) {
      sfxNoise(1500 + Math.random() * 3800, 2.5, 0.02 + Math.random() * 0.03,
        0.10 + Math.random() * 0.14, 0.05 + Math.random() * 0.55);
    }
    sfxNoise(900, 0.7, 0.55, 0.12, 0.16);

    /* реверс дорожки: короткий кусок задом наперёд */
    var rev = getRev();
    try {
      var d = rev.duration;
      var maxStart = (isFinite(d) && d > 1.5) ? (d - 1.1) : 0;
      rev.currentTime = Math.random() * maxStart;
      rev.volume = 0;
      var p = rev.play();
      if (p && p.catch) p.catch(function () {});
      fadeAudio(rev, 0.5, 140);
      setTimeout(function () {
        if (revEl && !revEl.paused) fadeAudio(revEl, 0, 420, true);
      }, 470);
    } catch (e2) {}
  }

  function startMusic() {
    if (!soundOn) return;
    var m = getMusic();
    if (m.paused) {
      var p = m.play();
      if (p && p.catch) p.catch(function () {});
    }
    fadeAudio(m, 0.16, 1500);
  }

  function stopMusic() {
    if (musicEl) fadeAudio(musicEl, 0, 450, true);
    if (revEl) fadeAudio(revEl, 0, 160, true);
    if (actxS) { try { actxS.suspend(); } catch (e) {} }
  }

  function wakeAudio() {
    if (audioWoke || !soundOn) return;
    audioWoke = true;
    var a = getActx();
    if (a && a.state === 'suspended') { try { a.resume(); } catch (e) {} }
    startMusic();
  }

  function paintSound() {
    if (!soundBtn) return;
    soundBtn.textContent = soundOn ? 'звук вкл' : 'звук выкл';
    soundBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    if (soundOn) soundBtn.classList.remove('off'); else soundBtn.classList.add('off');
  }

  if (soundBtn) {
    soundBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      soundOn = !soundOn;
      try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch (e2) {}
      paintSound();
      if (soundOn) {
        audioWoke = true;
        var a = getActx();
        if (a && a.state === 'suspended') { try { a.resume(); } catch (e3) {} }
        startMusic();
      } else {
        stopMusic();
      }
    });
    soundBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  }
  paintSound();

  window.addEventListener('pointerdown', wakeAudio, true);
  window.addEventListener('keydown', wakeAudio, true);
  window.addEventListener('touchstart', wakeAudio, { capture: true, passive: true });

  /* ------------------------------------------------------------------
     6. Управление: кнопка-затвор, стрелки, клик — вторжение
     ------------------------------------------------------------------ */
  function goNext() {
    burst({ onMid: function () {
      if (!POEMS.length || !order.length) return;
      var shown = idx;
      pos += 1;
      if (pos >= order.length) { freshOrder(shown); pos = 0; }
      showPoem(order[pos]);
      saveSession();
    } });
  }

  function goPrev() {
    burst({ onMid: function () {
      if (!POEMS.length || !order.length) return;
      pos -= 1;
      if (pos < 0) pos = order.length - 1;
      showPoem(order[pos]);
      saveSession();
    } });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', function (e) {
      e.preventDefault();
      goNext();
    });
  }

  window.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); goNext(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
  });

  var down = null;
  window.addEventListener('pointerdown', function (e) {
    down = { x: e.clientX, y: e.clientY };
  }, true);

  window.addEventListener('click', function (e) {
    if (nextBtn && nextBtn.contains(e.target)) return;
    if (soundBtn && soundBtn.contains(e.target)) return;
    if (!down) return;
    var dx = e.clientX - down.x;
    var dy = e.clientY - down.y;
    if (dx * dx + dy * dy > 81) return;       // это было перетаскивание, а не клик
    burst({});
  });

  /* ------------------------------------------------------------------
     7. Старт
     ------------------------------------------------------------------ */
  if (POEMS.length) {
    if (!loadSession()) {
      freshOrder(-1);
      pos = 0;
    }
    showPoem(order[pos]);
    saveSession();
  }

  var ok = initGL();
  if (!ok) {
    canvas.style.display = 'none';
    document.body.style.background =
      'radial-gradient(120% 90% at 50% 40%, #16181a 0%, #0a0b0c 55%, #060607 100%)';
  } else {
    resize();
  }

  window.addEventListener('resize', function () {
    resize();
    drawScrawl(scrawlText);
    if (reduce) draw();
  }, { passive: true });

  if (ok) {
    if (reduce) draw();
    else raf = requestAnimationFrame(loop);
  }

  document.documentElement.setAttribute('data-mikdyad', '1.4');
  try { console.info('MIKDYAD build 1.4'); } catch (e) {}
})();

/* build 1.4 */
