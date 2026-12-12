// GARAGE RUN: the 404 racing game. Drive the XJ back to the garage.
// Pseudo-3D segment road on a 320x180 canvas. Everything is drawn in greys, then each frame is
// ordered-dithered (4x4 Bayer) to two inks: site black on site yellow. Vanilla, no assets.

const W = 320, H = 180;
const INK = [22, 22, 22], PAPER = [244, 233, 79];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

// road / camera
const SEG = 200, ROAD = 2000, LANES = 3, CAM_H = 1000, DRAW = 160, FOV = 100;
const CAM_D = 1 / Math.tan(((FOV / 2) * Math.PI) / 180);
const PLAYER_Z = CAM_H * CAM_D;
const STEP = 1 / 60;
const MAX = SEG / STEP; // 12000 units/s
const ACCEL = MAX / 5, BRAKE = -MAX, DECEL = -MAX / 5, OFF_DECEL = -MAX / 2, OFF_LIMIT = MAX / 4, CENTRIFUGAL = 0.3;
const TOTAL_MI = 3;

type Sprite = { img: HTMLCanvasElement; offset: number; w: number; hit?: number; smoke?: boolean; garage?: boolean };
type Pt = { world: { x: number; y: number; z: number }; camera: { x: number; y: number; z: number }; screen: { x: number; y: number; w: number; scale: number } };
type Segment = { index: number; p1: Pt; p2: Pt; curve: number; sprites: Sprite[]; dark: boolean; clip: number };

const pt = (y: number, z: number): Pt => ({ world: { x: 0, y, z }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, w: 0, scale: 0 } });

// ---------- sprites: drawn once in greys (0 = ink, 1 = paper), dithered with the frame ----------
const g = (v: number) => { const c = Math.round(v * 255); return `rgb(${c},${c},${c})`; };
const mk = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const c = cv.getContext("2d")!;
  draw(c);
  return cv;
};
const R = (c: CanvasRenderingContext2D, v: number, x: number, y: number, w: number, h: number) => { c.fillStyle = g(v); c.fillRect(x, y, w, h); };

const FONT = '600 {s}px "Overused Grotesk", system-ui, sans-serif';
const txt = (c: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, v = 0) => {
  c.font = FONT.replace("{s}", String(size));
  c.fillStyle = g(v); c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(s, x, y);
};

let SPR: Record<string, HTMLCanvasElement> = {};
const buildSprites = () => {
  SPR = {
    cactus: mk(24, 48, (c) => {
      R(c, 0, 9, 4, 6, 44); R(c, 0, 10, 2, 4, 2);
      R(c, 0, 2, 16, 4, 14); R(c, 0, 2, 28, 9, 4); R(c, 0, 3, 14, 2, 2);
      R(c, 0, 18, 10, 4, 16); R(c, 0, 13, 24, 9, 4); R(c, 0, 19, 8, 2, 2);
      R(c, 0.45, 11, 6, 1, 38);
    }),
    pole: mk(20, 72, (c) => {
      R(c, 0, 9, 0, 3, 72); R(c, 0, 0, 6, 20, 3); R(c, 0, 2, 14, 16, 2);
      for (const x of [1, 6, 13, 18]) R(c, 0, x, 3, 2, 3);
    }),
    cone: mk(14, 16, (c) => {
      c.fillStyle = g(0); c.beginPath(); c.moveTo(7, 0); c.lineTo(12, 14); c.lineTo(2, 14); c.fill();
      R(c, 1, 4, 7, 6, 2); R(c, 0, 0, 14, 14, 2);
    }),
    tyres: mk(24, 22, (c) => {
      for (const [y, x] of [[14, 0], [14, 12], [6, 6]] as const) {
        c.fillStyle = g(0); c.beginPath(); c.ellipse(x + 6, y + 4, 6, 4, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = g(0.8); c.beginPath(); c.ellipse(x + 6, y + 4, 2.5, 1.5, 0, 0, Math.PI * 2); c.fill();
      }
    }),
    wreck: mk(48, 26, (c) => {
      c.save(); c.translate(24, 14); c.rotate(-0.12);
      R(c, 0, -22, -2, 44, 10); R(c, 0, -14, -10, 24, 9); R(c, 0.55, -11, -8, 8, 5); R(c, 0.55, -1, -8, 8, 5);
      R(c, 0.8, 16, 0, 5, 3); c.restore();
      c.fillStyle = g(0); for (const x of [9, 37]) { c.beginPath(); c.arc(x, 22, 4, 0, Math.PI * 2); c.fill(); }
      R(c, 0, 26, 2, 10, 2); // popped hood
    }),
  };
  const sign = (a: string, b = "") => mk(96, 52, (c) => {
    R(c, 0, 20, 34, 4, 18); R(c, 0, 72, 34, 4, 18);
    R(c, 0, 0, 0, 96, 36); R(c, 1, 3, 3, 90, 30);
    txt(c, a, 48, b ? 12.5 : 18.5, 11); if (b) txt(c, b, 48, 24.5, 11);
  });
  SPR.s1 = sign("TYBURA GARAGE", "3 MI ▶");
  SPR.s2 = sign("NO JOB TOO SMALL");
  SPR.s3 = sign("WRONG TURN", "U-TURN OK");
  SPR.s4 = sign("FREE ESTIMATES");
  SPR.s5 = sign("TYBURA GARAGE", "1 MI ▶");
  SPR.s6 = sign("NO DEADLINE", "TOO TIGHT");
  SPR.garage = mk(160, 96, (c) => {
    R(c, 0, 0, 20, 160, 76); R(c, 1, 4, 24, 152, 68);
    R(c, 0, 0, 0, 160, 20); txt(c, "TYBURA GARAGE", 80, 10.5, 13, 1);
    R(c, 0, 30, 40, 100, 56); // door opening
    for (let y = 42; y < 70; y += 4) R(c, 0.75, 32, y, 96, 2); // half-open roller door
    R(c, 0, 10, 36, 14, 14); R(c, 1, 12, 38, 10, 10); R(c, 0, 136, 36, 14, 14); R(c, 1, 138, 38, 10, 10);
    txt(c, "OPEN", 80, 31, 9);
  });
};

// ---------- track ----------
let segments: Segment[] = [];
let trackLen = 0, finishZ = 0;
const lastY = () => (segments.length ? segments[segments.length - 1].p2.world.y : 0);
const addSeg = (curve: number, y: number) => {
  const n = segments.length;
  segments.push({ index: n, p1: pt(lastY(), n * SEG), p2: pt(y, (n + 1) * SEG), curve, sprites: [], dark: Math.floor(n / 3) % 2 === 1, clip: 0 });
};
const easeIn = (a: number, b: number, p: number) => a + (b - a) * p * p;
const easeInOut = (a: number, b: number, p: number) => a + (b - a) * (-Math.cos(p * Math.PI) / 2 + 0.5);
const addRoad = (enter: number, hold: number, leave: number, curve: number, hill: number) => {
  const y0 = lastY(), y1 = y0 + hill * SEG, total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSeg(easeIn(0, curve, n / enter), easeInOut(y0, y1, n / total));
  for (let n = 0; n < hold; n++) addSeg(curve, easeInOut(y0, y1, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSeg(easeInOut(curve, 0, n / leave), easeInOut(y0, y1, (enter + hold + n) / total));
};

let rnd = 7;
const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);

const buildTrack = () => {
  segments = []; rnd = 7;
  const L = 25, M = 50, Lg = 100;
  addRoad(L, L, L, 0, 0);
  addRoad(M, M, M, 0, 20);
  addRoad(M, M, M, 3, 0);
  addRoad(L, M, L, -2, -15);
  addRoad(M, Lg, M, 0, 30);
  addRoad(M, M, M, -4, 0);
  addRoad(L, L, L, 0, -30);
  addRoad(M, M, M, 4, 20);
  addRoad(L, L, L, 2, -20);
  addRoad(M, Lg, M, 0, 0);
  addRoad(M, M, M, -3, 40);
  addRoad(M, M, M, 3, -40);
  addRoad(L, M, L, -5, 0);
  addRoad(M, M, M, 0, 25);
  addRoad(M, M, M, 2, -25);
  addRoad(M, Lg, M, -2, 0);
  addRoad(Lg, Lg, Lg, 0, 0); // home straight
  const finishSeg = segments.length - 60;
  finishZ = finishSeg * SEG;
  addRoad(L, DRAW, L, 0, 0);
  trackLen = segments.length * SEG;

  const add = (n: number, s: Sprite) => segments[n] && segments[n].sprites.push(s);
  // roadside scenery
  for (let n = 20; n < finishSeg - 10; n += 4 + Math.floor(rand() * 6)) {
    const side = rand() < 0.5 ? -1 : 1;
    add(n, { img: SPR.cactus, offset: side * (1.35 + rand() * 1.6), w: 500 + rand() * 300, hit: 0.3 });
  }
  for (let n = 28; n < finishSeg; n += 18) add(n, { img: SPR.pole, offset: -1.25, w: 520, hit: 0.15 });
  const signs: [number, string][] = [[40, "s1"], [300, "s2"], [620, "s3"], [980, "s4"], [1350, "s6"], [Math.floor(finishSeg * 0.66), "s5"]];
  for (const [n, k] of signs) add(n, { img: SPR[k], offset: 1.3, w: 1300, hit: 0.6 });
  // obstacles on the road (none in the first stretch or the home straight)
  const obs = ["cone", "tyres", "wreck"];
  for (let n = 160; n < finishSeg - 180; n += 50 + Math.floor(rand() * 60)) {
    const k = obs[Math.floor(rand() * obs.length)];
    const w = k === "wreck" ? 900 : k === "tyres" ? 420 : 260;
    add(n, { img: SPR[k], offset: (rand() * 1.4 - 0.7), w, hit: w / ROAD, smoke: k === "wreck" });
  }
  add(finishSeg + 40, { img: SPR.garage, offset: 0, w: 5200, garage: true });
};

// ---------- background: dithered mesas + sun, pre-rendered wider than the screen ----------
let bg: HTMLCanvasElement;
const buildBg = () => {
  bg = mk(W * 2, 60, (c) => {
    c.fillStyle = g(0.55); c.beginPath(); c.arc(W * 0.55, 34, 22, 0, Math.PI * 2); c.fill();
    for (let y = 30; y < 58; y += 5) R(c, 1, W * 0.55 - 24, y + Math.floor((y - 30) / 8), 48, 1 + Math.floor((y - 30) / 10));
    // far mesas
    c.fillStyle = g(0.72); c.beginPath(); c.moveTo(0, 60);
    let x = 0; rnd = 99;
    while (x < W * 2) {
      const h = 18 + rand() * 18, w = 20 + rand() * 50;
      c.lineTo(x, 60 - h * 0.4); c.lineTo(x + 6, 60 - h); c.lineTo(x + w - 6, 60 - h); c.lineTo(x + w, 60 - h * 0.4);
      x += w + rand() * 30; c.lineTo(x, 56);
    }
    c.lineTo(W * 2, 60); c.fill();
    // near ridge
    c.fillStyle = g(0.42); c.beginPath(); c.moveTo(0, 60);
    for (let i = 0; i <= 64; i++) c.lineTo((i / 64) * W * 2, 52 - Math.sin(i * 0.7) * 3 - Math.sin(i * 0.23) * 4);
    c.lineTo(W * 2, 60); c.fill();
  });
};

// ---------- player XJ, seen from behind, drawn straight into the frame (0..56 x 0..40) ----------
const drawJeep = (c: CanvasRenderingContext2D, x: number, y: number, steer: number, bounce: number) => {
  x = Math.round(x); y = Math.round(y + bounce);
  const t = steer * 2; // cabin leans into turns
  R(c, 0.35, x - 2, y + 36, 60, 4); // shadow
  R(c, 0, x + 3, y + 28, 11, 11); R(c, 0, x + 42, y + 28, 11, 11); // tyres
  R(c, 0, x + 1, y + 12, 54, 20); // body
  R(c, 0, x + 7 + t, y + 3, 42, 11); // cabin
  R(c, 0.6, x + 10 + t, y + 5, 36, 7); // rear window
  R(c, 0, x + 9 + t, y + 0, 38, 2); R(c, 0, x + 12 + t, y + 2, 2, 1); R(c, 0, x + 42 + t, y + 2, 2, 1); // roof rack
  R(c, 0.92, x + 3, y + 13, 5, 12); R(c, 0.92, x + 48, y + 13, 5, 12); // tall XJ tail lights
  R(c, 0.4, x + 4, y + 19, 3, 5); R(c, 0.4, x + 49, y + 19, 3, 5);
  R(c, 1, x + 10, y + 13, 36, 1); // tailgate seam
  R(c, 1, x + 22, y + 18, 12, 7); // plate
  // "404" in a 3x5 pixel font
  const D: Record<string, string> = { "4": "101101111001001", "0": "111101101101111" };
  "404".split("").forEach((ch, i) => D[ch].split("").forEach((b, j) => b === "1" && R(c, 0, x + 23 + i * 4 + (j % 3), y + 19 + Math.floor(j / 3), 1, 1)));
  R(c, 1, x + 1, y + 27, 54, 1); // bumper line
};

// ---------- state ----------
let ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, frame: ImageData;
let position = 0, speed = 0, playerX = 0, steer = 0, shake = 0, time = 0, skyOffset = 0;
let state: "title" | "run" | "done" = "title";
const keys = { left: false, right: false, up: false, down: false };
let touchMode = false;
type Puff = { x: number; y: number; r: number; age: number; life: number; vx: number; vy: number };
let puffs: Puff[] = [];

const findSeg = (z: number) => segments[Math.floor(z / SEG) % segments.length];
const project = (p: Pt, cx: number, cy: number, cz: number) => {
  p.camera.x = p.world.x - cx; p.camera.y = p.world.y - cy; p.camera.z = p.world.z - cz;
  p.screen.scale = CAM_D / p.camera.z;
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD * W / 2);
};
const poly = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number, v: number) => {
  ctx.fillStyle = g(v); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4); ctx.closePath(); ctx.fill();
};
const fog = (v: number, n: number) => v + (0.95 - v) * Math.min(1, Math.max(0, (n - DRAW * 0.45) / (DRAW * 0.55)));

const update = (dt: number) => {
  time += dt;
  if (state !== "run") { speed = Math.max(0, speed + BRAKE * 1.2 * dt); } // roll to a stop in front of the garage
  const pSeg = findSeg(position + PLAYER_Z);
  const sp = speed / MAX, dx = dt * 2 * sp;
  position = Math.min(position + dt * speed, trackLen - DRAW * SEG);
  if (state === "run") {
    const l = keys.left, r = keys.right;
    steer = l && !r ? -1 : r && !l ? 1 : 0;
    playerX += steer * dx;
    playerX -= dx * sp * pSeg.curve * CENTRIFUGAL;
    if (keys.up || touchMode) speed += ACCEL * dt;
    else if (keys.down) speed += BRAKE * dt;
    else speed += DECEL * dt;
    if (keys.down && touchMode) speed += BRAKE * dt;
  } else steer = 0;
  if (Math.abs(playerX) > 1 && speed > OFF_LIMIT) speed += OFF_DECEL * dt;
  // collisions
  for (const s of pSeg.sprites) {
    if (!s.hit || s.garage) continue;
    const half = s.hit / 2 + 0.22;
    if (Math.abs(playerX - s.offset) < half && speed > MAX / 6) {
      speed = MAX / 6; shake = 0.35;
      playerX += playerX < s.offset ? -0.05 : 0.05;
    }
  }
  playerX = Math.max(-2.6, Math.min(2.6, playerX));
  speed = Math.max(0, Math.min(speed, MAX));
  skyOffset += pSeg.curve * sp * dt * 0.06;
  shake = Math.max(0, shake - dt);
  // exhaust
  if (state === "run" && Math.random() < 0.25 + sp * 0.5) puffs.push({ x: 0, y: 0, r: 1.5, age: 0, life: 0.6 + Math.random() * 0.5, vx: -12 - Math.random() * 12 - steer * 10, vy: -8 - Math.random() * 10 });
  for (const p of puffs) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 9; }
  puffs = puffs.filter((p) => p.age < p.life);
  if (state === "run" && position + PLAYER_Z >= finishZ) finish();
};

const render = () => {
  ctx.fillStyle = g(1); ctx.fillRect(0, 0, W, H);
  const base = findSeg(position), basePct = (position % SEG) / SEG;
  const pSeg = findSeg(position + PLAYER_Z), pPct = ((position + PLAYER_Z) % SEG) / SEG;
  const playerY = pSeg.p1.world.y + (pSeg.p2.world.y - pSeg.p1.world.y) * pPct;
  // background follows hills a little and slides on curves
  const horizon = H / 2 - 52;
  const off = ((skyOffset % 1) + 1) % 1 * W;
  ctx.drawImage(bg, -off, horizon); ctx.drawImage(bg, W * 2 - off, horizon);
  ctx.fillStyle = g(0.9); ctx.fillRect(0, H / 2 + 8, W, H);
  let maxy = H, x = 0, dx = -(base.curve * basePct);
  for (let n = 0; n < DRAW; n++) {
    const s = segments[(base.index + n) % segments.length];
    s.clip = maxy;
    project(s.p1, playerX * ROAD - x, playerY + CAM_H, position);
    project(s.p2, playerX * ROAD - x - dx, playerY + CAM_H, position);
    x += dx; dx += s.curve;
    if (s.p1.camera.z <= CAM_D || s.p2.screen.y >= s.p1.screen.y || s.p2.screen.y >= maxy) continue;
    const a = s.p1.screen, b = s.p2.screen;
    ctx.fillStyle = g(fog(s.dark ? 0.86 : 0.96, n)); ctx.fillRect(0, b.y, W, a.y - b.y);
    const r1 = a.w / 5, r2 = b.w / 5;
    poly(a.x - a.w - r1, a.y, a.x - a.w, a.y, b.x - b.w, b.y, b.x - b.w - r2, b.y, fog(s.dark ? 0 : 1, n));
    poly(a.x + a.w + r1, a.y, a.x + a.w, a.y, b.x + b.w, b.y, b.x + b.w + r2, b.y, fog(s.dark ? 0 : 1, n));
    poly(a.x - a.w, a.y, a.x + a.w, a.y, b.x + b.w, b.y, b.x - b.w, b.y, fog(s.dark ? 0.3 : 0.36, n));
    if (s.dark) {
      const l1 = a.w / 28, l2 = b.w / 28;
      for (let lane = 1; lane < LANES; lane++) {
        const lx1 = a.x - a.w + (a.w * 2 / LANES) * lane, lx2 = b.x - b.w + (b.w * 2 / LANES) * lane;
        poly(lx1 - l1, a.y, lx1 + l1, a.y, lx2 + l2, b.y, lx2 - l2, b.y, fog(1, n));
      }
    }
    maxy = b.y;
  }
  // sprites, far to near
  for (let n = DRAW - 1; n > 0; n--) {
    const s = segments[(base.index + n) % segments.length];
    for (const sp of s.sprites) {
      const sc = s.p1.screen.scale;
      if (!(sc > 0)) continue;
      const dw = sp.w * sc * W / 2, dh = dw * sp.img.height / sp.img.width;
      const sx = s.p1.screen.x + sc * sp.offset * ROAD * W / 2;
      const dxs = Math.round(sx - dw / 2), dys = Math.round(s.p1.screen.y - dh);
      const clipH = Math.max(0, dys + dh - s.clip);
      if (dw < 1 || clipH >= dh) continue;
      ctx.drawImage(sp.img, 0, 0, sp.img.width, sp.img.height - (sp.img.height * clipH) / dh, dxs, dys, dw, dh - clipH);
      if (sp.smoke) {
        for (let i = 0; i < 4; i++) {
          const k = ((time * 0.6 + i / 4) % 1);
          ctx.fillStyle = g(0.15 + k * 0.8);
          ctx.beginPath(); ctx.arc(sx + dw * (0.1 + k * 0.25), dys - dh * (k * 1.6) + dh * 0.2, Math.max(0.5, dw * (0.08 + k * 0.18)), 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }
  // player
  const bounce = speed > 0 && state === "run" ? (Math.floor(time * 14) % 2) * (Math.abs(playerX) > 1 ? 2 : 1) : 0;
  const sx = shake > 0 ? Math.round(Math.sin(time * 90) * 3) : 0;
  const jx = W / 2 - 28 + sx, jy = H - 46;
  for (const p of puffs) {
    ctx.fillStyle = g(0.2 + (p.age / p.life) * 0.75);
    ctx.beginPath(); ctx.arc(jx + 8 + p.x, jy + 32 + p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  drawJeep(ctx, jx, jy, steer, bounce);
  // dither to two inks
  const src = ctx.getImageData(0, 0, W, H).data, d = frame.data;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const c = src[i] / 255 < BAYER[(y & 3) * 4 + (x & 3)] ? INK : PAPER;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  ctx.putImageData(frame, 0, 0);
};

// ---------- UI / loop ----------
let root: HTMLElement, over: HTMLElement, miEl: HTMLElement, spdEl: HTMLElement;
let running = false, visible = true, last = 0, acc = 0;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

const hud = () => {
  const left = Math.max(0, (finishZ - position - PLAYER_Z) / finishZ) * TOTAL_MI;
  miEl.textContent = left.toFixed(1);
  spdEl.style.height = `${Math.round((speed / MAX) * 100)}%`;
};
const showOver = (html: string, corner = false) => { over.innerHTML = html; over.hidden = false; over.classList.toggle("is-corner", corner); };
const start = () => {
  if (state === "run") return;
  if (state === "done") { position = 0; playerX = 0; speed = 0; puffs = []; }
  if (location.hash === "#warp") position = finishZ - PLAYER_Z - 80 * SEG; // QA shortcut: start near the garage
  state = "run"; over.hidden = true; root.classList.add("is-running");
  resume();
};
const finish = () => {
  state = "done"; root.classList.remove("is-running");
  showOver(`<p class="rg-big">You made it.</p><a class="rg-cta" href="/">▶ Enter the garage</a><button class="rg-again" type="button">Drive again</button>`, true);
  over.querySelector(".rg-again")!.addEventListener("click", (e) => { e.stopPropagation(); start(); });
};
const tick = (now: number) => {
  running = false;
  if (!visible || document.hidden) return;
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  acc += dt;
  while (acc > STEP) { update(STEP); acc -= STEP; }
  render(); hud();
  if (state === "run" || speed > 0) loop();
};
const loop = () => { if (running) return; running = true; requestAnimationFrame(tick); };
const resume = () => { last = performance.now(); loop(); };

const fit = () => {
  // integer device-pixel scale so every game pixel is the same size
  const dpr = window.devicePixelRatio || 1;
  const avail = root.parentElement!.clientWidth;
  const maxH = Math.max(180, window.innerHeight - 300);
  let k = Math.floor(Math.min(avail, (maxH * W) / H) * dpr / W);
  k = Math.max(1, k);
  root.style.width = `${(W * k) / dpr}px`;
};

export const init = async (el: HTMLElement) => {
  root = el;
  canvas = el.querySelector("canvas")!;
  over = el.querySelector(".rg-over")!;
  miEl = el.querySelector("#rg-mi")!;
  spdEl = el.querySelector("#rg-spd")!;
  ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  frame = ctx.createImageData(W, H);
  try { await document.fonts.load(FONT.replace("{s}", "11")); } catch {}
  buildSprites(); buildBg(); buildTrack();
  fit(); addEventListener("resize", fit);
  render(); hud();
  touchMode = matchMedia("(pointer: coarse)").matches;
  if (touchMode) root.classList.add("is-touch");
  showOver(`<p class="rg-big">Drive back to the garage.</p><p class="rg-hint">${touchMode ? "Tap to start. Steer with ◀ ▶." : "Press any key to start. Arrows or WASD."}</p>${reduce ? '<button class="rg-cta" type="button">Play anyway</button>' : ""}`);

  const map: Record<string, keyof typeof keys> = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down" };
  const inView = () => { const r = root.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  addEventListener("keydown", (e) => {
    const k = map[e.code];
    if (!inView() || e.metaKey || e.ctrlKey || e.altKey || e.key === "Tab") return;
    if (k) { keys[k] = true; e.preventDefault(); }
    if (state === "title" && !reduce) { e.preventDefault(); start(); }
  });
  addEventListener("keyup", (e) => { const k = map[e.code]; if (k) keys[k] = false; });
  root.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("a, .rg-again")) return;
    if (state !== "run") start();
  });
  for (const b of el.querySelectorAll<HTMLButtonElement>("[data-k]")) {
    const k = b.dataset.k as keyof typeof keys;
    const on = (e: Event) => { e.preventDefault(); keys[k] = true; if (state !== "run") start(); };
    const off = () => (keys[k] = false);
    b.addEventListener("pointerdown", on); b.addEventListener("pointerup", off); b.addEventListener("pointercancel", off); b.addEventListener("pointerleave", off);
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && state === "run") resume(); }).observe(root);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && state === "run") resume(); });
};
