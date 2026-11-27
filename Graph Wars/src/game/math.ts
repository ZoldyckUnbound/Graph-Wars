/* ============================================================
   GRAPH WARS — math: parse, normalise, classify, sample
   ============================================================ */
import { COLS, ROWS, type Pt } from "./core";

export type FamilyId =
  | "linear" | "quadratic" | "cubic" | "polynomial" | "rational" | "exponential"
  | "logarithmic" | "trig" | "invtrig" | "hyperbolic" | "abs" | "root" | "other";

export const FAMILY_LABEL: Record<FamilyId, string> = {
  linear: "LINEAR",
  quadratic: "QUADRATIC",
  cubic: "CUBIC",
  polynomial: "POLYNOMIAL",
  rational: "RATIONAL",
  exponential: "EXPONENTIAL",
  logarithmic: "LOGARITHM",
  trig: "TRIGONOMETRIC",
  invtrig: "INVERSE TRIG",
  hyperbolic: "HYPERBOLIC",
  abs: "ABSOLUTE VALUE",
  root: "SQUARE ROOT",
  other: "OTHER",
};

export const ROULETTE_FAMILIES: FamilyId[] = [
  "quadratic", "cubic", "polynomial", "rational", "exponential",
  "logarithmic", "trig", "invtrig", "hyperbolic", "abs", "root",
];

/* ---------------------------- AST ---------------------------- */

export type Node =
  | { k: "num"; v: number }
  | { k: "var" }
  | { k: "neg"; a: Node }
  | { k: "abs"; a: Node }
  | { k: "call"; name: string; args: Node[] }
  | { k: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node };

const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  ln: Math.log, log: Math.log10, log2: Math.log2, log10: Math.log10,
  exp: Math.exp, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
  sign: Math.sign, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  min: Math.min, max: Math.max, mod: (a, b) => a % b, pow: Math.pow,
};

const CONSTS: Record<string, number> = {
  pi: Math.PI, π: Math.PI, tau: Math.PI * 2, e: Math.E, phi: 1.6180339887498949,
};

/* --------------------------- tokenizer --------------------------- */

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string } | { t: "bar" };

function tokenize(srcRaw: string): Tok[] {
  let src = srcRaw
    .replace(/π/g, "pi").replace(/·|×/g, "*").replace(/÷/g, "/").replace(/−|–/g, "-")
    .replace(/√/g, "sqrt").replace(/\s+/g, "").toLowerCase();
  src = src.replace(/²/g, "^2").replace(/³/g, "^3").replace(/⁴/g, "^4");
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/[0-9.]/.test(c)) {
      const match = src.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/);
      if (!match) throw new Error("bad number");
      const j = i + match[0].length;
      const v = Number(match[0]);
      if (!Number.isFinite(v) || src[j] === ".") throw new Error("bad number");
      out.push({ t: "num", v });
      i = j;
      continue;
    }
    if (/[a-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[a-z0-9_]/.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if ("+-*/^(),".includes(c)) {
      out.push(c === "(" || c === ")" || c === "," ? { t: "op", v: c } : { t: "op", v: c });
      i++;
      continue;
    }
    if (c === "|") { out.push({ t: "bar" }); i++; continue; }
    if (c === "=") { out.push({ t: "op", v: "=" }); i++; continue; }
    throw new Error(`unexpected "${c}"`);
  }
  return out;
}

/* ---------------------------- parser ---------------------------- */

class Parser {
  toks: Tok[]; p = 0; varName: string; absDepth = 0;
  constructor(toks: Tok[], varName: string) { this.toks = toks; this.varName = varName; }
  peek(o = 0) { return this.toks[this.p + o]; }
  eatOp(v: string) { const t = this.peek(); if (t && t.t === "op" && t.v === v) { this.p++; return true; } return false; }
  expectOp(v: string) { if (!this.eatOp(v)) throw new Error(`expected "${v}"`); }

  parseAll(): Node {
    const n = this.additive();
    if (this.p < this.toks.length) throw new Error("trailing input");
    return n;
  }
  additive(): Node {
    let a = this.multiplicative();
    for (;;) {
      if (this.eatOp("+")) a = { k: "bin", op: "+", a, b: this.multiplicative() };
      else if (this.eatOp("-")) a = { k: "bin", op: "-", a, b: this.multiplicative() };
      else return a;
    }
  }
  private startsPrimary() {
    const t = this.peek();
    if (!t) return false;
    if (t.t === "bar") return this.absDepth === 0; // a closing bar is not a new term
    return t.t === "num" || t.t === "id" || (t.t === "op" && t.v === "(");
  }
  multiplicative(): Node {
    let a = this.unary();
    for (;;) {
      if (this.eatOp("*")) a = { k: "bin", op: "*", a, b: this.unary() };
      else if (this.eatOp("/")) a = { k: "bin", op: "/", a, b: this.unary() };
      else if (this.startsPrimary()) a = { k: "bin", op: "*", a, b: this.unary() }; // implicit
      else return a;
    }
  }
  unary(): Node {
    if (this.eatOp("-")) return { k: "neg", a: this.unary() };
    if (this.eatOp("+")) return this.unary();
    return this.power();
  }
  power(): Node {
    const a = this.primary();
    if (this.eatOp("^")) return { k: "bin", op: "^", a, b: this.unary() };
    return a;
  }
  primary(): Node {
    const t = this.peek();
    if (!t) throw new Error("unexpected end");
    if (t.t === "bar") {
      this.p++;
      this.absDepth++;
      const inner = this.additive();
      this.absDepth--;
      if (this.p < this.toks.length && this.peek()!.t === "bar") this.p++;
      else throw new Error("unbalanced | |");
      return { k: "abs", a: inner };
    }
    if (t.t === "num") { this.p++; return { k: "num", v: t.v }; }
    if (t.t === "id") {
      this.p++;
      const name = t.v;
      if (name === this.varName) {
        // x(...)  => implicit multiply, not a call
        if (this.peek()?.t === "op" && (this.peek() as { v: string }).v === "(" && !Object.prototype.hasOwnProperty.call(FUNCS, name))
          return { k: "var" };
        return { k: "var" };
      }
      const nx = this.peek();
      const isParen = nx && nx.t === "op" && (nx as { v: string }).v === "(";
      if (isParen) {
        if (!Object.prototype.hasOwnProperty.call(FUNCS, name)) throw new Error(`unknown function "${name}"`);
        this.expectOp("(");
        const args: Node[] = [this.additive()];
        while (this.eatOp(",")) args.push(this.additive());
        this.expectOp(")");
        const arity = name === "mod" || name === "pow" ? 2 : 1;
        if (name !== "min" && name !== "max" && args.length !== arity) {
          throw new Error(`${name} expects ${arity} argument(s)`);
        }
        return { k: "call", name, args };
      }
      if (Object.prototype.hasOwnProperty.call(CONSTS, name)) return { k: "num", v: CONSTS[name] };
      throw new Error(`unknown symbol "${name}"`);
    }
    if (t.t === "op" && (t as { v: string }).v === "(") {
      this.expectOp("(");
      const inner = this.additive();
      this.expectOp(")");
      return inner;
    }
    throw new Error("unexpected token");
  }
}

/* ------------------------- origin correction -------------------------
   Every attack must leave from the player's own position. Rather than
   deleting input offsets (which would destroy the shape — `tanh(x+10)` is a
   completely different curve from `tanh(x)`), we keep the shape intact and
   apply a single output correction so the graph passes through (0, 0).

     y = x + 3          ->  y = x                (a bare output offset vanishes)
     y = 3tanh(x + 10)  ->  y = 3tanh(x+10)-3    (the sharp turn survives)
     y = sin(x) + 2     ->  y = sin(x)           (bare offset vanishes)
     y = sin(x + 1)     ->  y = sin(x+1)-0.841470985   (phase is preserved)

   Top-level additive constants are folded away first, so the common
   `x + 3` case still collapses cleanly to `x`.                        */

function hasVar(n: Node): boolean {
  switch (n.k) {
    case "var": return true;
    case "num": return false;
    case "neg": case "abs": return hasVar(n.a);
    case "call": return n.args.some(hasVar);
    case "bin": return hasVar(n.a) || hasVar(n.b);
  }
}

function polynomialDegree(n: Node): number | null {
  if (n.k === "num") return 0;
  if (n.k === "var") return 1;
  if (n.k === "neg") return polynomialDegree(n.a);
  if (n.k === "call" && n.name === "pow" && n.args.length === 2) {
    return polynomialDegree({ k: "bin", op: "^", a: n.args[0], b: n.args[1] });
  }
  if (n.k !== "bin") return null;
  const a = polynomialDegree(n.a), b = polynomialDegree(n.b);
  if (a === null || b === null) return null;
  if (n.op === "+" || n.op === "-") return Math.max(a, b);
  if (n.op === "*") return a + b;
  if (n.op === "/") return b === 0 ? a : null;
  const exponent = !hasVar(n.b) ? compile(n.b)(0) : NaN;
  return Number.isInteger(exponent) && exponent >= 0 ? a * exponent : null;
}

/** Round away float noise (`3*tanh(10)` is 2.99999999945) without losing a real shift. */
function tidy(v: number): number {
  const nearest = Math.round(v);
  // `3*tanh(10)` is 2.9999999876 — present it as the 3 the player typed.
  if (Math.abs(v - nearest) < 1e-6 * Math.max(1, Math.abs(nearest))) return nearest;
  return Number(v.toPrecision(10));
}

/** Peel a constant off the top of an expression: `x + 3` -> `x`, k = 3. */
function dropTopConst(n: Node): { node: Node; k: number } {
  if (n.k !== "bin" || (n.op !== "+" && n.op !== "-")) return { node: n, k: 0 };
  if (hasVar(n.b)) return { node: n, k: 0 };
  let b: number;
  try { b = compile(n.b)(0); } catch { return { node: n, k: 0 }; }
  if (!Number.isFinite(b)) return { node: n, k: 0 };
  return { node: n.a, k: n.op === "+" ? b : -b };
}

export interface Corrected {
  node: Node;
  fn: (t: number) => number;
  corrected: boolean;
}

/** Keep the authored shape; translate the whole graph so it starts at (0,0). */
export function forceOrigin(raw: Node): Corrected {
  let shape = raw;
  for (let guard = 0; guard < 12; guard++) {
    const next = dropTopConst(shape);
    if (next.node === shape) break;
    shape = next.node;
  }
  if (!hasVar(shape)) {
    // A constant is only a graph if it is actually a number: `0/0` stays undefined.
    let constant: number;
    try { constant = compile(shape)(0); } catch { constant = NaN; }
    if (!Number.isFinite(constant)) return { node: shape, fn: compile(shape), corrected: false };
    return { node: { k: "num", v: 0 }, fn: () => 0, corrected: true };
  }
  let origin: number;
  try { origin = compile(shape)(0); } catch { origin = NaN; }
  if (!Number.isFinite(origin)) {
    return { node: shape, fn: compile(shape), corrected: false };
  }
  const shift = tidy(origin);
  if (shift === 0) return { node: shape, fn: compile(shape), corrected: false };
  const shapeFn = compile(shape);
  return {
    node: { k: "bin", op: "-", a: shape, b: { k: "num", v: shift } },
    fn: (t) => shapeFn(t) - shift,
    corrected: true,
  };
}

/* --------------------------- compile --------------------------- */

export function compile(n: Node): (t: number) => number {
  switch (n.k) {
    case "num": { const v = n.v; return () => v; }
    case "var": return (t) => t;
    case "neg": { const a = compile(n.a); return (t) => -a(t); }
    case "abs": { const a = compile(n.a); return (t) => Math.abs(a(t)); }
    case "call": {
      const f = FUNCS[n.name];
      const args = n.args.map(compile);
      if (args.length === 1) { const a0 = args[0]; return (t) => f(a0(t)); }
      return (t) => f(...args.map((g) => g(t)));
    }
    case "bin": {
      const a = compile(n.a), b = compile(n.b);
      switch (n.op) {
        case "+": return (t) => a(t) + b(t);
        case "-": return (t) => a(t) - b(t);
        case "*": return (t) => a(t) * b(t);
        case "/": return (t) => a(t) / b(t);
        case "^": return (t) => Math.pow(a(t), b(t));
      }
    }
  }
}

/* --------------------------- pretty print --------------------------- */

export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  return String(Number(v.toPrecision(12)));
}

/** binding power: atoms 4, unary minus 2.5, ^ 3, * / 2, + - 1 */
function prec(n: Node): number {
  if (n.k === "bin") return n.op === "^" ? 3 : n.op === "*" || n.op === "/" ? 2 : 1;
  if (n.k === "neg") return 2.5;
  return 4;
}

export function pretty(n: Node, v = "x"): string {
  switch (n.k) {
    case "num": return fmtNum(n.v);
    case "var": return v;
    case "neg":
      if (n.a.k === "num") return fmtNum(-n.a.v);
      return prec(n.a) < 2.5 ? `-(${pretty(n.a, v)})` : `-${pretty(n.a, v)}`;
    case "abs": return `|${pretty(n.a, v)}|`;
    case "call": return `${n.name}(${n.args.map((a) => pretty(a, v)).join(",")})`;
    case "bin": {
      const wrap = (child: Node, min: number, force = false) => {
        const s = pretty(child, v);
        return force || prec(child) < min ? `(${s})` : s;
      };
      if (n.op === "^") return `${wrap(n.a, 4)}^${wrap(n.b, 3)}`;
      if (n.op === "*" && n.a.k === "num" && n.a.v === 1) return wrap(n.b, 2);
      if (n.op === "*" && n.b.k === "num" && n.b.v === 1) return wrap(n.a, 2);
      if (n.op === "*" && n.a.k === "num" && n.b.k === "var") return `${fmtNum(n.a.v)}${v}`;
      if (n.op === "*" || n.op === "/") return `${wrap(n.a, 2)}${n.op}${wrap(n.b, 3)}`;
      return `${wrap(n.a, 1)}${n.op}${wrap(n.b, 2, n.b.k === "neg")}`;
    }
  }
}

/* --------------------------- families --------------------------- */

export function familiesOf(n: Node): FamilyId[] {
  const families = new Set<FamilyId>();
  const walk = (node: Node) => {
    const degree = polynomialDegree(node);
    if (degree !== null) {
      families.add(degree <= 1 ? "linear" : degree === 2 ? "quadratic" : degree === 3 ? "cubic" : "polynomial");
      return;
    }
    if (node.k === "neg") { walk(node.a); return; }
    if (node.k === "abs") { families.add("abs"); walk(node.a); return; }
    if (node.k === "bin" && node.op === "/" && hasVar(node.b)
      && polynomialDegree(node.a) !== null && polynomialDegree(node.b) !== null) {
      families.add("rational");
      return;
    }
    if (node.k === "call") {
      const name = node.name;
      if (name === "pow") { walk({ k: "bin", op: "^", a: node.args[0], b: node.args[1] }); return; }
      if (["ln", "log", "log2", "log10"].includes(name)) families.add("logarithmic");
      else if (["asin", "acos", "atan", "arcsin", "arccos", "arctan", "asinh", "acosh", "atanh"].includes(name)) families.add("invtrig");
      else if (["sin", "cos", "tan", "sec", "csc", "cot"].includes(name)) families.add("trig");
      else if (["sinh", "cosh", "tanh"].includes(name)) families.add("hyperbolic");
      else if (["sqrt", "cbrt"].includes(name)) families.add("root");
      else if (name === "abs") families.add("abs");
      else if (name === "exp") families.add("exponential");
      else families.add("other");
      node.args.forEach(walk);
    } else if (node.k === "bin") {
      if (node.op === "^") {
        const exponent = hasVar(node.b) ? NaN : compile(node.b)(0);
        families.add(hasVar(node.b) ? "exponential" : exponent < 0 ? "rational" : "root");
      }
      walk(node.a); walk(node.b);
    }
  };
  walk(n);
  return [...families];
}

export function familyOf(n: Node): FamilyId {
  return familiesOf(n).find((f) => f !== "linear") ?? "linear";
}

/* --------------------------- parse result --------------------------- */

export interface Parsed {
  ok: boolean;
  error?: string;
  axis: "x" | "y";
  node?: Node;
  fn?: (t: number) => number;
  family?: FamilyId;
  families?: FamilyId[];
  effective?: string;
  /** true when an output correction was applied to anchor the graph to (0,0) */
  corrected?: boolean;
}

export function parseEquation(srcRaw: string): Parsed {
  const src = srcRaw.trim();
  if (!src) return { ok: false, error: "EMPTY INPUT", axis: "x" };
  if (src.length > 1024) return { ok: false, error: "EQUATION TOO LONG (1024 MAX)", axis: "x" };
  let axis: "x" | "y" = "x";
  let body = src;
  const eq = src.search(/(?<![<>!])=(?!=)/);
  if (eq >= 0) {
    const lhs = src.slice(0, eq).replace(/\s+/g, "").toLowerCase();
    body = src.slice(eq + 1);
    if (lhs === "x") axis = "y";
    else if (lhs === "y" || lhs === "f(x)" || lhs === "g(x)" || lhs === "y=f(x)") axis = "x";
    else if (lhs) return { ok: false, error: "LEFT SIDE MUST BE x OR y", axis };
  }
  try {
    const toks = tokenize(body);
    if (toks.length > 512) throw new Error("equation too complex");
    if (!toks.length) return { ok: false, error: "EMPTY INPUT", axis };
    const parser = new Parser(toks, axis === "x" ? "x" : "y");
    const raw = parser.parseAll();
    const fixed = forceOrigin(raw);
    const { node, fn } = fixed;
    const vn = axis === "x" ? "x" : "y";
    return {
      ok: true, axis, node, fn,
      family: familyOf(node),
      families: familiesOf(node),
      effective: `${axis === "x" ? "y" : "x"} = ${pretty(node, vn)}`,
      corrected: pretty(raw, vn) !== pretty(node, vn),
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message.toUpperCase(), axis };
  }
}

/* --------------------------- sampling --------------------------- */

export interface LocalPath {
  pts: Pt[];
  anchored: boolean;
  reason: "ok" | "short" | "asymptote" | "bounds";
}

/* Sampling budget. High-frequency curves such as sin(1000x) are genuinely
   dense, so they are traced as far as the budget allows and then truncated —
   never rejected as "undefined". Chord accuracy (not chord length) is what
   keeps collisions genuine; long straight chords are swept exactly. */
const SAMPLE = {
  maxPoints: 20000,
  tolerance: 0.02,
  maxStep: 0.45,
  /** Below this resolution a curve is finer than the battlefield itself, so we
      stop refining and accept a coarse step instead of giving up entirely.
      sin(1000x) is traced as the dense zigzag it actually is. */
  minStep: 0.003,
};

export function sampleLocal(fn: (t: number) => number, axis: "x" | "y", dir: 1 | -1): LocalPath {
  const safe = (t: number) => {
    try { return fn(t); } catch { return NaN; }
  };
  const origin = safe(0);
  if (!Number.isFinite(origin)) return { pts: [], anchored: false, reason: "asymptote" };
  const evaluate = (t: number) => safe(t) - origin;
  const toPt = (t: number, value: number): Pt => axis === "x" ? { x: t, y: value } : { x: value, y: t };

  const pts: Pt[] = [{ x: 0, y: 0 }];
  const limit = Math.max(COLS, ROWS) + 2;
  let reason: LocalPath["reason"] = "ok";
  let t = 0, step = 0.05, length = 0;

  while (pts.length < SAMPLE.maxPoints && Math.abs(t) <= limit) {
    const prev = pts[pts.length - 1];
    let accepted = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      const coarse = step <= SAMPLE.minStep * 1.0001;
      const nextT = t + dir * step;
      const value = evaluate(nextT);
      const p = toPt(nextT, value);
      const distance = Math.hypot(p.x - prev.x, p.y - prev.y);
      let error = 0;
      if (Number.isFinite(distance) && distance > 1e-12) {
        for (const fraction of [0.25, 0.5, 0.75]) {
          const middle = toPt(t + dir * step * fraction, evaluate(t + dir * step * fraction));
          error = Math.max(error, distToSeg(middle, prev, p));
        }
      }
      const finite = Number.isFinite(value) && Number.isFinite(distance) && Number.isFinite(error);
      if (!finite) {
        // A true hole in the domain cannot be sketched over.
        if (coarse) break;
        step = Math.max(SAMPLE.minStep, step * 0.5);
        continue;
      }
      if (error > SAMPLE.tolerance && !coarse) {
        step = Math.max(SAMPLE.minStep, step * 0.5);
        continue;
      }
      pts.push(p);
      length += distance;
      t = nextT;
      step = coarse ? SAMPLE.minStep : Math.min(SAMPLE.maxStep, step * 1.35);
      accepted = true;
      break;
    }
    if (!accepted) { reason = "asymptote"; break; }
    const last = pts[pts.length - 1];
    // Local coordinates can span the full map, not just half of it.
    if (Math.abs(last.x) > COLS + 1 || Math.abs(last.y) > ROWS + 1) { reason = "bounds"; break; }
  }
  if (pts.length < 3 || length < 1e-5) return { pts: [], anchored: false, reason: "short" };
  // Budget exhausted: the beam is truncated here, which is still a real graph.
  if (pts.length >= SAMPLE.maxPoints) reason = "bounds";
  return { pts, anchored: false, reason };
}

/** Thin a dense polyline for drawing while keeping the shape it describes. */
export function decimatePoints(pts: Pt[], budget = 1200): Pt[] {
  if (pts.length <= budget * 2) return pts;
  const out: Pt[] = [pts[0]];
  const bucket = Math.max(1, Math.ceil((pts.length - 2) / budget));
  for (let start = 0; start < pts.length - 1; start += bucket) {
    const end = Math.min(pts.length - 1, start + bucket);
    let best = -1, bestDist = -1;
    for (let i = start + 1; i < end; i++) {
      const d = distToSeg(pts[i], pts[start], pts[end]);
      if (d > bestDist) { bestDist = d; best = i; }
    }
    if (best > 0) out.push(pts[best]);
    out.push(pts[end]);
  }
  return out;
}

export function arcLength(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return l;
}

export function cumulative(pts: Pt[]): number[] {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return c;
}

export function pointAt(pts: Pt[], cum: number[], dist: number): Pt {
  if (!pts.length) return { x: 0, y: 0 };
  if (dist <= 0) return pts[0];
  const total = cum[cum.length - 1];
  if (dist >= total) return pts[pts.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= dist) lo = m; else hi = m; }
  const seg = cum[hi] - cum[lo] || 1;
  const f = (dist - cum[lo]) / seg;
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * f, y: pts[lo].y + (pts[hi].y - pts[lo].y) * f };
}

/* distance from point to segment */
export function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let u = l2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
}

export function nearestSegIndex(pts: Pt[], p: Pt): number {
  let best = 0, bd = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = distToSeg(p, pts[i - 1], pts[i]);
    if (d < bd) { bd = d; best = i - 1; }
  }
  return best;
}
