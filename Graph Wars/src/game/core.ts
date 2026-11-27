/* ============================================================
   GRAPH WARS — core world: grid, destructible obstacles, maps
   ============================================================ */

export interface Pt {
  x: number;
  y: number;
}

export const WORLD = { minX: -34, maxX: 34, minY: -21, maxY: 21 };
export const CELL = 1;
export const COLS = WORLD.maxX - WORLD.minX; // 68
export const ROWS = WORLD.maxY - WORLD.minY; // 42
export const PLAYER_R = 0.78;
export const BEAM_W = 0.05;

export type DecoKind = "circle" | "square" | "star" | "triangle" | "ring" | "plus" | "diamond" | "wave";

export interface Deco {
  kind: DecoKind;
  x: number;
  y: number;
  s: number;
  color: string;
  rot: number;
  alpha: number;
  spin?: number;
}

export interface Hazard {
  x: number;
  y: number;
  r: number;
  color: string;
  label: string;
}

export interface SpawnPoint {
  x: number;
  y: number;
}

export interface MapDef {
  id: string;
  name: string;
  tag: string;
  desc: string;
  palette: string[];
  build: () => { cells: Array<[number, number, number]>; decos: Deco[]; hazards: Hazard[] };
  spawns: SpawnPoint[];
}

/* ---------------- block grid ---------------- */

export class BlockGrid {
  solid: Uint8Array;
  tint: Uint8Array;
  revision = 0;
  constructor() {
    this.solid = new Uint8Array(COLS * ROWS);
    this.tint = new Uint8Array(COLS * ROWS);
  }
  idx(cx: number, cy: number) {
    return (cx - WORLD.minX) + (cy - WORLD.minY) * COLS;
  }
  inBounds(cx: number, cy: number) {
    return cx >= WORLD.minX && cx < WORLD.maxX && cy >= WORLD.minY && cy < WORLD.maxY;
  }
  at(cx: number, cy: number) {
    if (!this.inBounds(cx, cy)) return 0;
    return this.solid[this.idx(cx, cy)];
  }
  solidAtWorld(x: number, y: number) {
    return this.at(Math.floor(x), Math.floor(y)) === 1;
  }
  set(cx: number, cy: number, tint: number) {
    if (!this.inBounds(cx, cy)) return;
    const i = this.idx(cx, cy);
    if (!this.solid[i] || this.tint[i] !== tint) this.revision++;
    this.solid[i] = 1;
    this.tint[i] = tint;
  }
  /** circular bite — returns removed cells */
  bite(x: number, y: number, r: number): Pt[] {
    const removed: Pt[] = [];
    const x0 = Math.floor(x - r), x1 = Math.ceil(x + r);
    const y0 = Math.floor(y - r), y1 = Math.ceil(y + r);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (!this.inBounds(cx, cy)) continue;
        const i = this.idx(cx, cy);
        if (!this.solid[i]) continue;
        const dx = cx + 0.5 - x, dy = cy + 0.5 - y;
        if (dx * dx + dy * dy <= r * r) {
          this.solid[i] = 0;
          removed.push({ x: cx, y: cy });
        }
      }
    }
    if (removed.length) this.revision++;
    return removed;
  }
  /** clear a disc so spawns / paths are never fully sealed */
  clear(x: number, y: number, r: number) {
    this.bite(x, y, r);
  }
  discFree(x: number, y: number, r: number) {
    if (![x, y, r].every(Number.isFinite)) return false;
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
    const y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        if (!this.at(cx, cy)) continue;
        const nx = Math.max(cx, Math.min(cx + 1, x));
        const ny = Math.max(cy, Math.min(cy + 1, y));
        if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return false;
      }
    return true;
  }
}

/* ---------------- shape helpers ---------------- */

type CellSink = (cx: number, cy: number, tint: number) => void;

const putRect = (out: CellSink, x: number, y: number, w: number, h: number, t: number) => {
  for (let cy = y; cy < y + h; cy++) for (let cx = x; cx < x + w; cx++) out(cx, cy, t);
};
const putDisc = (out: CellSink, cx0: number, cy0: number, r: number, t: number) => {
  for (let cy = Math.floor(cy0 - r); cy <= Math.ceil(cy0 + r); cy++)
    for (let cx = Math.floor(cx0 - r); cx <= Math.ceil(cx0 + r); cx++) {
      const dx = cx + 0.5 - cx0, dy = cy + 0.5 - cy0;
      if (dx * dx + dy * dy <= r * r) out(cx, cy, t);
    }
};
const putRing = (out: CellSink, cx0: number, cy0: number, r: number, th: number, t: number, gap = 0) => {
  for (let cy = Math.floor(cy0 - r - 1); cy <= Math.ceil(cy0 + r + 1); cy++)
    for (let cx = Math.floor(cx0 - r - 1); cx <= Math.ceil(cx0 + r + 1); cx++) {
      const dx = cx + 0.5 - cx0, dy = cy + 0.5 - cy0;
      const d = Math.hypot(dx, dy);
      if (Math.abs(d - r) <= th) {
        if (gap > 0) {
          const a = Math.atan2(dy, dx);
          if (Math.abs(a) < gap || Math.abs(Math.abs(a) - Math.PI) < gap) continue;
        }
        out(cx, cy, t);
      }
    }
};
const putLine = (out: CellSink, x0: number, y0: number, x1: number, y1: number, t: number) => {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.6);
  for (let i = 0; i <= n; i++) {
    const p = i / n;
    out(Math.floor(x0 + (x1 - x0) * p), Math.floor(y0 + (y1 - y0) * p), t);
  }
};
const putWave = (out: CellSink, x0: number, x1: number, baseY: number, amp: number, k: number, t: number) => {
  for (let x = x0; x <= x1; x++) {
    const y = Math.round(baseY + amp * Math.sin(k * (x - x0)));
    out(x, y, t);
    out(x, y + 1, t);
  }
};

const deco = (
  kind: DecoKind, x: number, y: number, s: number, color: string, rot = 0, alpha = 0.5, spin = 0,
): Deco => ({ kind, x, y, s, color, rot, alpha, spin });

/* ---------------- the four battlefields ---------------- */

export const MAPS: MapDef[] = [
  {
    id: "arena",
    name: "CARTESIAN ARENA",
    tag: "01 / OPEN SYMMETRY",
    desc: "Four bunkers, a broken axis wall and plenty of cover. The tournament standard.",
    palette: ["#2f6bff", "#ff7a1a", "#17c3e8", "#ffd23f", "#ff2e63"],
    spawns: [
      { x: -27, y: -14 }, { x: 27, y: 14 }, { x: -27, y: 14 }, { x: 27, y: -14 },
      { x: 0, y: -17 }, { x: 0, y: 17 }, { x: -18, y: 0 }, { x: 18, y: 0 }, { x: 0, y: 0 },
    ],
    build: () => {
      const cells: Array<[number, number, number]> = [];
      const out: CellSink = (cx, cy, t) => cells.push([cx, cy, t]);

      // corner bunkers (L shaped)
      const bunkers: Array<[number, number, number]> = [
        [-30, -18, 0], [22, -18, 1], [-30, 10, 2], [22, 10, 3],
      ];
      for (const [bx, by, t] of bunkers) {
        putRect(out, bx, by, 8, 2, t);
        putRect(out, bx, by, 2, 8, t);
      }
      // central cross wall with firing gaps
      putRect(out, -3, -9, 6, 4, 4);
      putRect(out, -3, 5, 6, 4, 4);
      putRect(out, -11, -2, 5, 4, 0);
      putRect(out, 6, -2, 5, 4, 1);
      // pillars
      const pillars = [
        [-20, -8], [-16, 5], [15, -6], [20, 7], [-8, -15], [8, 15], [-22, 15], [22, -15],
        [10, -12], [-10, 12], [26, 2], [-26, -2], [4, -18], [-4, 18],
      ];
      pillars.forEach(([px, py], i) => putDisc(out, px + 0.5, py + 0.5, 1.9, i % 5));
      // diagonal ramps
      putLine(out, -30, -4, -22, -12, 2);
      putLine(out, 30, 4, 22, 12, 3);
      putLine(out, -30, 6, -24, 12, 1);
      putLine(out, 30, -6, 24, -12, 0);
      // mid cover bars
      putRect(out, -6, -17, 12, 2, 3);
      putRect(out, -6, 15, 12, 2, 2);

      const decos: Deco[] = [
        deco("ring", 0, 0, 6.5, "#2f6bff", 0, 0.16, 0.15),
        deco("star", -24, 12, 2.4, "#ffd23f", 0.3, 0.5, 0.4),
        deco("star", 24, -12, 2.4, "#ff2e63", -0.2, 0.5, -0.35),
        deco("triangle", -14, -16, 2.6, "#17c3e8", 0.4, 0.42),
        deco("triangle", 14, 16, 2.6, "#93e02f", -0.4, 0.42),
        deco("square", 30, 17, 2.1, "#ff7a1a", 0.6, 0.4, 0.3),
        deco("square", -30, -17, 2.1, "#2f6bff", 0.2, 0.4, -0.3),
        deco("circle", -32, 6, 1.7, "#ff2e63", 0, 0.35),
        deco("circle", 32, -6, 1.7, "#ffd23f", 0, 0.35),
        deco("plus", 9, 9, 1.6, "#93e02f", 0, 0.45),
        deco("plus", -9, -9, 1.6, "#17c3e8", 0, 0.45),
        deco("diamond", 0, -19.5, 1.8, "#ff7a1a", 0, 0.4),
        deco("diamond", 0, 19.5, 1.8, "#2f6bff", 0, 0.4),
      ];
      const hazards: Hazard[] = [
        { x: -17, y: -14, r: 3.2, color: "#ff2e63", label: "ASYMPTOTE" },
        { x: 17, y: 14, r: 3.2, color: "#ff2e63", label: "ASYMPTOTE" },
      ];
      return { cells, decos, hazards };
    },
  },
  {
    id: "sanctuary",
    name: "SINE SANCTUARY",
    tag: "02 / PERIODIC COVER",
    desc: "Wave-form ridges carved from solid function. Rhythm is your cover here.",
    palette: ["#17c3e8", "#93e02f", "#ff7a1a", "#2f6bff", "#ffd23f"],
    spawns: [
      { x: -28, y: 0 }, { x: 28, y: 0 }, { x: -14, y: -16 }, { x: 14, y: 16 },
      { x: -14, y: 16 }, { x: 14, y: -16 }, { x: 0, y: -18 }, { x: 0, y: 18 }, { x: 0, y: 0 },
    ],
    build: () => {
      const cells: Array<[number, number, number]> = [];
      const out: CellSink = (cx, cy, t) => cells.push([cx, cy, t]);

      putWave(out, -33, 33, -13, 3.4, 0.42, 0);
      putWave(out, -33, 33, 12, 3.4, 0.42, 1);
      putWave(out, -24, -8, 0, 2.6, 0.7, 2);
      putWave(out, 8, 24, 0, 2.6, 0.7, 3);
      // vertical wave ribs
      for (let i = 0; i < 5; i++) {
        const x = -22 + i * 11;
        for (let y = -8; y <= 8; y++) {
          const xx = Math.round(x + 2.2 * Math.sin(y * 0.55));
          out(xx, y, 4);
          if (y % 2 === 0) out(xx + 1, y, 4);
        }
      }
      putDisc(out, 0.5, 0.5, 3.1, 2);
      putRing(out, 0.5, 0.5, 6.4, 0.7, 1, 0.42);
      putRect(out, -33, -20, 4, 9, 3);
      putRect(out, 29, 11, 4, 9, 3);
      putRect(out, -33, 11, 4, 9, 0);
      putRect(out, 29, -20, 4, 9, 0);
      const dots = [[-19, -6], [19, 6], [-19, 7], [19, -7], [-6, -18], [6, 18]];
      dots.forEach(([px, py], i) => putDisc(out, px + 0.5, py + 0.5, 1.6, i % 5));

      const decos: Deco[] = [
        deco("wave", 0, -6.5, 30, "#17c3e8", 0, 0.22),
        deco("wave", 0, 6.5, 30, "#93e02f", 0, 0.2),
        deco("circle", -26, 15, 2.4, "#ffd23f", 0, 0.4),
        deco("circle", 26, -15, 2.4, "#ff2e63", 0, 0.4),
        deco("star", 0, 16, 2.6, "#ff7a1a", 0, 0.45, 0.3),
        deco("star", 0, -16, 2.6, "#2f6bff", 0, 0.45, -0.3),
        deco("triangle", -27, -17, 2.4, "#93e02f", 0.5, 0.4),
        deco("triangle", 27, 17, 2.4, "#17c3e8", -0.5, 0.4),
        deco("ring", -12, 0, 4.5, "#ff2e63", 0, 0.18),
        deco("ring", 12, 0, 4.5, "#ffd23f", 0, 0.18),
        deco("diamond", 31, 0, 1.8, "#93e02f", 0, 0.45),
        deco("diamond", -31, 0, 1.8, "#ff7a1a", 0, 0.45),
      ];
      const hazards: Hazard[] = [
        { x: -22, y: 9, r: 3.0, color: "#ffd23f", label: "PHASE RIFT" },
        { x: 22, y: -9, r: 3.0, color: "#ffd23f", label: "PHASE RIFT" },
      ];
      return { cells, decos, hazards };
    },
  },
  {
    id: "fracture",
    name: "FRACTURE FIELD",
    tag: "03 / DEBRIS DENSE",
    desc: "A shattered plane. Maximum cover, maximum chaos, minimum line of sight.",
    palette: ["#ff2e63", "#ffd23f", "#2f6bff", "#93e02f", "#ff7a1a"],
    spawns: [
      { x: -29, y: -16 }, { x: 29, y: 16 }, { x: -29, y: 16 }, { x: 29, y: -16 },
      { x: 0, y: -18 }, { x: 0, y: 18 }, { x: -16, y: 6 }, { x: 16, y: -6 }, { x: 0, y: 0 },
    ],
    build: () => {
      const cells: Array<[number, number, number]> = [];
      const out: CellSink = (cx, cy, t) => cells.push([cx, cy, t]);

      // dense shard field
      let seed = 7;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let i = 0; i < 46; i++) {
        const x = Math.floor(-31 + rnd() * 62);
        const y = Math.floor(-18 + rnd() * 36);
        if (Math.hypot(x, y) < 5) continue;
        const w = 1 + Math.floor(rnd() * 4);
        const h = 1 + Math.floor(rnd() * 4);
        putRect(out, x, y, w, h, i % 5);
      }
      // long broken walls
      putLine(out, -30, -6, -14, -14, 0);
      putLine(out, 14, 14, 30, 6, 1);
      putLine(out, -30, 8, -16, 16, 2);
      putLine(out, 16, -16, 30, -8, 3);
      putLine(out, -9, -19, -2, -8, 4);
      putLine(out, 9, 19, 2, 8, 0);
      // twin fortresses
      putRing(out, -22.5, 2.5, 4.6, 0.8, 1, 0.55);
      putRing(out, 22.5, -2.5, 4.6, 0.8, 3, 0.55);
      putRect(out, -5, -5, 3, 3, 2);
      putRect(out, 2, 2, 3, 3, 4);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        putDisc(out, Math.cos(a) * 12 + 0.5, Math.sin(a) * 9 + 0.5, 1.5, i % 5);
      }

      const decos: Deco[] = [
        deco("star", -22, -14, 3.0, "#ffd23f", 0.2, 0.45, 0.5),
        deco("star", 22, 14, 3.0, "#17c3e8", -0.3, 0.45, -0.5),
        deco("triangle", 0, 0, 4.4, "#ff2e63", 0, 0.14, 0.2),
        deco("square", -30, 18, 2.0, "#93e02f", 0.7, 0.42, 0.4),
        deco("square", 30, -18, 2.0, "#2f6bff", 0.4, 0.42, -0.4),
        deco("circle", 12, -14, 2.2, "#ff7a1a", 0, 0.38),
        deco("circle", -12, 14, 2.2, "#ffd23f", 0, 0.38),
        deco("plus", -26, 0, 1.9, "#ff2e63", 0, 0.45),
        deco("plus", 26, 0, 1.9, "#93e02f", 0, 0.45),
        deco("diamond", 0, -19, 2.0, "#17c3e8", 0, 0.4),
        deco("diamond", 0, 19, 2.0, "#ff7a1a", 0, 0.4),
        deco("ring", 0, 0, 12, "#2f6bff", 0, 0.1),
      ];
      const hazards: Hazard[] = [
        { x: -8, y: 12, r: 2.8, color: "#ff2e63", label: "NULL ZONE" },
        { x: 8, y: -12, r: 2.8, color: "#ff2e63", label: "NULL ZONE" },
        { x: 28, y: 0, r: 2.6, color: "#ff7a1a", label: "NULL ZONE" },
        { x: -28, y: 0, r: 2.6, color: "#ff7a1a", label: "NULL ZONE" },
      ];
      return { cells, decos, hazards };
    },
  },
  {
    id: "orbit",
    name: "ORBIT YARD",
    tag: "04 / CONCENTRIC",
    desc: "Ring defences with gated breaches. Bank your curves around the shells.",
    palette: ["#2f6bff", "#17c3e8", "#ffd23f", "#ff7a1a", "#93e02f"],
    spawns: [
      { x: -30, y: 0 }, { x: 30, y: 0 }, { x: 0, y: -18 }, { x: 0, y: 18 },
      { x: -21, y: -13 }, { x: 21, y: 13 }, { x: -21, y: 13 }, { x: 21, y: -13 }, { x: 12, y: 0 },
    ],
    build: () => {
      const cells: Array<[number, number, number]> = [];
      const out: CellSink = (cx, cy, t) => cells.push([cx, cy, t]);

      putRing(out, 0.5, 0.5, 8.5, 0.8, 0, 0.34);
      putRing(out, 0.5, 0.5, 13.5, 0.8, 1, 0.26);
      putRing(out, -24.5, -12.5, 5.2, 0.8, 2, 0.6);
      putRing(out, 24.5, 12.5, 5.2, 0.8, 3, 0.6);
      putRing(out, -24.5, 12.5, 4.2, 0.8, 4, 0.6);
      putRing(out, 24.5, -12.5, 4.2, 0.8, 0, 0.6);
      putDisc(out, 0.5, 0.5, 2.2, 3);
      // satellite squares
      const sats: Array<[number, number, number]> = [
        [-17, -18, 1], [13, -18, 2], [-17, 15, 3], [13, 15, 4], [-32, -7, 0], [28, -7, 1], [-32, 5, 2], [28, 5, 3],
      ];
      for (const [sx, sy, t] of sats) putRect(out, sx, sy, 4, 4, t);
      // spokes
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        putLine(out, Math.cos(a) * 15, Math.sin(a) * 15, Math.cos(a) * 19, Math.sin(a) * 19, i % 5);
      }
      const nodes = [[-9, -14], [9, 14], [-9, 14], [9, -14], [0, -10], [0, 10]];
      nodes.forEach(([nx, ny], i) => putDisc(out, nx + 0.5, ny + 0.5, 1.7, i % 5));

      const decos: Deco[] = [
        deco("ring", 0, 0, 18.5, "#17c3e8", 0, 0.12, 0.1),
        deco("ring", 0, 0, 4.6, "#ffd23f", 0, 0.3, -0.5),
        deco("star", -24.5, -12.5, 2.2, "#ff2e63", 0, 0.5, 0.6),
        deco("star", 24.5, 12.5, 2.2, "#93e02f", 0, 0.5, -0.6),
        deco("triangle", -14, 0, 2.8, "#ff7a1a", 1.2, 0.4),
        deco("triangle", 14, 0, 2.8, "#2f6bff", -1.2, 0.4),
        deco("square", 0, -19.5, 2.2, "#ff2e63", 0.8, 0.4, 0.35),
        deco("square", 0, 19.5, 2.2, "#17c3e8", 0.3, 0.4, -0.35),
        deco("circle", -32, 17, 1.9, "#ffd23f", 0, 0.4),
        deco("circle", 32, -17, 1.9, "#93e02f", 0, 0.4),
        deco("plus", 18, 8, 1.7, "#ff2e63", 0, 0.45),
        deco("plus", -18, -8, 1.7, "#ffd23f", 0, 0.45),
        deco("diamond", -30, -18, 1.8, "#2f6bff", 0, 0.42),
        deco("diamond", 30, 18, 1.8, "#ff7a1a", 0, 0.42),
      ];
      const hazards: Hazard[] = [
        { x: 0, y: 0, r: 4.6, color: "#17c3e8", label: "SINGULARITY" },
        { x: -24.5, y: 12.5, r: 2.4, color: "#ff2e63", label: "POLE" },
        { x: 24.5, y: -12.5, r: 2.4, color: "#ff2e63", label: "POLE" },
      ];
      return { cells, decos, hazards };
    },
  },
];

export const mapById = (id: string) => MAPS.find((m) => m.id === id) ?? MAPS[0];

function seedRng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cover is dense, so every map is carved with winding firing lanes —
    long curves need somewhere to travel, and cover still dominates. */
function carveLanes(grid: BlockGrid, seed: number, lanes: number) {
  const rnd = seedRng(seed);
  for (let i = 0; i < lanes; i++) {
    const horizontal = rnd() < 0.5;
    let x = horizontal ? WORLD.minX + 1 : WORLD.minX + 4 + rnd() * (COLS - 8);
    let y = horizontal ? WORLD.minY + 4 + rnd() * (ROWS - 8) : WORLD.minY + 1;
    const steps = horizontal ? COLS : ROWS;
    let drift = (rnd() - 0.5) * 0.5;
    for (let s = 0; s < steps + 4; s++) {
      grid.clear(Math.floor(x) + 0.5, Math.floor(y) + 0.5, 1.5 + rnd() * 0.9);
      drift += (rnd() - 0.5) * 0.16;
      drift = Math.max(-0.62, Math.min(0.62, drift));
      if (horizontal) { x += 1; y += drift; } else { y += 1; x += drift; }
      if (y < WORLD.minY + 1) y = WORLD.minY + 1;
      if (y > WORLD.maxY - 2) y = WORLD.maxY - 2;
      if (x < WORLD.minX + 1) x = WORLD.minX + 1;
      if (x > WORLD.maxX - 2) x = WORLD.maxX - 2;
    }
  }
}

export function countBlocks(grid: BlockGrid) {
  let n = 0;
  for (let i = 0; i < grid.solid.length; i++) if (grid.solid[i]) n++;
  return n;
}

export function buildWorld(map: MapDef) {
  const grid = new BlockGrid();
  const { cells, decos, hazards } = map.build();
  for (const [cx, cy, t] of cells) grid.set(cx, cy, t + 1);
  let seed = 0;
  for (let i = 0; i < map.id.length; i++) seed = (seed * 31 + map.id.charCodeAt(i)) | 0;
  carveLanes(grid, seed, 12);
  // guarantee spawns are usable
  for (const s of map.spawns) grid.clear(s.x + 0.5, s.y + 0.5, 2.6);
  return { grid, decos, hazards, palette: map.palette, version: 0 };
}

export type World = ReturnType<typeof buildWorld>;
