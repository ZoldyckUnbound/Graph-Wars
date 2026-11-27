/* ============================================================
   GRAPH WARS — bots: hidden skill ladder + genuine aim solving
   ============================================================ */
import type { BlockGrid } from "./core";
import { computeAttack } from "./trajectory";
import { distToSeg, type FamilyId } from "./math";
import { PLAYER_R } from "./core";

export type Band = "afk" | "low" | "medium" | "high";

export interface Tier { id: number; label: string; band: Band; }

/* Tier 0 = AFK (unranked). Tiers I–X are the ten ranked skill tiers:
   four low, five medium, one high.                                      */
export const TIERS: Tier[] = [
  { id: 0, label: "AFK", band: "afk" },
  { id: 1, label: "LOW I", band: "low" },
  { id: 2, label: "LOW II", band: "low" },
  { id: 3, label: "LOW III", band: "low" },
  { id: 4, label: "LOW IV", band: "low" },
  { id: 5, label: "MID I", band: "medium" },
  { id: 6, label: "MID II", band: "medium" },
  { id: 7, label: "MID III", band: "medium" },
  { id: 8, label: "MID IV", band: "medium" },
  { id: 9, label: "MID V", band: "medium" },
  { id: 10, label: "HIGH", band: "high" },
];

export const bandOf = (tier: number): Band =>
  TIERS[Math.max(0, Math.min(TIERS.length - 1, tier))].band;

const BAND_RANK: Record<Band, number> = { afk: 0, low: 1, medium: 2, high: 3 };

export interface BotSkill {
  tries: number;
  aimError: number;
  junkChance: number;
  rouletteIgnore: number;
  mistake: number;
  lockMin: number;
  lockMax: number;
  multiHit: boolean;
  useAxisY: boolean;
  /** significant digits used when writing coefficients */
  sig: number;
  /** chance of composing a multi-term curve */
  stackChance: number;
  /** chance of solving for two opponents at once */
  multiChance: number;
}

const SKILL: Record<Band, BotSkill> = {
  afk: {
    tries: 1, aimError: 9, junkChance: 0.6, rouletteIgnore: 1, mistake: 0.5,
    lockMin: 7, lockMax: 22, multiHit: false, useAxisY: false,
    sig: 1, stackChance: 0, multiChance: 0,
  },
  low: {
    tries: 2, aimError: 2.6, junkChance: 0.17, rouletteIgnore: 0.45, mistake: 0.12,
    lockMin: 24, lockMax: 54, multiHit: false, useAxisY: false,
    sig: 2, stackChance: 0.06, multiChance: 0,
  },
  medium: {
    tries: 6, aimError: 0.62, junkChance: 0.03, rouletteIgnore: 0.18, mistake: 0.06,
    lockMin: 11, lockMax: 34, multiHit: false, useAxisY: true,
    sig: 3, stackChance: 0.3, multiChance: 0.16,
  },
  high: {
    tries: 16, aimError: 0.16, junkChance: 0.004, rouletteIgnore: 0.02, mistake: 0.05,
    lockMin: 3, lockMax: 15, multiHit: true, useAxisY: true,
    sig: 4, stackChance: 0.75, multiChance: 0.55,
  },
};

export function skillFor(tier: number): BotSkill {
  const band = bandOf(tier);
  const s = { ...SKILL[band] };
  const t = TIERS[Math.max(0, Math.min(10, tier))].id;
  // in-band gradient so higher tiers inside a band are sharper
  const g = band === "low" ? (t - 1) / 3 : band === "medium" ? (t - 5) / 4 : 0;
  s.aimError *= 1.45 - 0.7 * g;
  s.lockMax -= 8 * g;
  s.junkChance *= 1 - 0.6 * g;
  return s;
}

/* ---------------------------- roster ---------------------------- */

const NAMES = [
  "tan·gent", "Δelta", "PolyMorph", "asymptote", "Vex Vector", "dy/dx", "NullSet", "Quadra",
  "LogRogue", "SineStryder", "Cubicle", "Hyperbola", "RootBeer", "∅ emptyset", "LimitBreak",
  "Deriva", "θ theta", "Integra", "Slopestyle", "Radian", "Parabloid", "Kinked Curve",
  "Modulo", "Eigengrid", "PlotTwist", "Coeffi cient", "Origin_O", "Vertex", "Nomogram",
];

export const PLAYER_COLORS = [
  "#ff2e63", "#2f6bff", "#93e02f", "#ff7a1a", "#17c3e8", "#ffd23f",
  "#c86bff", "#ff6bd6", "#4ade80", "#f97316",
];

function pickBand(rnd: () => number, counts: Record<Band, number>): Band {
  // weighted toward ~3-4 low, ~2-3 medium, 0-1 high, 0-1 afk
  for (let attempt = 0; attempt < 8; attempt++) {
    const r = rnd();
    const b: Band = r < 0.1 ? "afk" : r < 0.53 ? "low" : r < 0.88 ? "medium" : "high";
    if (b === "high" && counts.high >= 1) continue;
    if (b === "afk" && counts.afk >= 1) continue;
    if (b === "low" && counts.low >= 4 && counts.medium < 2) continue;
    if (b === "medium" && counts.medium >= 3 && counts.low < 3) continue;
    return b;
  }
  return counts.low < 3 ? "low" : "medium";
}

export interface BotSeed { name: string; tier: number; color: string; }

export function makeBots(count: number, rnd: () => number, humanColorIdx: number): BotSeed[] {
  const counts: Record<Band, number> = { afk: 0, low: 0, medium: 0, high: 0 };
  const pool = [...NAMES];
  const out: BotSeed[] = [];
  for (let i = 0; i < count; i++) {
    const band = pickBand(rnd, counts);
    counts[band]++;
    let tier: number;
    if (band === "afk") tier = 0;
    else if (band === "low") tier = 1 + Math.floor(rnd() * 4);
    else if (band === "medium") tier = 5 + Math.floor(rnd() * 5);
    else tier = 10;
    const name = pool.splice(Math.floor(rnd() * pool.length), 1)[0] ?? `bot_${i}`;
    let c = Math.floor(rnd() * PLAYER_COLORS.length);
    if (c === humanColorIdx) c = (c + 1 + Math.floor(rnd() * 3)) % PLAYER_COLORS.length;
    out.push({ name, tier, color: PLAYER_COLORS[c] });
  }
  return out;
}

/* ---------------------------- numbers ---------------------------- */

/** Low and mid tiers write tidy coefficients — `0.00001` and `1000`, never `3.2940184`. */
export function fmtSig(v: number, sig: number): string {
  if (!Number.isFinite(v)) return "0";
  if (v === 0) return "0";
  const rounded = Number(v.toPrecision(Math.max(1, sig)));
  return String(rounded === 0 ? 0 : rounded);
}

/** Significant digits, ignoring zeros — `0.00001` -> 1, `1000` -> 1, `3.2940184` -> 8. */
export function significantDigits(text: string): number {
  const cleaned = text.replace(/[^0-9]/g, "").replace(/^0+/, "").replace(/0+$/, "");
  return cleaned.length;
}

const pick = <T,>(rnd: () => number, arr: T[]): T => arr[Math.floor(rnd() * arr.length) % arr.length];

/* ---------------------------- kernels ----------------------------
   Each term is a self-contained function of `x`. Input offsets inside a
   term are meaningful (they move the knee, the crest, the pole) and are
   preserved by the engine's origin correction.                        */

interface Term {
  expr: string;
  base: (t: number) => number;
  fam: FamilyId;
}

interface Kernel {
  fam: FamilyId;
  min: Band;
  make: (rnd: () => number, sig: number, reach: number) => Term;
}

const NUM = (v: number, sig: number) => fmtSig(v, sig);

const KERNELS: Kernel[] = [
  /* --- everyone --- */
  { fam: "linear", min: "afk", make: () => ({ expr: "x", base: (t) => t, fam: "linear" }) },
  { fam: "quadratic", min: "afk", make: () => ({ expr: "(x)^2", base: (t) => t * t, fam: "quadratic" }) },
  { fam: "cubic", min: "afk", make: () => ({ expr: "(x)^3", base: (t) => t * t * t, fam: "cubic" }) },
  { fam: "abs", min: "afk", make: () => ({ expr: "abs(x)", base: (t) => Math.abs(t), fam: "abs" }) },

  /* --- low and up --- */
  {
    fam: "polynomial", min: "low",
    make: (rnd) => {
      const p = pick(rnd, [4, 5, 6]);
      return { expr: `(x)^${p}`, base: (t) => t ** p, fam: "polynomial" };
    },
  },
  {
    fam: "root", min: "low",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.2, 0.25, 0.5, 1]);
      return { expr: `sqrt(${NUM(k, sig)}*x)`, base: (t) => Math.sqrt(k * t), fam: "root" };
    },
  },
  {
    fam: "trig", min: "low",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.5, 1, 2]);
      return { expr: `sin(${NUM(k, sig)}*x)`, base: (t) => Math.sin(k * t), fam: "trig" };
    },
  },
  {
    fam: "exponential", min: "low",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.1, 0.2, 0.3]);
      return { expr: `e^(${NUM(k, sig)}*x)`, base: (t) => Math.exp(k * t), fam: "exponential" };
    },
  },

  /* --- medium and up --- */
  {
    fam: "trig", min: "medium",
    make: (rnd, sig) => {
      const k = pick(rnd, [1, 2, 3]);
      return { expr: `cos(${NUM(k, sig)}*x)`, base: (t) => Math.cos(k * t), fam: "trig" };
    },
  },
  {
    fam: "trig", min: "medium",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.25, 0.4, 0.5]);
      return { expr: `tan(${NUM(k, sig)}*x)`, base: (t) => Math.tan(k * t), fam: "trig" };
    },
  },
  {
    fam: "invtrig", min: "medium",
    make: (rnd, sig, reach) => {
      // acos only exists where |k*x| <= 1, so size the arc to the shot
      const k = Math.min(0.16, (0.62 + rnd() * 0.3) / Math.max(5, reach));
      return { expr: `acos(${NUM(k, sig)}*x)`, base: (t) => Math.acos(k * t), fam: "invtrig" };
    },
  },
  {
    fam: "invtrig", min: "medium",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.15, 0.3, 0.5]);
      return { expr: `atan(${NUM(k, sig)}*x)`, base: (t) => Math.atan(k * t), fam: "invtrig" };
    },
  },
  {
    fam: "hyperbolic", min: "medium",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.3, 0.5, 1]);
      return { expr: `tanh(${NUM(k, sig)}*x)`, base: (t) => Math.tanh(k * t), fam: "hyperbolic" };
    },
  },
  {
    fam: "hyperbolic", min: "medium",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.15, 0.25, 0.4]);
      return { expr: `sinh(${NUM(k, sig)}*x)`, base: (t) => Math.sinh(k * t), fam: "hyperbolic" };
    },
  },
  /* logistic  k / (1 + e^(-a(x+c))) */
  {
    fam: "exponential", min: "medium",
    make: (rnd, sig) => {
      const a = pick(rnd, [0.15, 0.25, 0.4]);
      const c = Math.round((rnd() - 0.5) * 30);
      return {
        expr: `1/(1+e^(-${NUM(a, sig)}*(x+${c})))`,
        base: (t) => 1 / (1 + Math.exp(-a * (t + c))),
        fam: "exponential",
      };
    },
  },
  /* Lorentzian  k / (1 + (a(x+c))^2) */
  {
    fam: "rational", min: "medium",
    make: (rnd, sig) => {
      const a = pick(rnd, [0.1, 0.2, 0.35]);
      const c = Math.round((rnd() - 0.5) * 30);
      return {
        expr: `1/(1+(${NUM(a, sig)}*(x+${c}))^2)`,
        base: (t) => 1 / (1 + (a * (t + c)) ** 2),
        fam: "rational",
      };
    },
  },

  /* --- high only: logarithms and damped oscillation --- */
  {
    fam: "logarithmic", min: "high",
    make: (rnd, sig) => {
      const a = pick(rnd, [0.15, 0.25, 0.4]);
      const c = Math.round((rnd() - 0.5) * 26);
      return {
        expr: `ln(1+(${NUM(a, sig)}*(x+${c}))^2)`,
        base: (t) => Math.log(1 + (a * (t + c)) ** 2),
        fam: "logarithmic",
      };
    },
  },
  {
    fam: "logarithmic", min: "high",
    make: (rnd, sig) => {
      const a = pick(rnd, [0.1, 0.2, 0.3]);
      return {
        expr: `ln(1+${NUM(a, sig)}*x)`,
        base: (t) => Math.log(1 + a * t),
        fam: "logarithmic",
      };
    },
  },
  /* damped sine  sin(kx) / (1 + e^(-a(x+c))) */
  {
    fam: "trig", min: "high",
    make: (rnd, sig) => {
      const k = pick(rnd, [0.8, 1.2, 2]);
      const a = pick(rnd, [0.1, 0.18, 0.3]);
      const c = Math.round((rnd() - 0.5) * 24);
      return {
        expr: `sin(${NUM(k, sig)}*x)/(1+e^(-${NUM(a, sig)}*(x+${c})))`,
        base: (t) => Math.sin(k * t) / (1 + Math.exp(-a * (t + c))),
        fam: "trig",
      };
    },
  },
];

function termPool(band: Band, allowed: FamilyId | null): Kernel[] {
  const rank = BAND_RANK[band];
  return KERNELS.filter((k) => {
    if (BAND_RANK[k.min] > rank) return false;
    if (allowed && k.fam !== allowed && k.fam !== "linear") return false;
    return true;
  });
}

/* ---------------------------- solver ---------------------------- */

export interface BotSelf { id: number; x: number; y: number; }
export interface BotFoe { id: number; x: number; y: number; alive: boolean; kills: number; threat: number; }

export interface BotShot {
  src: string;
  dir: 1 | -1;
  /** extra seconds before this bot commits — multi-target curves take longest */
  lockDelay: number;
  targets: number;
  terms: number;
}

interface Aim { x: number; y: number; }

/** Solve `sum A_i * (g_i(t) - g_i(0)) = y` at every aim point. */
function solveAmplitudes(terms: Term[], aims: Aim[]): number[] | null {
  const n = terms.length;
  const rows = aims.map((a) => terms.map((term) => term.base(a.x) - term.base(0)));
  const rhs = aims.map((a) => a.y);
  if (n === 1) {
    const d = rows[0][0];
    return Number.isFinite(d) && Math.abs(d) > 1e-4 ? [rhs[0] / d] : null;
  }
  const aug = rows.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
    if (!Number.isFinite(aug[pivot][col]) || Math.abs(aug[pivot][col]) < 1e-5) return null;
    [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col] / aug[col][col];
      for (let c = col; c <= n; c++) aug[r][c] -= factor * aug[col][c];
    }
  }
  const solution = aug.map((row, i) => row[n] / aug[i][i]);
  return solution.every((v) => Number.isFinite(v) && Math.abs(v) < 5000) ? solution : null;
}

function compose(terms: Term[], amplitudes: number[], sig: number, axis: "x" | "y"): string | null {
  const parts: string[] = [];
  for (let i = 0; i < terms.length; i++) {
    const a = amplitudes[i];
    if (!Number.isFinite(a) || a === 0) continue;
    const text = fmtSig(a, sig);
    if (text === "0") continue;
    // term expressions are written in `x`; rewrite for an x = f(y) shot
    const expr = axis === "x" ? terms[i].expr : terms[i].expr.replace(/x/g, "y");
    parts.push(`${text}*(${expr})`);
  }
  if (!parts.length) return null;
  let body = "";
  parts.forEach((part, i) => {
    const negative = part.startsWith("-");
    const core = negative ? part.slice(1) : part;
    body += i === 0 ? (negative ? `-${core}` : core) : (negative ? ` - ${core}` : ` + ${core}`);
  });
  return `${axis === "x" ? "y" : "x"} = ${body}`;
}

const MIN_DISTANCE_TO = (atk: { world: Aim[] }, aim: Aim) => {
  let best = Infinity;
  for (let i = 1; i < atk.world.length; i++) {
    best = Math.min(best, distToSeg(aim, atk.world[i - 1], atk.world[i]));
  }
  return best;
};

/* ---------------------------- planner ---------------------------- */

const JUNK = [
  "y = 1/x", "y = ln(x)", "y = asin(4x)", "y = tan(pi/2)", "y = 0/0", "y = log(x)",
  "y = sqrt(-x)", "y = 42", "y = x/0", "y = sin(", "y = e^(1/x)", "y = acosh(x)",
];

export function planBotShot(
  self: BotSelf,
  foes: BotFoe[],
  grid: BlockGrid,
  tier: number,
  allowedFamily: FamilyId | null,
  rnd: () => number,
): BotShot | null {
  const band = bandOf(tier);
  const sk = skillFor(tier);
  if (band === "afk" && rnd() > 0.14) return null;

  const alive = foes.filter((f) => f.alive && f.id !== self.id);
  if (!alive.length) return null;

  /* --- target priority --- */
  let order: BotFoe[];
  if (band === "high") {
    order = [...alive].sort((a, b) => {
      const da = Math.hypot(a.x - self.x, a.y - self.y);
      const db = Math.hypot(b.x - self.x, b.y - self.y);
      return (b.kills * 6 + b.threat * 2 + (40 - db)) - (a.kills * 6 + a.threat * 2 + (40 - da));
    });
  } else if (band === "medium") {
    order = [...alive].sort(
      (a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y),
    );
  } else {
    order = [...alive].sort(() => rnd() - 0.5);
  }

  /* --- frame, firing side and reach come from the lead target --- */
  const lead = order[0];
  const useY = sk.useAxisY && Math.abs(lead.x - self.x) < 2.4 && Math.abs(lead.y - self.y) > 2 && rnd() < 0.8;
  const axis: "x" | "y" = useY ? "y" : "x";
  const dir: 1 | -1 = (useY ? lead.y - self.y : lead.x - self.x) >= 0 ? 1 : -1;
  const reach = Math.max(6, Math.abs(useY ? lead.y - self.y : lead.x - self.x));

  /* --- how ambitious is this shot? --- */
  const wantsTwo = rnd() < sk.multiChance && order.length >= 2;
  const targetCount = wantsTwo ? 2 : 1;
  const wantTerms = targetCount + (rnd() < sk.stackChance ? 1 : 0);
  const pool = termPool(band, allowedFamily);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 1.15;
  // reaching for two opponents at once costs accuracy, more the further apart they are
  const rawGap = targetCount > 1 ? Math.hypot(order[0].x - order[1].x, order[0].y - order[1].y) : 0;
  const penalty = 1 + Math.min(1, rawGap / 60);

  let best: { shot: BotShot; score: number } | null = null;
  let closest: { shot: BotShot; miss: number } | null = null;

  const attempts = band === "high" ? Math.max(10, pool.length * 2) : Math.max(2, sk.tries);
  for (let attempt = 0; attempt < attempts; attempt++) {
    const terms: Term[] = [];
    const seen = new Set<string>();
    for (let draw = 0; draw < 48 && terms.length < wantTerms; draw++) {
      const kernel = pool[Math.floor(rnd() * pool.length) % pool.length];
      if (!kernel) break;
      const term = kernel.make(rnd, sk.sig, reach);
      if (!term || seen.has(term.expr)) continue;
      seen.add(term.expr);
      terms.push(term);
    }
    if (terms.length < wantTerms) continue;

    /* aim points: real opponents first, then decorative flourishes */
    const aims: Aim[] = [];
    const realFoes: BotFoe[] = [];
    for (let i = 0; i < targetCount; i++) {
      const foe = order[i];
      const along = useY ? foe.y - self.y : foe.x - self.x;
      const across = useY ? foe.x - self.x : foe.y - self.y;
      aims.push({
        x: along + gauss() * sk.aimError * penalty,
        y: across + gauss() * sk.aimError * penalty,
      });
      realFoes.push(foe);
    }
    for (let i = targetCount; i < wantTerms; i++) {
      aims.push({ x: (rnd() - 0.5) * 44, y: (rnd() - 0.5) * 22 });
    }

    const amplitudes = solveAmplitudes(terms, aims);
    if (!amplitudes) continue;

    const wobble = 1 + (rnd() - 0.5) * 0.06 * Math.min(2, rawGap / 25);
    const jitter = amplitudes.map((a) => a * wobble * (1 + (rnd() < sk.mistake ? (rnd() - 0.5) * 0.35 : 0)));

    const src = compose(terms, jitter, sk.sig, axis);
    if (!src) continue;

    const atk = computeAttack(src, dir, { x: self.x, y: self.y }, grid);
    if (!atk.valid) continue;
    if (allowedFamily && !atk.families.every((f) => f === "linear" || f === allowedFamily)) continue;

    // only the traced side is fired, so evaluate against the axis actually used
    const aim0 = aims[0];
    const aimWorld = axis === "x"
      ? { x: self.x + aim0.x, y: self.y + aim0.y }
      : { x: self.x + aim0.y, y: self.y + aim0.x };
    const miss = MIN_DISTANCE_TO(atk, aimWorld);
    const shot: BotShot = {
      src, dir,
      lockDelay: targetCount > 1 ? 34 + rnd() * 22 : terms.length > 1 ? 14 + rnd() * 15 : 0,
      targets: targetCount,
      terms: terms.length,
    };
    if (!closest || miss < closest.miss) closest = { shot, miss };
    if (miss > PLAYER_R) continue;

    // every accurate shot is eligible; keep the scoring nearly level so the
    // repertoire stays varied instead of collapsing onto one favourite curve
    let score = 0.5 + atk.total * 0.001 + rnd() * 1.6;
    if (sk.multiHit) {
      for (const other of alive) {
        if (other.id === realFoes[0]?.id) continue;
        if (MIN_DISTANCE_TO(atk, other) < PLAYER_R) score += 3.2;
      }
      score += realFoes[0].kills * 1.5;
      score -= Math.hypot(realFoes[0].x - self.x, realFoes[0].y - self.y) * 0.02;
    } else {
      score += rnd() * 0.5;
    }
    if (!best || score > best.score) best = { shot, score };
    if (band !== "high" && best) break;
  }

  if (best) return best.shot;
  if (closest && rnd() > sk.junkChance) return closest.shot;

  if (rnd() < sk.junkChance) {
    return { src: JUNK[Math.floor(rnd() * JUNK.length)], dir: rnd() < 0.5 ? 1 : -1, lockDelay: 0, targets: 0, terms: 0 };
  }
  // last resort: blind stab, sloppy for weak bots
  const foe = order[Math.floor(rnd() * Math.min(order.length, band === "high" || band === "medium" ? 1 : 2))];
  const dx = foe.x - self.x, dy = foe.y - self.y;
  const sloppiness = band === "low" ? 0.22 : band === "afk" ? 0.6 : 0.05;
  const wobble = 1 + (rnd() - 0.5) * 2 * sloppiness;
  if (Math.abs(dx) > 0.6) {
    return { src: `y = ${fmtSig((dy / dx) * wobble, sk.sig)}x`, dir: dx > 0 ? 1 : -1, lockDelay: 0, targets: 1, terms: 1 };
  }
  return { src: `x = ${fmtSig((dx / (dy || 1)) * wobble, sk.sig)}y`, dir: dy > 0 ? 1 : -1, lockDelay: 0, targets: 1, terms: 1 };
}

/** Roulette discipline: does this bot respect the round's family lock? */
export function botRespectsRoulette(tier: number, rnd: () => number) {
  return rnd() >= skillFor(tier).rouletteIgnore;
}

/** how gnarly is an equation? length, operators, calls and powers all cost thinking time */
export function equationDifficulty(src: string): number {
  const s = src.replace(/\s+/g, "");
  let ops = 0, calls = 0, pow = 0;
  for (const ch of s) {
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/") ops++;
    else if (ch === "^") pow++;
    else if (ch === "(") calls++;
  }
  return 0.3 * s.length + 1.6 * ops + 2.2 * calls + 1.8 * pow;
}

/** Lock-in timing: randomised, but scaled by how hard the equation was to derive.
    Sharp bots commit fast even on hairy curves; weak bots labour over everything. */
export function botLockTime(tier: number, difficulty: number, rnd: () => number): number {
  const cfg: Record<Band, { base: number; per: number; jit: number }> = {
    afk: { base: 30, per: 0, jit: 20 },
    low: { base: 15.5, per: 1.5, jit: 13 },
    medium: { base: 7.5, per: 0.95, jit: 8 },
    high: { base: 2.8, per: 0.6, jit: 4.2 },
  };
  const c = cfg[bandOf(tier)];
  const t = c.base + difficulty * c.per + (rnd() - 0.35) * c.jit;
  return Math.max(2.2, Math.min(56, t));
}

export function botVotes(tier: number, nOptions: number, rnd: () => number): number {
  if (bandOf(tier) === "afk" && rnd() < 0.6) return -1;
  return Math.floor(rnd() * nOptions);
}
