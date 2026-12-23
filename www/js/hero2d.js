/* Ascendant hero stage: 2D character art (assets/hero/<male|female>_<outfit>.webp) brought to life with WebGL.
   - The aura is a looping video of white energy on black (assets/aura/aura.mp4), tinted by rank and scaled by power:
     opacity, brightness, colour, size and speed all rise from none to full. At the top a magic circle forms behind the head.
   - Aura strength comes from progress (level, rank, streak, bests). Colour and style follow the rank.
   - After a workout the hero is "charged" for the day; burst() flares it once.
   Art can be any PNG: transparent background preferred, a flat single-colour background is keyed out automatically.
   The character is cropped to its outline, so framing does not need to be exact. */
const Hero2D = (() => {
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const LOW = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 4) <= 3;
  const PALETTES = {
    // style: 0 flame, 1 shadow and smoke, 2 calm spirit with sparks
    E: {core: "#F2F6FF", main: "#9FB4D6", deep: "#34425E", style: 2},
    D: {core: "#F0FFF6", main: "#3EDB86", deep: "#0C6B45", style: 0},
    C: {core: "#EAF4FF", main: "#3F8CFF", deep: "#1A2C9A", style: 0},
    B: {core: "#F5ECFF", main: "#A970FF", deep: "#3B1B8E", style: 1},
    A: {core: "#FFF6DC", main: "#FFB43C", deep: "#B4470A", style: 0},
    S: {core: "#FFE6D9", main: "#FF3B2E", deep: "#5E0610", style: 1},
    SS: {core: "#FFFFFF", main: "#FFE9A8", deep: "#C9862A", style: 0},
    SSS: {core: "#F3E8FF", main: "#8E4DFF", deep: "#0B0614", style: 1},
    ASC: {core: "#FFFFFF", main: "#BFE8FF", deep: "#3A5BFF", style: 2}
  };
  const OUTFITS = ["signature", "urban", "royal", "crowned", "victor", "warlord", "apex"];
  /* 3.6: art that exists, as assets/hero/<key>.webp. Keys: <male|female>_<outfit> for an outfit, plus _s2 / _s3 / _s4 for
     physique stages (Forged, Tempered, Ascended). Add a key here when its file is added. Missing art falls back to the
     nearest stage that has art (lower first, else higher), then to Signature. */
  const ART = {male_signature: 1, male_urban: 1, male_royal: 1, female_signature: 1, female_urban: 1, female_royal: 1,
    male_signature_s2: 1, male_signature_s3: 1, male_signature_s4: 1, female_signature_s2: 1, female_signature_s3: 1, female_signature_s4: 1};
  /* art that has an idle video (green screen, framed exactly like its still): assets/hero/<key>.webm / .mp4 */
  const HERO_VIDEO = {male_signature: true};
  /* nearest stage that has art: lower first, else higher */
  function stageKey(g, outfit, stage){
    const base = g + "_" + outfit;
    for (let s = Math.min(4, stage || 1); s >= 2; s--) if (ART[base + "_s" + s]) return base + "_s" + s;
    if (ART[base]) return base;
    for (let s = 2; s <= 4; s++) if (ART[base + "_s" + s]) return base + "_s" + s;
    return null;
  }
  function keyFor(hero, outfit, stage){ const g = hero === "female" ? "female" : "male"; return stageKey(g, outfit, stage) || stageKey(g, "signature", stage); }
  const hex = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

  const VS = `attribute vec2 aP; varying vec2 vF; void main(){ vF = aP * 0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }`;
  const FS = `precision highp float;
    varying vec2 vF;
    uniform sampler2D tImg, tMask, tVid, tChar; uniform float uCV; uniform vec2 uRes; uniform vec4 uRect; uniform float uT, uPow, uCharge, uBurst, uBreath, uVid, uAsp;
    uniform vec3 uCore, uMain, uDeep;
    vec4 M(vec2 p){ if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return vec4(0.0); return texture2D(tMask, p); }
    vec4 I(vec2 p){ if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return vec4(0.0);
      if (uCV < 0.5) return texture2D(tImg, p);
      vec3 v = texture2D(tChar, p).rgb; float dom = v.g - max(v.r, v.b);   // green screen key with spill removal
      float a = 1.0 - smoothstep(0.12, 0.35, dom); v.g = mix(v.g, min(v.g, max(v.r, v.b) * 1.02), step(a, 0.999));
      return vec4(v * a, a); }
    float ring(float d, float r, float w){ return smoothstep(w, 0.0, abs(d - r)); }
    void main(){
      vec2 px = vF * uRes;
      vec2 p = (px - uRect.xy) / uRect.zw;                        // 0..1 inside the character image, y up
      float br = uBreath * smoothstep(0.25, 0.75, p.y);
      vec2 pi = vec2(0.5 + (p.x - 0.5) / (1.0 + br * 0.35), p.y / (1.0 + br));
      vec4 c = I(pi); vec4 m0 = M(pi);
      // e: 0 = no aura, 1 = full aura. Earned power, lifted on training days, flared by a burst.
      float e = clamp(uPow + 0.18 * uCharge, 0.0, 1.0) + 0.55 * uBurst;
      float vis = smoothstep(0.1, 0.45, e);                        // opacity
      float gain = 0.3 + 1.0 * min(e, 1.3);                        // intensity
      float sat = smoothstep(0.12, 0.7, e);                        // colour: faint white-grey first, full colour later
      vec3 au = vec3(0.0);
      // ---- the aura video: white energy on black, tinted, placed with its ground ripple under the feet
      if (uVid > 0.5 && vis > 0.0){
        float H = 0.92 + 0.28 * min(e, 1.2);                       // grows taller with power
        vec2 vu = vec2(0.5 + (p.x - 0.5) * uAsp / (H * 0.5639), 0.122 + (p.y - 0.012) / H);
        if (vu.x > 0.0 && vu.x < 1.0 && vu.y > 0.0 && vu.y < 1.0){
          float L = max(0.0, (texture2D(tVid, vu).g - 0.035) / 0.965);
          float edge = smoothstep(0.0, 0.08, vu.x) * smoothstep(1.0, 0.92, vu.x) * smoothstep(1.0, 0.9, vu.y);
          vec3 tint = mix(uDeep, uMain, smoothstep(0.04, 0.42, L));
          tint = mix(tint, uCore, smoothstep(0.55, 0.95, L));
          vec3 col = mix(vec3(L) * vec3(0.86, 0.9, 1.0), tint * (0.55 + 0.6 * L), sat);
          au += col * L * gain * vis * edge;
        }
      }
      // ---- soft halo hugging the body and the inner rim, so aura and character read as one
      float w0 = m0.r;
      au += uMain * smoothstep(0.0, 0.6, M(pi).g) * (1.0 - smoothstep(0.55, 0.9, w0)) * 0.22 * e * (0.4 + 0.6 * sat);
      float rim = c.a * smoothstep(0.97, 0.72, m0.b) * (0.05 + 0.32 * e + 0.6 * uBurst);
      vec3 body = c.rgb + mix(vec3(1.0), mix(uMain, uCore, 0.5), sat) * rim * c.a;
      // ---- magic circle behind the head at the top of the scale
      float circ = smoothstep(0.8, 0.98, e);
      if (circ > 0.0){
        vec2 q = vec2((p.x - 0.5) * uAsp, p.y - 0.8);
        float d = length(q), ang = atan(q.y, q.x), R = 0.19, t = uT;
        float m = ring(d, R, 0.004) + ring(d, R * 0.92, 0.0025) * 0.8 + ring(d, R * 0.62, 0.003) * 0.7 + ring(d, R * 1.18, 0.0018) * 0.4;
        float ticks = step(0.55, fract(ang * 36.0 / 6.2832 + t * 0.06)) * smoothstep(0.004, 0.0, abs(d - R * 0.96) - 0.009);
        float star = smoothstep(0.006, 0.0, abs(sin(4.0 * (ang - t * 0.12))) * d) * step(d, R * 0.92) * step(R * 0.2, d);
        float beams = (smoothstep(0.0035, 0.0, abs(q.y)) + smoothstep(0.0035, 0.0, abs(q.x))) * smoothstep(R * 2.4, R * 0.4, d);
        au += mix(uMain, uCore, 0.5) * (m + ticks * 0.7 + star * 0.6 + beams * 0.5) * circ * 1.1;
        au += uMain * smoothstep(R * 1.3, 0.0, d) * 0.12 * circ;
      }
      // ---- ground: contact shadow plus a pool of light under the feet
      vec2 gp = vec2((p.x - 0.5) * 1.9, (p.y - 0.012) * 9.0);
      float pool = exp(-dot(gp, gp) * 1.6);
      au += mix(vec3(0.8), uMain, sat) * pool * (0.02 + 0.28 * e);
      float shadow = pool * 0.5;
      float auA = clamp(max(max(au.r, au.g), au.b) * 0.92 + shadow * (1.0 - c.a), 0.0, 1.0);
      vec3 rgb = body + au * (1.0 - c.a);
      float a = c.a + auA * (1.0 - c.a);
      gl_FragColor = vec4(min(rgb, vec3(a)), a);
    }`;

  let cv = null, gl = null, prog = null, U = {}, raf = 0, el = null, ro = null, t0 = performance.now(), lastDraw = 0;
  const cache = {};
  const st = {hero: null, power: 0.3, charge: 0, chargeT: 0, burst: 0, pal: PALETTES.E, still: false};
  let supported = true;

  function init(){
    if (gl || !supported) return !!gl;
    cv = document.createElement("canvas"); cv.className = "hero-canvas";
    gl = cv.getContext("webgl", {premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false});
    if (!gl){ supported = false; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aP"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    ["tImg", "tMask", "tVid", "uRes", "uRect", "uT", "uPow", "uCharge", "uBurst", "uBreath", "uVid", "uAsp", "tChar", "uCV", "uCore", "uMain", "uDeep"].forEach(n => U[n] = gl.getUniformLocation(prog, n));
    gl.uniform1i(U.tImg, 0); gl.uniform1i(U.tMask, 1); gl.uniform1i(U.tVid, 2); gl.uniform1i(U.tChar, 3);
    initVideo();
    cv.addEventListener("webglcontextlost", e => { e.preventDefault(); Object.keys(cache).forEach(k => delete cache[k]); gl = null; });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
    return true;
  }

  /* the aura video (assets/aura/aura.webm, or .mp4 where WebM is unsupported): white energy on black, seamless 9 s loop */
  let vid = null, vtex = null, vidOK = false;
  function initVideo(){
    vid = document.createElement("video"); vid.muted = true; vid.loop = true; vid.playsInline = true; vid.preload = "auto"; vid.crossOrigin = "anonymous";
    vid.setAttribute("muted", ""); vid.setAttribute("playsinline", "");
    vid.src = vid.canPlayType('video/webm; codecs="vp9"') ? "assets/aura/aura.webm" : "assets/aura/aura.mp4";
    vid.addEventListener("loadeddata", () => { vidOK = true; if (REDUCED) vid.currentTime = 3; kick(); });
    vtex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, vtex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  }
  let cvid = null, ctex = null, cvKey = null, cvOK = false;
  function charVideo(key){
    if (!HERO_VIDEO[key]){ if (cvid){ cvid.pause(); cvid.removeAttribute("src"); cvid.load(); } cvKey = null; cvOK = false; return; }
    if (!cvid){ cvid = document.createElement("video"); cvid.muted = true; cvid.loop = true; cvid.playsInline = true; cvid.preload = "auto";
      cvid.setAttribute("muted", ""); cvid.setAttribute("playsinline", ""); cvid.addEventListener("loadeddata", () => { cvOK = true; kick(); });
      ctex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, ctex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0])); }
    if (cvKey === key) return;
    cvKey = key; cvOK = false;
    cvid.src = "assets/hero/" + key + (cvid.canPlayType('video/webm; codecs="vp9"') ? ".webm" : ".mp4");
  }
  function playVideo(){ if (cvid && cvKey && !REDUCED && !st.still){ const q = cvid.play(); if (q && q.catch) q.catch(() => {}); }
    if (!vid || REDUCED || st.still) return; vid.playbackRate = Math.min(1.3, 0.75 + 0.45 * Math.min(1, st.power + 0.2 * st.chargeT)); const pr = vid.play(); if (pr && pr.catch) pr.catch(() => {}); }
  function pauseVideo(){ if (vid && !vid.paused) vid.pause(); if (cvid && !cvid.paused) cvid.pause(); }
  document.addEventListener("visibilitychange", () => { if (document.hidden) pauseVideo(); });

  /* load, key out a flat background if needed, crop to the character, pad to 2:3 with the feet near the bottom, build blurred outline masks */
  function load(hero){
    if (cache[hero]) return cache[hero];
    return cache[hero] = new Promise((res, rej) => {
      const im = new Image(); im.decoding = "async";
      im.onload = () => {
        try {
          const W0 = im.naturalWidth, H0 = im.naturalHeight, c0 = document.createElement("canvas"); c0.width = W0; c0.height = H0;
          const x0 = c0.getContext("2d", {willReadFrequently: true}); x0.drawImage(im, 0, 0);
          const d = x0.getImageData(0, 0, W0, H0), px = d.data;
          const opaque = [0, W0 - 1, (H0 - 1) * W0, H0 * W0 - 1].every(i => px[i * 4 + 3] > 250);
          if (opaque){ // flat background: key out pixels close to the average corner colour
            const cs = [0, W0 - 1, (H0 - 1) * W0, H0 * W0 - 1].map(i => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
            const bg = [0, 1, 2].map(j => cs.reduce((a, c) => a + c[j], 0) / 4);
            for (let i = 0; i < px.length; i += 4){ const dd = Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]); px[i + 3] = Math.round(255 * Math.min(1, Math.max(0, (dd - 18) / 26))); }
            x0.putImageData(d, 0, 0);
          }
          if (HERO_VIDEO[hero]){ // already framed like its video: keep exactly as is
            const c1 = c0, W = W0, H = H0;
            return res(finish(c1, W, H));
          }
          let minX = W0, minY = H0, maxX = 0, maxY = 0;
          for (let y = 0; y < H0; y += 2) for (let x = 0; x < W0; x += 2) if (px[(y * W0 + x) * 4 + 3] > 24){ if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
          if (maxX <= minX) { minX = 0; minY = 0; maxX = W0 - 1; maxY = H0 - 1; }
          const cw = maxX - minX + 1, ch = maxY - minY + 1;
          // final image: character fills 84% of the height, centred, feet 1.5% above the bottom, 2:3 frame
          const H = Math.min(2048, Math.round(ch / 0.84)), sc = H / (ch / 0.84), W = Math.round(H * 2 / 3);
          const c1 = document.createElement("canvas"); c1.width = W; c1.height = H; const x1 = c1.getContext("2d");
          const dw = cw * sc, dh = ch * sc; x1.drawImage(c0, minX, minY, cw, ch, (W - dw) / 2, H - dh - H * 0.015, dw, dh);
          res(finish(c1, W, H));
        } catch(err){ rej(err); }
      };
      im.onerror = () => { delete cache[hero]; rej(new Error("Character image missing: assets/hero/" + hero + ".webp")); };
      im.src = "assets/hero/" + hero + ".webp";
    });
  }
  function finish(c1, W, H){
      // masks at low resolution: R = near blur, G = wide blur, B = tight blur (edges)
      const mw = LOW ? 120 : 168, mh = Math.round(mw * 1.5), c2 = document.createElement("canvas"); c2.width = mw; c2.height = mh;
      const x2 = c2.getContext("2d", {willReadFrequently: true}); x2.drawImage(c1, 0, 0, mw, mh);
      const md = x2.getImageData(0, 0, mw, mh), A = new Float32Array(mw * mh);
      for (let i = 0; i < A.length; i++) A[i] = md.data[i * 4 + 3] / 255;
      const tiny = blur(A, mw, mh, Math.max(1, Math.round(mw * 0.012))), near = blur(A, mw, mh, Math.round(mw * 0.03)), wide = blur(A, mw, mh, Math.round(mw * 0.085));
      for (let i = 0; i < A.length; i++){ md.data[i * 4] = Math.min(255, near[i] * 255); md.data[i * 4 + 1] = Math.min(255, wide[i] * 290); md.data[i * 4 + 2] = tiny[i] * 255; md.data[i * 4 + 3] = 255; }
      x2.putImageData(md, 0, 0);
      return {img: c1, mask: c2, aspect: W / H, tex: null};
  }
  function blur(src, w, h, r){ // three box blurs approximate a gaussian
    let a = Float32Array.from(src), b = new Float32Array(src.length);
    for (let pass = 0; pass < 3; pass++){
      for (let y = 0; y < h; y++){ let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++){ b[y * w + x] = s / (2 * r + 1); s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
      for (let x = 0; x < w; x++){ let s = 0; for (let y = -r; y <= r; y++) s += b[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++){ a[y * w + x] = s / (2 * r + 1); s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
    }
    return a;
  }
  function upload(entry){
    if (entry.tex) return entry.tex;
    const mk = (src, flip) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, flip);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    return entry.tex = {img: mk(entry.img, true), mask: mk(entry.mask, false)};
  }

  function size(){
    if (!el || !cv) return [0, 0];
    const dpr = Math.min(devicePixelRatio || 1, LOW ? 1.5 : 2), w = Math.max(1, Math.round(el.clientWidth * dpr)), h = Math.max(1, Math.round(el.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h){ cv.width = w; cv.height = h; }
    return [w, h];
  }
  function kick(){ if (!raf && el) raf = requestAnimationFrame(loop); }
  function loop(now){
    raf = 0;
    if (!el || !el.isConnected || document.hidden || !gl){ pauseVideo(); return; }
    const entry = st.entry; if (!entry){ return; }
    if (LOW && now - lastDraw < 30 && !st.still){ raf = requestAnimationFrame(loop); return; }
    const dt = Math.min(0.05, (now - (lastDraw || now)) / 1000); lastDraw = now;
    st.charge += (st.chargeT - st.charge) * (1 - Math.pow(0.04, dt));
    if (st.burst > 0) st.burst = Math.max(0, st.burst - dt / 1.6);
    const [w, h] = size(); gl.viewport(0, 0, w, h);
    // character rect: as tall as the stage allows, bottom aligned, centred
    const rh = Math.min(h * 1.07, (w * 1.12) / entry.aspect), rw = rh * entry.aspect, rx = (w - rw) / 2, ry = h * 0.005;
    const t = REDUCED || st.still ? 4.0 : (now - t0) / 1000, e = st.burst * st.burst * (3 - 2 * st.burst);
    const tex = upload(entry);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.img); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex.mask);
    gl.uniform2f(U.uRes, w, h); gl.uniform4f(U.uRect, rx, ry, rw, rh); gl.uniform1f(U.uT, t);
    gl.uniform1f(U.uPow, st.power); gl.uniform1f(U.uCharge, REDUCED ? Math.min(st.charge, 0.6) : st.charge); gl.uniform1f(U.uBurst, e);
    gl.uniform1f(U.uBreath, REDUCED || st.still ? 0 : 0.006 * Math.sin(t * 1.35));
    const vReady = vidOK && vid.readyState >= 2;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, vtex);
    if (vReady){ gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vid); } catch(err){} }
    gl.uniform1f(U.uVid, vReady ? 1 : 0); gl.uniform1f(U.uAsp, entry.aspect);
    const cReady = cvOK && cvKey === st.hero && cvid.readyState >= 2;
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, ctex || vtex);
    if (cReady){ gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cvid); } catch(err){} }
    gl.uniform1f(U.uCV, cReady ? 1 : 0);
    gl.uniform3fv(U.uCore, hex(st.pal.core)); gl.uniform3fv(U.uMain, hex(st.pal.main)); gl.uniform3fv(U.uDeep, hex(st.pal.deep));
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!REDUCED && !st.still) raf = requestAnimationFrame(loop);
  }

  return {
    PALETTES, OUTFITS,
    get supported(){ return supported && !!(window.WebGLRenderingContext); },
    /* opts: hero 'male'|'female', rank letter, power 0..1, charged bool, still bool (no animation) */
    async mount(target, opts = {}){
      if (!init()) throw new Error("WebGL unavailable");
      el = target; st.still = !!opts.still;
      if (opts.pal) st.pal = opts.pal; else if (opts.rank && PALETTES[opts.rank]) st.pal = PALETTES[opts.rank];
      if (typeof opts.power === "number") st.power = Math.max(0, Math.min(1, opts.power));
      st.chargeT = opts.charged ? 1 : 0; if (opts.instant) st.charge = st.chargeT;
      const key = keyFor(opts.hero, opts.outfit, opts.stage);
      if (cv.parentNode !== el) el.appendChild(cv);
      if (!ro){ ro = new ResizeObserver(() => kick()); } ro.disconnect(); ro.observe(el);
      st.entry = await load(key); st.hero = key; charVideo(key);
      if (!el.isConnected) return false;
      lastDraw = 0; playVideo(); kick(); if (REDUCED || st.still) requestAnimationFrame(loop);
      return true;
    },
    setCharged(on){ st.chargeT = on ? 1 : 0; playVideo(); kick(); },
    burst(){ if (REDUCED) return; st.burst = 1; kick(); },
    /* the character art as a canvas (for share cards) */
    async art(hero, outfit, stage){ return (await load(keyFor(hero, outfit, stage))).img; },
    keyFor, hasArt: key => !!ART[key], hasOutfit: (hero, outfit) => !!stageKey(hero === "female" ? "female" : "male", outfit, 1), hasVideo: key => !!HERO_VIDEO[key],
    state: st
  };
})();
