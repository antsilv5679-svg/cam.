(() => {
  'use strict';
  if (window.__sc_on) { alert('Já está ativo nesta página.'); return; }
  window.__sc_on = true;

  const UA = 'Mozilla/5.0 (Linux; Android 10; M2003J15SG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36';
  const W = 412, H = 915, DPR = 2.75;

  const hide = (fn, name) => {
    try { Object.defineProperty(fn, 'name', { value: name, configurable: true }); } catch (e) {}
    const s = 'function ' + name + '() { [native code] }';
    try { Object.defineProperty(fn, 'toString', { value: () => s, configurable: true, writable: true }); } catch (e) {}
    return fn;
  };
  const def = (o, p, g) => { try { Object.defineProperty(o, p, { get: g, configurable: true, enumerable: true }); } catch (e) {} };

  // ---- disfarce ----
  def(navigator, 'userAgent', () => UA);
  def(navigator, 'appVersion', () => UA.replace('Mozilla/', ''));
  def(navigator, 'platform', () => 'Linux armv8l');
  def(navigator, 'vendor', () => 'Google Inc.');
  def(navigator, 'maxTouchPoints', () => 5);
  def(navigator, 'hardwareConcurrency', () => 8);
  def(navigator, 'deviceMemory', () => 4);
  def(navigator, 'webdriver', () => false);
  def(screen, 'width', () => W);
  def(screen, 'height', () => H);
  def(screen, 'availWidth', () => W);
  def(screen, 'availHeight', () => H - 24);
  def(window, 'devicePixelRatio', () => DPR);
  def(window, 'outerWidth', () => W);
  def(window, 'outerHeight', () => H);

  const _mm = window.matchMedia;
  window.matchMedia = hide(function (q) {
    const m = _mm.call(window, q);
    if (/(pointer|hover):\s*(coarse|none)/.test(q) && !m.matches) def(m, 'matches', () => true);
    return m;
  }, 'matchMedia');

  const gl = (p) => {
    const o = p.getParameter;
    p.getParameter = hide(function (x) {
      if (x === 37445) return 'Qualcomm';
      if (x === 37446) return 'Adreno (TM) 610';
      return o.apply(this, arguments);
    }, 'getParameter');
  };
  if (window.WebGLRenderingContext) gl(WebGLRenderingContext.prototype);
  if (window.WebGL2RenderingContext) gl(WebGL2RenderingContext.prototype);

  // ---- câmera ----
  let canvas, ctx, stream, frame = 0, ready, ok, bad;
  const arm = () => { ready = new Promise((r, j) => { ok = r; bad = j; }); };
  arm();

  const gum = hide(async function (c) {
    const wv = !c || !!c.video;
    if (!wv) return new MediaStream();
    if (!stream) throw new DOMException('Permission denied', 'NotAllowedError');
    await ready;
    const t = stream.getVideoTracks()[0];
    if (!t) throw new DOMException('Could not start video source', 'NotReadableError');
    return new MediaStream([t.clone()]);
  }, 'getUserMedia');

  const enumDev = hide(async () => (
    [{ kind: 'videoinput', label: 'camera2 0, facing back', deviceId: 'cam0', groupId: 'grp' }]
  ), 'enumerateDevices');

  const patch = () => {
    try {
      navigator.mediaDevices.getUserMedia = gum;
      navigator.mediaDevices.enumerateDevices = enumDev;
      if (window.MediaDevices) {
        MediaDevices.prototype.getUserMedia = gum;
        MediaDevices.prototype.enumerateDevices = enumDev;
      }
    } catch (e) {}
  };
  patch();

  // ---- desenho ----
  const loadImg = (u) => new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('imagem inválida'));
    i.src = u;
  });

  const loadVid = async (u) => {
    const v = document.createElement('video');
    v.src = u; v.loop = true; v.muted = true; v.playsInline = true;
    v.setAttribute('playsinline', '');
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('vídeo inválido')); });
    await v.play().catch(() => {});
    return v;
  };

  const start = (el, w, h) => {
    canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    ctx = canvas.getContext('2d', { alpha: false });

    const draw = () => {
      frame++;
      const tx = Math.sin(frame * 0.08) * 0.8 + Math.cos(frame * 0.03) * 1.2;
      const ty = Math.cos(frame * 0.07) * 0.8 + Math.sin(frame * 0.035) * 1.2;
      const br = 1.012 + Math.sin(frame * 0.012) * 0.005;
      ctx.save();
      ctx.filter = 'blur(0.5px) brightness(1.01)';
      ctx.translate(w / 2 + tx, h / 2 + ty);
      ctx.scale(br, br);
      ctx.translate(-w / 2, -h / 2);
      ctx.drawImage(el, 0, 0, w, h);
      ctx.restore();
      if (frame % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,' + (0.003 + Math.random() * 0.008) + ')';
        ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      }
      requestAnimationFrame(draw);
    };
    draw();

    stream = canvas.captureStream(30);
    const t = stream.getVideoTracks()[0];
    if (t) {
      t.getSettings = hide(function () {
        return { width: w, height: h, frameRate: 30, facingMode: 'user', aspectRatio: w / h, deviceId: 'cam0', groupId: 'grp' };
      }, 'getSettings');
      t.getCapabilities = hide(function () {
        return { width: { min: 320, max: w }, height: { min: 240, max: h }, frameRate: { min: 1, max: 30 }, facingMode: ['user'] };
      }, 'getCapabilities');
    }
    ok();
  };

  const build = async (url, isVideo) => {
    const el = isVideo ? await loadVid(url) : await loadImg(url);
    const vw = el.videoWidth || el.naturalWidth;
    const vh = el.videoHeight || el.naturalHeight;
    if (!vw || !vh) throw new Error('arquivo sem dimensão');
    const k = Math.min(1, 1280 / Math.max(vw, vh));
    start(el, Math.round(vw * k / 2) * 2, Math.round(vh * k / 2) * 2);
  };

  // ---- interface ----
  const toast = (m, ms) => {
    const d = document.createElement('div');
    d.textContent = m;
    d.style = 'position:fixed;left:50%;transform:translateX(-50%);bottom:70px;z-index:2147483647;background:rgba(0,0,0,.88);color:#fff;font:13px/1.4 sans-serif;padding:10px 16px;border-radius:8px;max-width:80vw;text-align:center;';
    (document.body || document.documentElement).appendChild(d);
    setTimeout(() => d.remove(), ms || 3000);
  };

  const pick = () => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*,video/*';
    i.onchange = async () => {
      const f = i.files && i.files[0];
      if (!f) return;
      try {
        if (stream) stream.getTracks().forEach(t => t.stop());
        arm();
        await build(URL.createObjectURL(f), f.type.indexOf('video/') === 0);
        dot.style.background = '#4CD964';
        toast('Câmera pronta. Agora inicie a verificação.');
      } catch (e) {
        toast('Falha: ' + e.message, 5000);
      }
    };
    i.click();
  };

  const dot = document.createElement('div');
  dot.style = 'width:12px;height:12px;border-radius:50%;background:#FF3B30;';

  const btn = document.createElement('div');
  btn.style = 'position:fixed;bottom:15px;right:15px;width:36px;height:36px;background:rgba(0,0,0,.25);z-index:2147483647;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,.25);';
  btn.title = 'Carregar mídia';
  btn.appendChild(dot);
  btn.onclick = pick;
  (document.body || document.documentElement).appendChild(btn);

  toast('Escolha a foto ou o vídeo.', 3500);
  setTimeout(pick, 300);
})();
