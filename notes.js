/* =========================================================
   NOTES PAGE SETTINGS — tweak these numbers
   ========================================================= */
const MAX_OVERLAP = 0.2;     // at most 20% of any note can be covered by others
const SNAP_JITTER = 10;      // notes line up against the sides and each other, give or take this many px
const LOOSE = 40;            // how far below the highest spot a note may still land (more = messier)
const STRANDED = 1;          // a spot leaving a sliver no note fits counts as this much lower per px of sliver
const HOLE = 1;              // a spot leaving an empty hole above it counts as this much lower per px of hole
const HEADER_GAP = 20;      // space kept clear around the title, reload button and home link
const STRETCH_MAX = 560;     // notes may widen up to this many px to cover slivers beside them
const STRETCH_GROW = 1.5;    // and to at most this many times their own width

const LIFT_PX = 6;           // how far a note rises when you pick it up
const LIFT_SCALE = 0.015;    // and how much it grows (0.015 = 1.5%)

// springs: stiffness = how hard it pulls, damping = 1 means no wobble, lower wobbles more
const DRAG_SPRING = { stiffness: 520, damping: 0.9 };   // following the cursor
const RISE_SPRING = { stiffness: 90, damping: 0.78 };   // rising in when the page opens
const LIFT_SPRING = { stiffness: 420, damping: 0.72 };  // picking up / setting down

// the glide to new spots on reload: speeds up hard, cruises, then brakes gently
// so it stops right on the spot (no overshoot, no bounce back)
const GLIDE_ACCEL = 0.03;    // share of the trip spent speeding up (small = punchy start)
const GLIDE_BRAKE = 0.7;     // share of the trip spent slowing down (big = soft landing)
const GLIDE_SOFT = 2.5;      // how the brakes come on: 1 = steady, higher = drops speed early
                             // then creeps the last bit in (more damped)
const GLIDE_MS = { min: 420, max: 850, perPx: 0.4 };    // trip time grows with distance

// shadow: resting matches the slide (black 50%, 1.5px down, 3px blur), grows when picked up
const SHADOW_REST = { y: 1.5, blur: 3, alpha: 0.5 };
const SHADOW_LIFT = { y: 16, blur: 28, alpha: 0.28 };

const FOCUS_BLUR_PX = 2.5;   // how blurry everything else gets while a note is in focus

// the reload button, drawn dot by dot like a Doto letter
// (a ring two dots thick, corners cut by one dot, arrowhead four dots wide)
const RELOAD_DOTS = [
  '.....#.....',
  '.....##....',
  '.....###...',
  '..#######..',
  '.#######...',
  '##...##....',
  '##...#.....',
  '##.......##',
  '##.......##',
  '##.......##',
  '###.....###',
  '.#########.',
  '..#######..',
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
  // (cx, cy = the ring's middle; start = the angle just before the tail, 0° = pointing right)
  const cx = (cols - 1) / 2, cy = 7.5, start = -12;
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
  spring: RISE_SPRING,
  glide: null,                     // a reload trip in progress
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

// --- the header: the board starts level with the title, and notes keep clear of it ---
const title = document.querySelector('.page-title');
const homeLink = document.querySelector('.back');

function alignBoard() {
  const margin = parseFloat(getComputedStyle(board).marginTop);
  board.style.marginTop = (margin + title.offsetTop - board.offsetTop) + 'px';
}

// spots on the board no note may cover: the title + reload button, and the home link
// (offsets, not on-screen boxes, so the fade-up slide doesn't throw them off)
function keepOuts() {
  const bx = board.offsetLeft, by = board.offsetTop, g = HEADER_GAP;
  const box = (x, y, w, h) => ({ x: x - g, y: y - g, w: w + 2 * g, h: h + 2 * g });
  const range = document.createRange();
  range.selectNodeContents(title);
  const titleRight = range.getBoundingClientRect().right - board.getBoundingClientRect().left;
  const headRight = Math.max(titleRight, reloadButton.offsetLeft - bx + reloadButton.offsetWidth);
  const headBottom = reloadButton.offsetTop - by + reloadButton.offsetHeight;
  return [
    box(0, 0, headRight, headBottom),
    box(homeLink.offsetLeft - bx, homeLink.offsetTop - by, homeLink.offsetWidth, homeLink.offsetHeight),
  ];
}

// could note p move to box c (same size or bigger) without breaking the overlap limits?
function fitsAt(placed, blocked, p, c) {
  if (c.w !== p.w) c = { ...c, h: p.h * p.w / c.w };   // a wider note gets shorter
  if (blocked.some(b => overlapArea(c, b))) return false;
  let mine = 0;
  for (const q of placed) {
    if (q === p) continue;
    const o = overlapArea(c, q);
    if (!o) continue;
    mine += o;
    const qCovered = placed.reduce((s, r) => s + (r === q || r === p ? 0 : overlapArea(q, r)), 0);
    if (qCovered + o > MAX_OVERLAP * q.w * q.h) return false;
  }
  return mine <= MAX_OVERLAP * c.w * c.h;
}

// widen notes into the empty space beside them (against the board's sides or between notes),
// so those gaps get covered too. a note too far from the board's side to reach it
// slides over to the side instead, and the note beside it widens into what it leaves.
function stretch(placed, blocked) {
  for (const p of [...placed].sort(() => Math.random() - 0.5)) {
    let l = p.x, r = boardW - p.x - p.w, lWall = true, rWall = true;
    for (const q of [...blocked, ...placed]) {
      if (q === p || q.y >= p.y + p.h || q.y + q.h <= p.y) continue;   // not beside it
      if (q.x + q.w <= p.x + 1) { if (p.x - q.x - q.w < l) { l = p.x - q.x - q.w; lWall = false; } }
      else if (q.x >= p.x + p.w - 1) { if (q.x - p.x - p.w < r) { r = q.x - p.x - p.w; rWall = false; } }
    }
    const gl = l > 1 ? l : 0, gr = r > 1 ? r : 0;
    const room = Math.max(0, Math.min(boardW, STRETCH_MAX, Math.round(p.w0 * STRETCH_GROW)) - p.w);
    // [grow left, grow right, slide] to try, best first
    const tries = [[gl, gr, 0]];
    const sides = [[gl, 0, 0], [0, gr, 0], [Math.min(gl, room), 0, 0], [0, Math.min(gr, room), 0]];
    if (Math.random() < 0.5) sides.reverse();
    tries.push(...sides);
    if (lWall && gl > room) tries.push([room, 0, gl - room], [0, 0, gl]);         // over to the left side
    if (rWall && gr > room) tries.push([0, room, -(gr - room)], [0, 0, -gr]);     // over to the right side
    for (const [addL, addR, slide] of tries) {
      if (!(addL || addR || slide) || addL + addR > room) continue;
      const c = { x: p.x - addL - slide, y: p.y, w: p.w + addL + addR, h: p.h };
      if (fitsAt(placed, blocked, p, c)) { p.x = c.x; p.w = c.w; break; }
    }
  }
}

// tidy the pile: notes float up into any hole above them, as long as the overlap limits hold
function settle(placed, blocked) {
  const fits = (p, x, y) => fitsAt(placed, blocked, p, { x, y, w: p.w, h: p.h });
  for (let round = 0; round < 2; round++) {
    for (const p of [...placed].sort((a, b) => a.y - b.y)) {
      // up into a hole: the highest spot it fits, then nudge up until it touches
      const ys = [0, ...[...blocked, ...placed].filter(q => q !== p).map(q => q.y + q.h)]
        .filter(y => y < p.y).sort((a, b) => a - b);
      const hole = ys.find(y => fits(p, p.x, y));
      if (hole !== undefined) p.y = hole;
      while (p.y >= 4 && fits(p, p.x, p.y - 4)) p.y -= 4;
    }
  }
}

// scatter the notes into a loose pile that settles upward. each step, every note left tries
// spots lined up against the board's sides, the header and the notes already down (give or
// take a few px), and the highest spot wins, so the top beside the title fills first.
// a spot that leaves a gap beside it too narrow for any note counts as that much lower,
// so the notes that fit snugly across get picked and the sides and middle stay filled.
function scatter() {
  alignBoard();
  boardW = board.clientWidth;
  notes.forEach(n => {
    n.w = noteWidth(n.el);
    n.el.style.width = n.w + 'px';
  });
  notes.forEach(n => { n.h = n.el.offsetHeight; });

  const blocked = keepOuts();
  const jitter = () => (Math.random() - 0.5) * 2 * SNAP_JITTER;
  const placed = [];
  let left = [...notes];

  // how much empty space this spot strands on its left and right (too narrow for a note);
  // a sliver against the board's own side counts double, so leftovers end up between notes
  // (checked at a few heights down the note, averaged, so a tall note beside something short counts too)
  function stranded(c, edges, minW) {
    let total = 0;
    for (let i = 0; i < 4; i++) {
      const y = c.y + (i + 0.5) * c.h / 4;
      let l = c.x, r = boardW - c.x - c.w, lSide = 2, rSide = 2;
      for (const e of edges) {
        if (e.y > y || e.y + e.h <= y) continue;   // not beside it at this height
        if (e.x < c.x && c.x - e.x - e.w < l) { l = Math.max(0, c.x - e.x - e.w); lSide = 1; }
        if (e.x + e.w > c.x + c.w && e.x - c.x - c.w < r) { r = Math.max(0, e.x - c.x - c.w); rSide = 1; }
      }
      total += (l > 1 && l < minW ? l * lSide : 0) + (r > 1 && r < minW ? r * rSide : 0);
    }
    return total / 4;
  }
  // how tall the empty hole between this spot and whatever is above it is, on average
  function holeAbove(c, edges) {
    let total = 0;
    for (let i = 0; i < 6; i++) {
      const x = c.x + (i + 0.5) * c.w / 6;
      let top = 0;
      for (const e of edges) {
        if (x < e.x || x >= e.x + e.w) continue;
        const bottom = e.y + e.h;
        if (bottom <= c.y && bottom > top) top = bottom;
        else if (e.y < c.y && bottom > c.y) { top = c.y; break; }   // tucked under this one
      }
      total += c.y - top;
    }
    return total / 6;
  }

  while (left.length) {
    const edges = [...blocked, ...placed];
    const minW = Math.min(...left.map(n => n.w));
    const ys = [0, ...edges.map(e => e.y + e.h)];
    let best = null;
    for (const n of left) {
      const xMax = Math.max(0, boardW - n.w);
      // lines a note can sit against: the board's sides, the header, the notes already down
      const xs = [0, xMax, ...edges.flatMap(e => [e.x + e.w, e.x - n.w])]
        .filter(x => x >= -1 && x <= xMax + 1);
      xs.push(Math.random() * xMax);                 // and one anywhere
      for (const x0 of xs) {
        const x = Math.min(Math.max(x0 + jitter(), 0), xMax);
        for (const y0 of ys) {
          const y = Math.max(0, y0 + jitter());
          let score = y + Math.random() * LOOSE;     // highest wins, give or take LOOSE px
          if (best && score >= best.score) continue;
          const c = { x, y, w: n.w, h: n.h };
          if (blocked.some(b => overlapArea(c, b))) continue;
          let mine = 0, ok = true;
          for (const p of placed) {
            const o = overlapArea(c, p);
            if (!o) continue;
            mine += o;
            if (p.covered + o > MAX_OVERLAP * p.w * p.h) { ok = false; break; }
          }
          if (!ok || mine > MAX_OVERLAP * n.w * n.h) continue;
          score += stranded(c, edges, minW) * STRANDED;
          if (best && score >= best.score) continue;
          score += holeAbove(c, edges) * HOLE;
          if (best && score >= best.score) continue;
          best = { ...c, mine, score, note: n };
        }
      }
    }
    if (!best) {   // nothing fit anywhere: put the next note under everything
      const n = left[0];
      best = { x: Math.random() * Math.max(0, boardW - n.w), y: Math.max(0, ...edges.map(e => e.y + e.h)),
               w: n.w, h: n.h, mine: 0, note: n };
    }
    // record how much each note is now covered
    for (const p of placed) p.covered += overlapArea(best, p);
    placed.push({ ...best, w0: best.w, covered: best.mine });
    best.note.tx = best.x; best.note.ty = best.y;
    left = left.filter(n => n !== best.note);
  }
  settle(placed, blocked);
  // on wide screens, widen notes into the gaps left over (they get shorter, so settle again)
  if (boardW >= 600) {
    for (let pass = 0; pass < 3; pass++) {
      stretch(placed, blocked);
      placed.forEach(p => { p.note.w = p.w; p.note.el.style.width = p.w + 'px'; });
      placed.forEach(p => { p.note.h = p.h = p.note.el.offsetHeight; });
      settle(placed, blocked);
    }
  }
  placed.forEach(p => { p.note.tx = p.x; p.note.ty = p.y; });
  const H = Math.max(...placed.map(p => p.y + p.h));

  boardH = H;
  board.style.height = Math.ceil(H) + 'px';

  // shuffle which note sits on top too
  [...notes].sort(() => Math.random() - 0.5).forEach((n, i) => {
    n.el.style.zIndex = i + 1;
  });
  topZ = notes.length;
}

// --- motion ---
// speed profile: ramp up over GLIDE_ACCEL, cruise, then brake over GLIDE_BRAKE with
// speed = top * (time left / brake time)^GLIDE_SOFT, which lands at exactly zero speed.
// returns [share of the distance covered, speed as a multiple of the average speed]
function glideCurve(t) {
  const a = GLIDE_ACCEL, d = GLIDE_BRAKE, k = GLIDE_SOFT;
  const top = 1 / (1 - a / 2 - d + d / (k + 1));
  if (t <= 0) return [0, 0];
  if (t >= 1) return [1, 0];
  if (t < a) return [top * t * t / (2 * a), top * t / a];
  if (t <= 1 - d) return [top * (a / 2 + t - a), top];
  const q = (1 - t) / d;
  return [1 - top * d / (k + 1) * Math.pow(q, k + 1), top * Math.pow(q, k)];
}

function startGlide(n, now) {
  const dist = Math.hypot(n.tx - n.x, n.ty - n.y);
  if (dist < 0.5) { n.glide = null; return; }
  n.glide = {
    x0: n.x, y0: n.y, t0: now,
    dur: Math.min(Math.max(GLIDE_MS.min + dist * GLIDE_MS.perPx, GLIDE_MS.min), GLIDE_MS.max),
  };
}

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
  const mix = (a, b) => (a + (b - a) * l).toFixed(2);
  n.el.style.boxShadow = `0 ${mix(SHADOW_REST.y, SHADOW_LIFT.y)}px ` +
    `${mix(SHADOW_REST.blur, SHADOW_LIFT.blur)}px rgba(0, 0, 0, ${mix(SHADOW_REST.alpha, SHADOW_LIFT.alpha)})`;
}

function tick(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  let moving = false;
  for (const n of notes) {
    // a few small steps per frame keeps stiff springs steady
    const steps = 4, h = dt / steps;
    if (n.glide) {
      // reload trip: position comes straight from the speed profile
      const g = n.glide, t = (now - g.t0) / g.dur;
      const [p, v] = glideCurve(t);
      n.x = g.x0 + (n.tx - g.x0) * p;
      n.y = g.y0 + (n.ty - g.y0) * p;
      n.vx = (n.tx - g.x0) * v / g.dur * 1000;   // kept so a grab mid-trip hands off smoothly
      n.vy = (n.ty - g.y0) * v / g.dur * 1000;
      if (t >= 1) n.glide = null;
    }
    for (let s = 0; s < steps; s++) {
      if (!n.glide) {
        [n.x, n.vx] = stepSpring(n.x, n.vx, n.tx, n.spring, h);
        [n.y, n.vy] = stepSpring(n.y, n.vy, n.ty, n.spring, h);
      }
      [n.lift, n.liftV] = stepSpring(n.lift, n.liftV, n.liftT, LIFT_SPRING, h);
    }
    const still = !n.glide &&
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
    n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0; n.glide = null;
    render(n);
  });
}

// --- focus: clicking a note blurs everything behind it ---
const veil = document.createElement('div');
veil.className = 'focus-veil';
veil.style.setProperty('--focus-blur', FOCUS_BLUR_PX + 'px');
document.body.appendChild(veil);
let focused = null;

function focusNote(n) {
  if (focused && focused !== n) focused.el.classList.remove('focused');
  focused = n;
  veil.style.zIndex = ++topZ;       // over every other note...
  n.el.style.zIndex = ++topZ;       // ...and under this one
  n.el.classList.add('focused');
  veil.classList.add('on');
}

function unfocus() {
  if (!focused) return;
  focused.el.classList.remove('focused');
  focused = null;
  veil.classList.remove('on');
}

veil.addEventListener('pointerdown', unfocus);
addEventListener('keydown', e => { if (e.key === 'Escape') unfocus(); });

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
    focusNote(n);                 // clicking brings it to the top and blurs the rest
    n.glide = null;               // grabbed mid-trip: take over from where it is
    n.tx = n.x; n.ty = n.y;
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
  unfocus();
  scatter();
  if (reduceMotion) snapAll();
  else { const now = performance.now(); notes.forEach(n => startGlide(n, now)); }
  wake();
});

// a much wider or narrower window gets a fresh scatter
let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (Math.abs(board.clientWidth - boardW) < 2) return;
    unfocus();
    scatter();
    const now = performance.now();
    notes.forEach(n => startGlide(n, now));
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
// the title's font can arrive late and nudge the header: keep the board level with it
if (document.fonts) document.fonts.ready.then(alignBoard);
