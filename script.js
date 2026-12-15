// ==UserScript==
// @name         PatoContas
// @namespace    https://viayoo.com/
// @version      2.0
// @description  Câmera virtual para Veriff (Via) — canvas + WebRTC
// @author       PatoContas
// @run-at       document-end
// @match        https://magic.veriff.me/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const NS = '__SABIOX7__';
  if (window[NS]) { window[NS].open(); return; }

  /* ---------------- config ---------------- */
  const CFG = {
    fps: 24,
    stealth: true,
    res: [720, 1280],
    label: 'PatoContas',
  };
  try { Object.assign(CFG, JSON.parse(localStorage.getItem('sabiox7.cfg') || '{}')); } catch (e) {}
  const saveCfg = () => { try { localStorage.setItem('sabiox7.cfg', JSON.stringify(CFG)); } catch (e) {} };

  /* ---------------- estado ---------------- */
  const S = {
    zoom: 1, offX: 0, offY: 0, noise: 8, mirror: true, jitter: true,
    running: false, img: null, raf: 0, last: 0,
    pc: null, video: null, origSrc: null, canvas: null, ctx: null, pat: null,
  };

  /* ---------------- interceptadores ---------------- */
  const BLOCKED = [
    'https://magic.veriff.me/api/v2/events',
    'https://static.veriff.com/r/end-user-web/4.151.0/static/scripts/device-id.js',
    'https://magic.veriff.me/api/v2/verifications/',
    'https://magic.veriff.me/api/v2/sessions',
  ];
  const isBlocked = u => typeof u === 'string' && BLOCKED.some(b => u.startsWith(b));

  (function stealth() {
    const origFetch = window.fetch;
    window.fetch = function (input, init) {
      const u = typeof input === 'string' ? input : (input && input.url);
      if (isBlocked(u)) return new Promise(() => {});
      return origFetch.call(this, input, init);
    };

    const origCreate = document.createElement.bind(document);
    document.createElement = function (tag) {
      const el = origCreate(tag);
      if (String(tag).toLowerCase() === 'script') {
        let val = '';
        Object.defineProperty(el, 'src', {
          get: () => val,
          set(v) { val = v; if (!isBlocked(v)) el.setAttribute('src', v); },
          configurable: true,
        });
      }
      return el;
    };

    const origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (name === 'src' && isBlocked(value)) return;
      return origSetAttr.apply(this, arguments);
    };

    if (CFG.stealth) {
      window.eval = function () { return null; };
      const OrigFn = window.Function;
      window.Function = function () { return function () {}; };
      window.Function.prototype = OrigFn.prototype;
    }

    new MutationObserver(muts => {
      muts.forEach(m => m.addedNodes.forEach(n => {
        if (n.tagName === 'SCRIPT' && isBlocked(n.src)) n.remove();
      }));
    }).observe(document.documentElement, { childList: true, subtree: true });
  })();

  /* ---------------- util ---------------- */
  function el(tag, css, txt) {
    const e = document.createElement(tag);
    if (css) Object.assign(e.style, css);
    if (txt != null) e.textContent = txt;
    return e;
  }

  function waitVideo(ms = 20000) {
    return new Promise((res, rej) => {
      const t0 = Date.now();
      (function tick() {
        const v = document.querySelector('.vvjbgdq video#main-video')
          || document.querySelector('#main-video')
          || document.querySelector('video');
        if (v) return res(v);
        if (Date.now() - t0 > ms) return rej(new Error('elemento <video> não encontrado'));
        setTimeout(tick, 300);
      })();
    });
  }

  function iceDone(pc) {
    return new Promise(res => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, 1000);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); }
      });
    });
  }

  /* ---------------- motor ---------------- */
  function buildNoise(ctx) {
    const n = 128, c = document.createElement('canvas');
    c.width = n; c.height = n;
    const nc = c.getContext('2d');
    const d = nc.createImageData(n, n);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = 108 + Math.random() * 40;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
      d.data[i + 3] = 255;
    }
    nc.putImageData(d, 0, 0);
    S.pat = ctx.createPattern(c, 'repeat');
  }

  function draw() {
    const ctx = S.ctx, img = S.img;
    if (!ctx || !img) return;
    const w = S.canvas.width, h = S.canvas.height;

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    // cover: sem barras pretas
    const ir = img.width / img.height, cr = w / h;
    let dw, dh;
    if (ir > cr) { dh = h; dw = dh * ir; } else { dw = w; dh = dw / ir; }
    const dx = (w - dw) / 2, dy = (h - dh) / 2;

    const jx = S.jitter ? (Math.random() - 0.5) * 1.4 : 0;
    const jy = S.jitter ? (Math.random() - 0.5) * 1.4 : 0;
    const ox = S.mirror ? -S.offX : S.offX;

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(S.mirror ? -S.zoom : S.zoom, S.zoom);
    ctx.translate(-w / 2, -h / 2);
    ctx.drawImage(img, dx + ox + jx, dy + S.offY + jy, dw, dh);
    ctx.restore();

    if (S.noise > 0 && S.pat) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = S.noise / 110;
      ctx.fillStyle = S.pat;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function loop(ts) {
    if (!S.running) return;
    S.raf = requestAnimationFrame(loop);
    if (ts - S.last < 1000 / CFG.fps) return;
    S.last = ts;
    draw();
  }

  function stop(keepImage) {
    S.running = false;
    cancelAnimationFrame(S.raf);
    S.raf = 0;
    if (S.pc) { try { S.pc.close(); } catch (e) {} S.pc = null; }
    if (!keepImage && S.video) {
      try {
        S.video.srcObject = S.origSrc;
        S.video.play().catch(() => {});
      } catch (e) {}
    }
  }

  async function start() {
    if (!S.img) return;
    status('procurando câmera…');
    let video;
    try {
      video = await waitVideo();
    } catch (e) {
      return status(e.message, true);
    }

    stop(true);
    S.video = video;
    if (S.origSrc === null) S.origSrc = video.srcObject || null;

    const [w, h] = CFG.res;
    if (!S.canvas) S.canvas = document.createElement('canvas');
    S.canvas.width = w;
    S.canvas.height = h;
    S.ctx = S.canvas.getContext('2d', { alpha: false, desynchronized: true });
    S.ctx.imageSmoothingEnabled = true;
    S.ctx.imageSmoothingQuality = 'high';
    buildNoise(S.ctx);

    S.running = true;
    S.last = 0;
    S.raf = requestAnimationFrame(loop);

    const stream = S.canvas.captureStream(CFG.fps);
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    S.pc = pc;
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.createDataChannel('fakeWebcam');

    await pc.setLocalDescription(await pc.createOffer());
    await iceDone(pc);

    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.srcObject = new MediaStream(pc.getSenders().map(s => s.track));
    video.play().catch(() => {});
    status('ativo');
  }

  /* ---------------- UI ---------------- */
  const panel = el('div', {
    position: 'fixed', top: '10px', right: '10px', width: '148px',
    padding: '8px', background: 'rgba(0,0,0,.86)', borderRadius: '12px',
    color: '#fff', zIndex: 2147483000, fontSize: '12px',
    fontFamily: 'system-ui, sans-serif', boxShadow: '0 6px 20px rgba(0,0,0,.55)',
    touchAction: 'none',
  });

  const head = el('div', {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    fontWeight: '700', cursor: 'move', paddingBottom: '5px',
  });
  const title = el('span', null, CFG.label);
  const minBtn = el('span', { cursor: 'pointer', padding: '0 4px' }, '−');
  head.append(title, minBtn);
  panel.appendChild(head);

  const body = el('div');
  panel.appendChild(body);

  const statusEl = el('div', {
    fontSize: '10px', opacity: '.75', marginTop: '4px', minHeight: '12px',
  }, 'pronto');
  const status = (msg, bad) => {
    statusEl.textContent = msg;
    statusEl.style.color = bad ? '#ff7b72' : '#8ee08e';
  };

  let minimized = false;
  minBtn.onclick = () => {
    minimized = !minimized;
    body.style.display = minimized ? 'none' : 'block';
    minBtn.textContent = minimized ? '+' : '−';
    panel.style.width = minimized ? (CFG.label.length * 8 + 26) + 'px' : '148px';
  };

  // arrastar
  (function drag() {
    let sx = 0, sy = 0, ox = 0, oy = 0, on = false;
    head.addEventListener('pointerdown', e => {
      on = true;
      sx = e.clientX; sy = e.clientY;
      const r = panel.getBoundingClientRect();
      ox = r.left; oy = r.top;
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', e => {
      if (!on) return;
      panel.style.left = Math.max(4, ox + e.clientX - sx) + 'px';
      panel.style.top = Math.max(4, oy + e.clientY - sy) + 'px';
      panel.style.right = 'auto';
    });
    head.addEventListener('pointerup', () => on = false);
  })();

  const mkBtn = (txt, bg) => el('button', {
    width: '100%', marginTop: '5px', padding: '8px', borderRadius: '6px',
    border: 'none', background: bg, color: '#fff', fontSize: '11px', fontWeight: '600',
  }, txt);

  const btnPhoto = mkBtn('Escolher foto', '#4CAF50');
  const btnReset = mkBtn('Centralizar', '#546E7A');
  const btnDel = mkBtn('Excluir / câmera real', '#f44336');
  btnDel.style.display = 'none';
  body.append(btnPhoto, btnReset, btnDel, statusEl);

  const grid = el('div', {
    display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
    gap: '3px', marginTop: '8px',
  });
  body.appendChild(grid);

  const arrow = (txt, fn) => {
    const b = el('button', {
      padding: '6px 0', background: '#444', color: '#fff',
      border: '1px solid #666', borderRadius: '4px', fontSize: '11px',
    }, txt);
    b.onclick = fn;
    return b;
  };
  const step = () => Math.round(S.canvas ? S.canvas.width / 144 : 5);
  const move = (dx, dy) => { S.offX += dx * step(); S.offY += dy * step(); };

  grid.append(
    el('div'),
    arrow('▲', () => move(0, -1)),
    el('div'),
    arrow('◀', () => move(-1, 0)),
    arrow('●', () => { S.offX = 0; S.offY = 0; }),
    arrow('▶', () => move(1, 0)),
    el('div'),
    arrow('▼', () => move(0, 1)),
    el('div'),
  );

  function slider(label, min, max, stp, val, fn) {
    const d = el('div', { marginTop: '6px' });
    const l = el('label', { fontSize: '10px', display: 'block' }, `${label}: ${val}`);
    const s = el('input', { width: '100%' });
    s.type = 'range';
    s.min = min; s.max = max; s.step = stp; s.value = val;
    s.oninput = () => { l.textContent = `${label}: ${s.value}`; fn(parseFloat(s.value)); };
    d.append(l, s);
    return d;
  }

  body.appendChild(slider('Zoom', 1, 2.5, 0.05, S.zoom, v => S.zoom = v));
  body.appendChild(slider('Ruído', 0, 40, 1, S.noise, v => S.noise = v));

  function toggle(label, val, fn) {
    const d = el('div', {
      marginTop: '6px', display: 'flex', justifyContent: 'space-between',
      alignItems: 'center', fontSize: '10px',
    });
    const c = el('input');
    c.type = 'checkbox';
    c.checked = val;
    c.onchange = () => fn(c.checked);
    d.append(el('span', null, label), c);
    return d;
  }

  body.appendChild(toggle('Espelhar', S.mirror, v => S.mirror = v));
  body.appendChild(toggle('Tremida', S.jitter, v => S.jitter = v));

  const resSel = el('select', {
    width: '100%', marginTop: '6px', padding: '4px', fontSize: '10px',
    background: '#222', color: '#fff', border: '1px solid #555', borderRadius: '4px',
  });
  [['720', '720×1280'], ['1080', '1080×1920'], ['480', '480×854']].forEach(([v, t]) => {
    const o = el('option', null, t);
    o.value = v;
    if (+v === CFG.res[1]) o.selected = true;
    resSel.appendChild(o);
  });
  resSel.onchange = () => {
    const h = parseInt(resSel.value, 10);
    CFG.res = [Math.round(h * 9 / 16 / 2) * 2, h];
    saveCfg();
    if (S.img) start();
  };
  body.appendChild(resSel);

  btnPhoto.onclick = () => {
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        S.img = img;
        btnDel.style.display = 'block';
        btnPhoto.textContent = 'Trocar foto';
        start();
      };
      img.onerror = () => status('imagem inválida', true);
      img.src = url;
    };
    input.click();
  };

  btnReset.onclick = () => { S.offX = 0; S.offY = 0; S.zoom = 1; };

  btnDel.onclick = () => {
    stop(false);
    S.img = null;
    btnDel.style.display = 'none';
    btnPhoto.textContent = 'Escolher foto';
    status('câmera real');
  };

  /* ---------------- montagem ---------------- */
  const open = () => {
    if (minimized) minBtn.click();
    panel.style.display = 'block';
  };
  const destroy = () => { stop(false); panel.remove(); delete window[NS]; };

  window[NS] = { open, destroy };

  const mount = () => {
    (document.body || document.documentElement).appendChild(panel);
    status('pronto');
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
})();
