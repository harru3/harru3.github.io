/* =========================================================
   NOTES PAGE SETTINGS — tweak these numbers
   ========================================================= */
const MAX_OVERLAP = 0.2;     // at most 20% of any note can be covered by others
const DENSITY = 0.6;         // how much of the board the notes fill at the start (0-1)
const PHONE_DENSITY = 0.9;   // same, on phones (notes are nearly full width there)
const PICK_FROM = 4;         // of the spots that fit, pick the least-covered of this many

const LIFT_PX = 6;           // how far a note rises when you pick it up
const LIFT_SCALE = 0.015;    // and how much it grows (0.015 = 1.5%)

// springs: stiffness = how hard it pulls, damping = 1 means no wobble, lower wobbles more
const DRAG_SPRING = { stiffness: 520, damping: 0.9 };   // following the cursor
const SHUFFLE_SPRING = { stiffness: 90, damping: 0.78 }; // gliding to new spots
const LIFT_SPRING = { stiffness: 420, damping: 0.72 };  // rising / settling

// the reload button, drawn dot by dot like a Doto letter
// (Doto: 1-dot strokes on a square grid, corners cut by one dot)
const RELOAD_DOTS = [
  '....#....',
  '....##...',
  '..#####..',
  '.#..##...',
  '#...#....',
  '#........',
  '#.......#',
  '#.......#',
  '#.......#',
  '.#.....#.',
  '..#####..',
];

/* ========================================================= */

const board = document.querySelector('.board');
const reloadButton = document.querySelector('.reload');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- the reload button's dots ---
(function drawReload() {
  const svg = reloadButton.querySelector('svg');
  const rows = RELOAD_DOTS.length, cols = RELOAD_DOTS[0].length;
  svg.setAttribute('viewBox', `0 0 ${cols * 10} ${rows * 10}`);
  reloadButton.style.setProperty('--cols', cols);
  reloadButton.style.setProperty('--rows', rows);
  // number the dots along the arrow's path (tail → around → arrowhead) so they can ripple in order
  const cx = (cols - 1) / 2, cy = 6, start = 15;
  const dots = [];
  RELOAD_DOTS.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '#') return;
    let angle = Math.atan2(y - cy, x - cx) * 180 / Math.PI;
    angle = (angle - start + 720) % 360;
    dots.push({ x, y, angle });
  }));
  dots.sort((a, b) => a.angle - b.angle);
  svg.innerHTML = dots.map((d, i) =>
    `<circle cx="${d.x * 10 + 5}" cy="${d.y * 10 + 5}" r="3.75" style="--i:${i}"/>`).join('');
})();

// --- the notes ---
const notes = [...board.querySelectorAll('.note')].map(el => ({
  el,
  w: 0, h: 0,
  x: 0, y: 0, vx: 0, vy: 0,       // where it is now, and how fast it's moving
  tx: 0, ty: 0,                    // where it's heading
  lift: 0, liftV: 0, liftT: 0,     // 0 = resting, 1 = picked up
  spring: SHUFFLE_SPRING,
}));

let topZ = notes.length;
let boardW = 0, boardH = 0;

// note width grows a little with how much it says
function noteWidth(el) {
  const len = el.textContent.trim().length;
  const w = Math.round(230 + Math.sqrt(len) * 5.5);
  const cap = boardW < 600 ? boardW * 0.86 : boardW;   // leave phones some sideways wiggle
  return Math.round(Math.min(Math.max(w, 240), 460, cap));
}

function overlapArea(a, b) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

// scatter every note at random, keeping each one at least 80% uncovered
function scatter() {
  boardW = board.clientWidth;
  notes.forEach(n => {
    n.w = noteWidth(n.el);
    n.el.style.width = n.w + 'px';
  });
  notes.forEach(n => { n.h = n.el.offsetHeight; });

  const area = notes.reduce((s, n) => s + n.w * n.h, 0);
  const boardTop = board.getBoundingClientRect().top + scrollY;
  let H = Math.max(innerHeight - boardTop - 40, area / (boardW < 600 ? PHONE_DENSITY : DENSITY) / boardW);
  const order = [...notes].sort((a, b) => b.w * b.h - a.w * a.h); // biggest first

  for (let attempt = 0; attempt < 60; attempt++) {
    const placed = [];
    let failed = false;
    for (const n of order) {
      let best = null, found = 0;
      for (let t = 0; t < 600 && found < PICK_FROM; t++) {
        const c = {
          x: Math.random() * Math.max(0, boardW - n.w),
          y: Math.random() * Math.max(0, H - n.h),
          w: n.w, h: n.h,
        };
        let mine = 0, ok = true;
        for (const p of placed) {
          const o = overlapArea(c, p);
          if (!o) continue;
          mine += o;
          if (p.covered + o > MAX_OVERLAP * p.w * p.h) { ok = false; break; }
        }
        if (!ok || mine > MAX_OVERLAP * n.w * n.h) continue;
        found++;
        if (!best || mine < best.mine) best = { ...c, mine };
      }
      if (!best) { failed = true; break; }
      // record how much each note is now covered
      for (const p of placed) p.covered += overlapArea(best, p);
      placed.push({ ...best, covered: best.mine, note: n });
    }
    if (!failed) {
      placed.forEach(p => { p.note.tx = p.x; p.note.ty = p.y; });
      break;
    }
    H *= 1.08;   // too crowded: give the board a bit more room and try again
  }

  boardH = H;
  board.style.height = Math.ceil(H) + 'px';

  // shuffle which note sits on top too
  [...notes].sort(() => Math.random() - 0.5).forEach((n, i) => {
    n.el.style.zIndex = i + 1;
  });
  topZ = notes.length;
}

// --- motion ---
function stepSpring(pos, vel, target, spring, dt) {
  const k = spring.stiffness;
  const c = 2 * Math.sqrt(k) * spring.damping;
  vel += (k * (target - pos) - c * vel) * dt;
  return [pos + vel * dt, vel];
}

let running = false, last = 0;

function render(n) {
  const l = Math.max(0, n.lift);
  const y = n.y - l * LIFT_PX;
  n.el.style.transform =
    `translate3d(${n.x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${(1 + l * LIFT_SCALE).toFixed(4)})`;
  // shadow grows with the lift
  n.el.style.boxShadow =
    `0 ${(7.5 + l * 16).toFixed(2)}px ${(12 + l * 26).toFixed(2)}px rgba(89, 89, 89, ${(0.5 - l * 0.12).toFixed(3)})`;
}

function tick(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  let moving = false;
  for (const n of notes) {
    // a few small steps per frame keeps stiff springs steady
    const steps = 4, h = dt / steps;
    for (let s = 0; s < steps; s++) {
      [n.x, n.vx] = stepSpring(n.x, n.vx, n.tx, n.spring, h);
      [n.y, n.vy] = stepSpring(n.y, n.vy, n.ty, n.spring, h);
      [n.lift, n.liftV] = stepSpring(n.lift, n.liftV, n.liftT, LIFT_SPRING, h);
    }
    const still =
      Math.abs(n.tx - n.x) < 0.05 && Math.abs(n.ty - n.y) < 0.05 && Math.abs(n.vx) < 0.5 &&
      Math.abs(n.vy) < 0.5 && Math.abs(n.liftT - n.lift) < 0.001 && Math.abs(n.liftV) < 0.01;
    if (still) {
      n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0; n.lift = n.liftT; n.liftV = 0;
    } else {
      moving = true;
    }
    render(n);
  }
  if (moving || held) requestAnimationFrame(tick);
  else running = false;
}

function wake() {
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(tick);
}

function snapAll() {
  notes.forEach(n => {
    n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0;
    render(n);
  });
}

// --- dragging ---
let held = null, grabX = 0, grabY = 0, pointerX = 0, pointerY = 0;

function followPointer() {
  if (!held) return;
  const r = board.getBoundingClientRect();
  held.tx = Math.min(Math.max(pointerX - r.left - grabX, 0), boardW - held.w);
  held.ty = Math.min(Math.max(pointerY - r.top - grabY, 0), boardH - held.h);
}

notes.forEach(n => {
  n.el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    held = n;
    n.el.setPointerCapture(e.pointerId);
    n.el.classList.add('held');
    n.el.style.zIndex = ++topZ;   // clicking brings it to the top
    n.spring = DRAG_SPRING;
    n.liftT = 1;
    const r = board.getBoundingClientRect();
    grabX = e.clientX - r.left - n.tx;
    grabY = e.clientY - r.top - n.ty;
    pointerX = e.clientX; pointerY = e.clientY;
    wake();
  });

  n.el.addEventListener('pointermove', e => {
    if (held !== n) return;
    pointerX = e.clientX; pointerY = e.clientY;
    followPointer();
  });

  const drop = () => {
    if (held !== n) return;
    held = null;
    n.el.classList.remove('held');
    n.liftT = 0;
    wake();
  };
  n.el.addEventListener('pointerup', drop);
  n.el.addEventListener('pointercancel', drop);
  n.el.addEventListener('lostpointercapture', drop);
});

// keep a held note under the cursor while the page scrolls
addEventListener('scroll', followPointer, { passive: true });

// --- reload: scatter again and glide everything to the new spots ---
reloadButton.addEventListener('click', () => {
  reloadButton.classList.remove('spin');
  void reloadButton.offsetWidth;          // restart the ripple
  reloadButton.classList.add('spin');
  notes.forEach(n => { n.spring = SHUFFLE_SPRING; });
  scatter();
  if (reduceMotion) snapAll();
  wake();
});

// a much wider or narrower window gets a fresh scatter
let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (Math.abs(board.clientWidth - boardW) < 2) return;
    notes.forEach(n => { n.spring = SHUFFLE_SPRING; });
    scatter();
    wake();
  }, 200);
});

// --- first scatter: notes rise into place one after another ---
scatter();
const RISE_PX = reduceMotion ? 0 : 40;
[...notes].sort((a, b) => a.ty - b.ty).forEach((n, i) => {
  const delay = 200 + i * 35;
  const ty = n.ty;
  n.x = n.tx;
  n.y = n.ty = ty + RISE_PX;
  render(n);
  n.el.style.transitionDelay = delay + 'ms';   // fade in...
  setTimeout(() => {                            // ...as it rises into place
    if (n.ty === ty + RISE_PX) n.ty = ty;
    wake();
  }, delay);
});
requestAnimationFrame(() => board.classList.add('shown'));
