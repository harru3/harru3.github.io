/* =========================================================
   KOI SETTINGS — tweak these numbers
   ========================================================= */
const KOI_LENGTH = 400;       // px from nose to tail tip
const KOI_TAIL = 0.7;         // tail size compared to the reference photo (0.7 = 30% smaller)
const KOI_COLOR = '#a1a1a1';  // dot colour
const KOI_SPACING = 6;        // px between dot centres (main page is ~8.4)
const KOI_DOT = 0.9;          // biggest dot, as a fraction of spacing (1 = dots touch)
const KOI_GRID_ANGLE = 45;    // degrees the dot grid is rotated (same as the main page)
const KOI_SPEED = 30;         // px per second when cruising
const KOI_STILL = 0.35;       // fraction of the time it stays still
const KOI_RIPPLES = true;     // tiny ripples while it swims
const KOI_MIN_MARGIN = 320;   // hide the koi when the empty margin is narrower than this (px)
const KOI_EDGE_FADE = 70;     // px over which the koi fades out near the cards

/* ========================================================= */

(function () {
  const canvas = document.createElement('canvas');
  canvas.className = 'halftone koi';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- fish proportions (from the photo: body ~55%, tail ~45% of the length) ---
  const L = KOI_LENGTH;
  const B = L * 0.55 / (0.55 + 0.45 * KOI_TAIL);   // nose to tail base
  const T = L - B;                                 // tail length
  const WM = 0.18 * B;                             // half-width at the shoulders
  const N = 30;                                    // spine segments
  const SEG = L / N;

  const spacing = KOI_SPACING;
  const maxR = spacing * KOI_DOT * 0.5;
  const gA = KOI_GRID_ANGLE * Math.PI / 180;
  const gCos = Math.cos(gA), gSin = Math.sin(gA);

  const rand = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, t) => a + (b - a) * t;
  function smoothstep(a, b, x) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // half-width of the body at distance a from the nose
  function bodyHalf(a) {
    const u = a / B;
    if (u <= 0 || u > 1) return 0;
    if (u <= 0.36) { const k = (0.36 - u) / 0.36; return WM * Math.pow(1 - k * k, 0.6); } // round head
    return WM * (0.24 + 0.76 * Math.pow(Math.cos(Math.PI / 2 * (u - 0.36) / 0.64), 1.3)); // long taper
  }

  // --- state ---
  let W = 0, H = 0, dpr = 1;
  let edge = 0;                  // right edge of the page content
  let zone = null;               // where the head may wander
  let active = false;
  const chain = [];              // spine points, chain[0] = nose
  const P = [];                  // spine with the swimming wave added
  for (let i = 0; i <= N; i++) { chain.push({ x: 0, y: 0 }); P.push({ x: 0, y: 0 }); }
  let heading = 0, speed = 0, cruise = KOI_SPEED, swimAmt = 0;
  let mode = 'swim', modeEnd = 0, target = { x: 0, y: 0 };
  let phase = 0, finPhase = 0, wanderSeed = Math.random() * 100;
  let ripples = [], nextRipple = 0;
  let now = 0, last = 0, fade = 0;

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    edge = 0;
    document.querySelectorAll('.page > *:not(.back)').forEach(el => {
      edge = Math.max(edge, el.getBoundingClientRect().right);
    });
    const was = active;
    active = W - edge >= KOI_MIN_MARGIN && H >= 300;
    zone = { x0: edge + 40, x1: W - 30, y0: 30, y1: H - 30 };
    if (active && (!was || chain[0].x < zone.x0 || chain[0].x > zone.x1 || chain[0].y > zone.y1)) spawn();
  }

  function pickTarget() {
    const inset = L * 0.35;
    let a = zone.x0 + inset, b = zone.x1 - inset;
    if (a > b) a = b = (zone.x0 + zone.x1) / 2;
    let c = zone.y0 + inset, d = zone.y1 - inset;
    if (c > d) c = d = (zone.y0 + zone.y1) / 2;
    // somewhere not too close to where it is now
    for (let tries = 0; tries < 8; tries++) {
      target = { x: rand(a, b), y: rand(c, d) };
      if (Math.hypot(target.x - chain[0].x, target.y - chain[0].y) > L * 0.5) break;
    }
  }

  function spawn() {
    const x = lerp(zone.x0, zone.x1, rand(0.35, 0.65));
    const y = lerp(zone.y0, zone.y1, rand(0.3, 0.7));
    heading = rand(0, Math.PI * 2);
    for (let i = 0; i <= N; i++) {
      chain[i].x = x - Math.cos(heading) * SEG * i;
      chain[i].y = y - Math.sin(heading) * SEG * i;
    }
    mode = 'swim';
    modeEnd = now + rand(3, 6);
    speed = 0;
    pickTarget();
  }

  function addRipple(x, y, size) {
    if (KOI_RIPPLES) ripples.push({ x, y, born: now, size });
  }

  // --- movement ---
  function update(dt) {
    // swim / pause, so that about KOI_STILL of the time is spent still
    if (now > modeEnd) {
      if (mode === 'swim') {
        mode = 'still';
        modeEnd = now + rand(3, 6.5);   // ~1s of that is gliding to a stop
      } else {
        mode = 'swim';
        const meanSwim = Math.max(2, 3.6 * (1 - KOI_STILL) / KOI_STILL - 1.1);
        modeEnd = now + meanSwim * rand(0.6, 1.4);
        cruise = KOI_SPEED * rand(0.7, 1.2);
        pickTarget();
        addRipple(P[N - 4].x, P[N - 4].y, 0.8);   // tail flick as it sets off
      }
    }

    const want = mode === 'swim' ? cruise : 0;
    speed += (want - speed) * Math.min(1, dt * (mode === 'swim' ? 0.7 : 2));
    swimAmt = Math.min(1, speed / KOI_SPEED);

    const head = chain[0];
    const turnR = L * 0.4;    // tightest turning circle (radius)
    const toTarget = Math.hypot(target.x - head.x, target.y - head.y);
    let diff = Math.atan2(target.y - head.y, target.x - head.x) - heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // heading for the edge of its area: turn back toward the middle early
    const ax = head.x + Math.cos(heading) * turnR * 1.3, ay = head.y + Math.sin(heading) * turnR * 1.3;
    if (ax < zone.x0 || ax > zone.x1 || ay < zone.y0 || ay > zone.y1) {
      target = { x: (zone.x0 + zone.x1) / 2, y: (zone.y0 + zone.y1) / 2 };
      diff = Math.atan2(target.y - head.y, target.x - head.x) - heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    }
    // reached it, or it's too close behind to turn toward without circling: pick another
    else if (toTarget < 50 || (Math.abs(diff) > 1.2 && toTarget < turnR * 2.2)) pickTarget();

    // steer gently toward the target, with a little wander
    // already past the edge: turn back harder
    const outside = head.x < zone.x0 || head.x > zone.x1 || head.y < zone.y0 || head.y > zone.y1;
    const maxTurn = dt * speed / (outside ? turnR * 0.6 : turnR);
    heading += Math.max(-maxTurn, Math.min(maxTurn, diff));
    heading += Math.sin(now * 0.37 + wanderSeed) * 0.12 * dt * swimAmt;

    head.x += Math.cos(heading) * speed * dt;
    head.y += Math.sin(heading) * speed * dt;

    // the rest of the body follows the nose
    for (let i = 1; i <= N; i++) {
      const p = chain[i - 1], q = chain[i];
      const dx = q.x - p.x, dy = q.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      q.x = p.x + dx / d * SEG;
      q.y = p.y + dy / d * SEG;
    }

    // tail beat and fin paddling (slow when still, quicker when swimming)
    phase += dt * Math.PI * 2 * (0.3 + 0.8 * swimAmt);
    finPhase += dt * Math.PI * 2 * 0.45;

    // tiny ripples from the nose while swimming
    if (swimAmt > 0.35 && now > nextRipple) {
      addRipple(head.x + Math.cos(heading) * 8, head.y + Math.sin(heading) * 8, 0.6 + 0.4 * swimAmt);
      nextRipple = now + rand(0.8, 1.4);
    }
    ripples = ripples.filter(r => now - r.born < 2);
  }

  // spine with a travelling wave, stronger toward the tail
  function bendSpine() {
    for (let i = 0; i <= N; i++) {
      const a = chain[Math.max(0, i - 1)], b = chain[Math.min(N, i + 1)];
      let tx = a.x - b.x, ty = a.y - b.y;
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const s = i / N;
      const amp = L * 0.03 * Math.pow(Math.max(0, (s - 0.2) / 0.8), 1.6) * (0.35 + 0.65 * swimAmt);
      const off = amp * Math.sin(phase - s * 5.5);
      P[i].x = chain[i].x - ty * off;
      P[i].y = chain[i].y + tx * off;
    }
  }

  // position, forward direction and left normal at distance a from the nose
  function frameAt(a) {
    const k = Math.min(N - 1, Math.max(0, Math.floor(a / SEG)));
    const t = a / SEG - k;
    const p = P[k], q = P[k + 1];
    let fx = p.x - q.x, fy = p.y - q.y;
    const fl = Math.hypot(fx, fy) || 1;
    fx /= fl; fy /= fl;
    return { x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t), fx, fy, nx: -fy, ny: fx };
  }

  // --- fins (each in its own little frame, attached to the body) ---
  function makeFins() {
    const fins = [];
    const add = (a, len, spreadStill, spreadSwim, strength, paddle) => {
      const f = frameAt(a);
      for (const side of [1, -1]) {
        const th = lerp(spreadStill, spreadSwim, swimAmt)
                 + paddle * Math.sin(finPhase + side * 0.7) * (1 - 0.6 * swimAmt);
        const c = Math.cos(th), s = Math.sin(th);
        // direction out from the body (backward, swung out by th), and across it
        const dx = -f.fx * c + side * f.nx * s, dy = -f.fy * c + side * f.ny * s;
        const px = -f.fx * s - side * f.nx * c, py = -f.fy * s - side * f.ny * c;
        const off = bodyHalf(a) * 0.7 * side;
        fins.push({ x: f.x + f.nx * off, y: f.y + f.ny * off, dx, dy, px, py, len, strength });
      }
    };
    add(0.3 * B, 0.42 * B, 0.85, 0.45, 0.6, 0.14);    // pectoral fins (big, near the head)
    add(0.64 * B, 0.27 * B, 0.7, 0.4, 0.45, 0.1);     // pelvic fins
    return fins;
  }

  function finDensity(fin, qx, qy) {
    const vx = qx - fin.x, vy = qy - fin.y;
    const x = vx * fin.dx + vy * fin.dy;
    if (x <= 0) return 0;
    const u = x / fin.len;
    const y = vx * fin.px + vy * fin.py - 0.3 * x * u;    // fin curves back as it goes out
    // narrow at the root, a broad fan toward the end
    const hw = fin.len * 0.3 * Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, u), 2.2)), 0.5);
    if (hw <= 0) return 0;
    const dn = y / hw;
    if (Math.abs(dn) >= 1) return 0;
    const uMax = 1 + 0.07 * Math.sin(dn * 9 + finPhase);   // ragged edge
    if (u >= uMax) return 0;
    return fin.strength * (1 - 0.75 * u / uMax)
         * (0.75 + 0.25 * Math.cos(dn * Math.PI * 4))      // fin rays
         * smoothstep(1, 0.7, Math.abs(dn))
         * smoothstep(uMax, uMax - 0.12, u);
  }

  // --- how strong the dot is at a point (0 = off, 1 = full dot) ---
  const eyeA = 0.1 * B, eyeR = 0.035 * B;
  const reachBody = WM * (0.24 + 1.15) + 6;
  let fins = [];

  function density(qx, qy) {
    // nearest point on the spine: how far along (a) and how far to the side (d)
    let best = Infinity, a = -1, d = 0;
    for (let k = 0; k < N; k++) {
      const p = P[k], q = P[k + 1];
      const bx = q.x - p.x, by = q.y - p.y;
      const len2 = bx * bx + by * by || 1;
      const vx = qx - p.x, vy = qy - p.y;
      let t = (vx * bx + vy * by) / len2;
      if (k > 0 && t < 0) t = 0;
      if (k < N - 1 && t > 1) t = 1;
      const ex = vx - bx * t, ey = vy - by * t;
      const dist = ex * ex + ey * ey;
      if (dist < best) {
        best = dist;
        a = (k + t) * SEG;
        d = (vx * by - vy * bx) / Math.sqrt(len2);
      }
    }

    let v = 0;
    if (best < reachBody * reachBody) {
      const ad = Math.abs(d);

      // body: full dots, a touch smaller right at the edge for roundness
      const w = bodyHalf(a);
      if (w > 0 && ad < w + 1) {
        let b = smoothstep(w + 1, w - 1.5, ad) * (1 - 0.25 * Math.pow(ad / w, 4));
        // eyes
        if (Math.hypot(a - eyeA, ad - w * 0.62) < eyeR) b *= 0.3;
        v = b;
      }

      // tail: thins out toward its flowing edge
      const tv = (a - B) / T;
      if (tv > -0.05) {
        const tw = WM * (0.24 + 1.15 * Math.pow(Math.max(0, tv), 1.1));
        const dn = d / tw;
        const adn = Math.abs(dn);
        if (adn < 1) {
          const vmax = 1 - 0.3 * Math.pow(1 - adn, 1.5)          // two long lobes
                     + 0.07 * Math.sin(dn * 9 + phase * 0.5)         // ragged, flowing
                     + 0.04 * Math.sin(dn * 21 - phase * 0.3);
          if (tv < vmax) {
            const tt = Math.max(0, tv) / vmax;
            const tail = (0.6 * Math.pow(1 - tt, 0.7) + 0.1)
                       * (0.75 + 0.25 * Math.cos(dn * Math.PI * 5))
                       * smoothstep(1, 0.8, adn)
                       * smoothstep(vmax, vmax - 0.1, tv);
            v = Math.max(v, tail);
          }
        }
      }
    }

    for (const fin of fins) v = Math.max(v, finDensity(fin, qx, qy));

    for (const r of ripples) {
      const age = (now - r.born) / 2;
      const R = 3 + 26 * r.size * (1 - Math.pow(1 - age, 2.5));
      const dr = Math.hypot(qx - r.x, qy - r.y) - R;
      if (Math.abs(dr) < 7) v = Math.max(v, 0.5 * r.size * Math.pow(1 - age, 1.4) * Math.exp(-dr * dr / 9));
    }

    // fade out near the cards
    return v * smoothstep(edge + 5, edge + KOI_EDGE_FADE, qx);
  }

  // --- drawing ---
  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (!active) return;
    bendSpine();
    fins = makeFins();

    // area to scan: around the fish and its ripples
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const m = Math.max(reachBody, 0.42 * B);
    x0 -= m; y0 -= m; x1 += m; y1 += m;
    for (const r of ripples) {
      x0 = Math.min(x0, r.x - 40); x1 = Math.max(x1, r.x + 40);
      y0 = Math.min(y0, r.y - 40); y1 = Math.max(y1, r.y + 40);
    }
    x0 = Math.max(x0, edge); y0 = Math.max(y0, -spacing);
    x1 = Math.min(x1, W + spacing); y1 = Math.min(y1, H + spacing);
    if (x0 >= x1 || y0 >= y1) return;

    // walk the rotated grid (locked to the screen) over that area
    let iMin = Infinity, iMax = -Infinity, jMin = Infinity, jMax = -Infinity;
    for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      const i = (cx * gCos + cy * gSin) / spacing, j = (-cx * gSin + cy * gCos) / spacing;
      iMin = Math.min(iMin, i); iMax = Math.max(iMax, i); jMin = Math.min(jMin, j); jMax = Math.max(jMax, j);
    }

    const alpha = Math.min(1, fade);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = KOI_COLOR;
    ctx.beginPath();
    for (let i = Math.floor(iMin); i <= iMax; i++) {
      for (let j = Math.floor(jMin); j <= jMax; j++) {
        const x = (i * gCos - j * gSin) * spacing;
        const y = (i * gSin + j * gCos) * spacing;
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        const v = density(x, y);
        if (v <= 0.01) continue;
        const r = maxR * Math.pow(v, 0.7);
        if (r < 0.3) continue;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  function loop(time) {
    const t = time * 0.001;
    const dt = Math.min(0.05, last ? t - last : 0);
    last = t;
    now += dt;
    fade += dt / 1.5;
    if (active) update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // testing aid: add ?koidebug to the URL to pose the fish from the console
  if (/koidebug/.test(location.search)) {
    window.koiPose = (x, y, h, swim) => {
      heading = h;
      for (let i = 0; i <= N; i++) {
        chain[i].x = x - Math.cos(h) * SEG * i;
        chain[i].y = y - Math.sin(h) * SEG * i;
      }
      mode = swim ? 'swim' : 'still'; modeEnd = Infinity;
      cruise = speed = swim ? KOI_SPEED : 0;
      target = { x: x + Math.cos(h) * 1e5, y: y + Math.sin(h) * 1e5 };
    };
    // fast-forward the simulation; returns how much of the time it was still
    window.koiRun = (sec) => {
      let still = 0, out = 0, maxOut = 0;
      for (let k = 0; k < sec * 60; k++) {
        now += 1 / 60; update(1 / 60);
        if (speed < 3) still++;
        const h = chain[0];
        const o = Math.max(zone.x0 - h.x, h.x - zone.x1, zone.y0 - h.y, h.y - zone.y1);
        if (o > 0) { out++; maxOut = Math.max(maxOut, o); }
      }
      draw();
      return { still: still / (sec * 60), outOfZone: out / (sec * 60), maxOut, mode, speed, ripples: ripples.length, head: chain[0] };
    };
  }

  resize();
  window.addEventListener('resize', () => { resize(); if (reduceMotion) draw(); });
  if (reduceMotion) { fade = 1; swimAmt = 0; draw(); }
  else requestAnimationFrame(loop);
  requestAnimationFrame(() => canvas.classList.add('shown'));
})();
