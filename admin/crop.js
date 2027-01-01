// The rotate and crop screen. It only works out what to keep; admin.js then cuts the full-size photo.
// An edit is { turn, tilt, box }: quarter turns clockwise, then a free tilt in degrees, then the part to keep,
// as fractions of the turned photo's outline. A tilted photo is zoomed until it fills that outline
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
const SHAPES = [['Free', 0], ['Square', 1], ['4:5', 5 / 4], ['3:2', 3 / 2], ['16:9', 16 / 9]];
export const isPlain = e => !e || (!e.turn && !e.tilt && e.box.w > .999 && e.box.h > .999);

// How much a tilted w by h photo must grow so that no empty corner shows
export function zoomFor(tilt, w, h) {
  const a = Math.abs(tilt) * Math.PI / 180;
  return a ? (Math.cos(a) + Math.max(w / h, h / w) * Math.sin(a)) * 1.002 : 1;
}

export function crop(img, before) {
  return new Promise(done => {
    let turn = before?.turn || 0, tilt = before?.tilt || 0, box = { ...(before?.box || WHOLE) }, lock = 0, W = 1, H = 1;
    const view = el('canvas');
    // A smaller copy to draw from, so turning stays smooth with a big photo
    const small = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    const copy = el('canvas', { width: Math.round(img.naturalWidth * small), height: Math.round(img.naturalHeight * small) });
    copy.getContext('2d').drawImage(img, 0, 0, copy.width, copy.height);
    const frame = el('div', { className: 'frame', tabIndex: 0 }, ...['nw', 'ne', 'sw', 'se'].map(c => el('i', { className: c })));
    frame.setAttribute('role', 'group');
    frame.setAttribute('aria-label', 'Part to keep. Arrow keys move it, Shift and arrow keys resize it.');
    const sheet = el('div', { className: 'sheet' }, view, frame);
    const stage = el('div', { className: 'stage' }, sheet);
    const press = (text, onclick, className = 'plain') => el('button', { type: 'button', textContent: text, onclick, className });
    const shapes = SHAPES.map(([name, r]) => press(name, () => shape(r)));
    const slider = el('input', { type: 'range', min: -45, max: 45, step: .5, ariaLabel: 'Free rotate' });
    const degrees = el('output');
    slider.oninput = () => lean(Number(slider.value));
    const close = result => { resize.disconnect(); box_.close(); box_.remove(); done(result); };
    const box_ = el('dialog', { className: 'crop', ariaLabel: 'Rotate and crop' }, stage,
      el('div', { className: 'tools' },
        el('div', { className: 'keys' }, press('Rotate left', () => rotate(3)), press('Rotate right', () => rotate(1)), press('Reset', () => { turn = 0; tilt = 0; box = { ...WHOLE }; lock = 0; draw(); })),
        el('label', { className: 'lean' }, 'Free rotate', slider, degrees),
        el('div', { className: 'keys' }, ...shapes),
        el('div', { className: 'keys' }, press('Cancel', () => close(null)), press('Done', () => close({ turn, tilt, box }), 'pill'))));
    box_.addEventListener('cancel', e => { e.preventDefault(); close(null); });

    const place = () => {
      Object.assign(frame.style, { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` });
      shapes.forEach((b, i) => {
        const r = SHAPES[i][1], on = r ? Math.abs(Math.max(lock, 1 / lock) - r) < .001 : !lock;
        b.setAttribute('aria-pressed', on);
        // 3:2 reads 2:3 while it stands upright
        if (r > 1) b.textContent = (on ? lock < 1 : H > W) === (SHAPES[i][0] === '4:5') ? SHAPES[i][0] : SHAPES[i][0].split(':').reverse().join(':');
      });
    };
    function draw() {
      const side = turn % 2, w = side ? img.naturalHeight : img.naturalWidth, h = side ? img.naturalWidth : img.naturalHeight;
      const fit = Math.min((stage.clientWidth - 56) / w, (stage.clientHeight - 56) / h);
      W = w * fit; H = h * fit;
      sheet.style.width = `${W}px`; sheet.style.height = `${H}px`;
      const sharp = Math.min(2, devicePixelRatio);
      view.width = Math.round(W * sharp); view.height = Math.round(H * sharp);
      const ctx = view.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(view.width / 2, view.height / 2);
      ctx.rotate(turn * Math.PI / 2 + tilt * Math.PI / 180);
      const zoom = zoomFor(tilt, W, H);
      ctx.scale(zoom, zoom);
      const iw = side ? view.height : view.width, ih = side ? view.width : view.height;
      ctx.drawImage(copy, -iw / 2, -ih / 2, iw, ih);
      slider.value = tilt;
      degrees.textContent = `${tilt.toFixed(1).replace('.0', '')}°`;
      slider.setAttribute('aria-valuetext', `${tilt} degrees`);
      place();
    }
    // Close to level counts as level
    function lean(to) {
      tilt = Math.abs(to) < .75 ? 0 : Math.round(clamp(to, -45, 45) * 10) / 10;
      draw();
    }
    function rotate(by) {
      for (let i = 0; i < by; i++) box = { x: 1 - box.y - box.h, y: box.x, w: box.h, h: box.w };
      turn = (turn + by) % 4;
      if (lock && by % 2) lock = 1 / lock;
      draw();
    }
    // The biggest box of that shape. Pressing the same shape again turns it on its side
    function shape(r) {
      const same = r > 1 && lock && Math.abs(Math.max(lock, 1 / lock) - r) < .001;
      lock = same ? 1 / lock : r && (H > W ? 1 / r : r);
      if (lock) {
        const w = Math.min(W, H * lock), h = w / lock;
        box = { x: (1 - w / W) / 2, y: (1 - h / H) / 2, w: w / W, h: h / H };
      } else box = { ...WHOLE };
      place();
    }
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const move = (from, dx, dy) => { box = { ...from, x: clamp(from.x + dx / W, 0, 1 - from.w), y: clamp(from.y + dy / H, 0, 1 - from.h) }; place(); };
    // Drags one corner; the opposite one stays where it is
    function pull(from, corner, dx, dy) {
      const left = corner[1] === 'w', up = corner[0] === 'n', least = Math.min(56, W, H);
      const roomW = (left ? from.x + from.w : 1 - from.x) * W, roomH = (up ? from.y + from.h : 1 - from.y) * H;
      let w = clamp(from.w * W + (left ? -dx : dx), least, roomW), h = clamp(from.h * H + (up ? -dy : dy), least, roomH);
      if (lock) { w = Math.min(Math.max(w, h * lock), roomW, roomH * lock); h = w / lock; }
      w /= W; h /= H;
      box = { x: left ? from.x + from.w - w : from.x, y: up ? from.y + from.h - h : from.y, w, h };
      place();
    }
    // Follows one finger or the mouse until it lets go
    function follow(on, e, drag) {
      on.setPointerCapture(e.pointerId);
      const own = f => m => { if (m.pointerId === e.pointerId) f(m); };
      const stop = new AbortController();
      on.addEventListener('pointermove', own(drag), { signal: stop.signal });
      for (const n of ['pointerup', 'pointercancel']) on.addEventListener(n, own(() => stop.abort()), { signal: stop.signal });
    }
    frame.addEventListener('pointerdown', e => {
      e.stopPropagation();
      if (e.button) return;
      e.preventDefault();
      frame.focus({ preventScroll: true });
      const from = { ...box }, corner = e.target === frame ? '' : e.target.className, x = e.clientX, y = e.clientY;
      follow(frame, e, m => corner ? pull(from, corner, m.clientX - x, m.clientY - y) : move(from, m.clientX - x, m.clientY - y));
    });
    // Dragging anywhere outside the box, such as just past a corner, turns the photo around its middle
    stage.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      const r = sheet.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const angle = m => Math.atan2(m.clientY - cy, m.clientX - cx) * 180 / Math.PI;
      let last = angle(e), to = tilt;
      follow(stage, e, m => {
        const now = angle(m);
        to += ((now - last + 540) % 360) - 180;
        last = now;
        lean(to);
      });
    });
    frame.addEventListener('keydown', e => {
      const by = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
      if (!by) return;
      e.preventDefault();
      if (e.shiftKey) pull({ ...box }, 'se', ...by); else move({ ...box }, ...by);
    });
    const resize = new ResizeObserver(draw);
    document.body.append(box_);
    box_.showModal();
    resize.observe(stage);
  });
}
