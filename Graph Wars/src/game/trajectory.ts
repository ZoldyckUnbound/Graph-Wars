import { type BlockGrid, type Pt } from "./core";
import { clipPathToWorld, tracePath } from "./geometry";
import { cumulative, decimatePoints, parseEquation, sampleLocal, type FamilyId } from "./math";

export interface Attack {
  src: string;
  effective: string;
  axis: "x" | "y";
  dir: 1 | -1;
  family: FamilyId;
  families: FamilyId[];
  /** dense path — used for genuine collision sweeps */
  world: Pt[];
  cum: number[];
  total: number;
  /** thinned path — used only for drawing */
  display: Pt[];
  displayCum: number[];
  impact: Pt | null;
  fullWorld: Pt[];
  fullCum: number[];
  fullTotal: number;
  valid: boolean;
  reason: string;
}

function buildPath(points: Pt[]) {
  return {
    world: points,
    cum: cumulative(points),
    display: decimatePoints(points),
    displayCum: cumulative(decimatePoints(points)),
  };
}

/** Spatial reach of a path — drives how long a graph takes to arrive. */
export function pathSpan(pts: Pt[]): number {
  if (!pts.length) return 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return Number.isFinite(x0) ? Math.hypot(x1 - x0, y1 - y0) : 0;
}

export function computeAttack(src: string, dir: 1 | -1, owner: Pt, grid: BlockGrid): Attack {
  const parsed = parseEquation(src);
  const attack: Attack = {
    src: src.trim(), effective: parsed.effective ?? "",
    axis: parsed.axis, dir, family: parsed.family ?? "other", families: parsed.families ?? ["other"],
    world: [], cum: [0], total: 0, display: [], displayCum: [0], impact: null,
    fullWorld: [], fullCum: [0], fullTotal: 0,
    valid: false, reason: parsed.error ?? "UNDEFINED",
  };
  if (!parsed.ok || !parsed.fn || !Number.isFinite(owner.x) || !Number.isFinite(owner.y)) return attack;
  if (grid.solidAtWorld(owner.x, owner.y)) return { ...attack, reason: "ORIGIN BLOCKED" };
  const local = sampleLocal(parsed.fn, parsed.axis, dir);
  if (local.pts.length < 2) return attack;
  const fullWorld = clipPathToWorld(local.pts.map((p) => ({ x: owner.x + p.x, y: owner.y + p.y })));
  if (fullWorld.length < 2) return attack;
  const fullCum = cumulative(fullWorld);
  const fullTotal = fullCum[fullCum.length - 1];
  if (fullTotal < 1e-9) return attack;
  const trace = tracePath(grid, fullWorld);
  const path = buildPath(trace.points);
  return {
    ...attack, valid: true, reason: "OK",
    ...path, total: path.cum[path.cum.length - 1], impact: trace.contact?.point ?? null,
    fullWorld, fullCum, fullTotal,
  };
}

// Flight retains the complete function. Check cover when the head arrives,
// so a block destroyed by an earlier shot cannot remain a ghost wall.
export function flightAttack(attack: Attack): Attack {
  const path = buildPath(attack.fullWorld);
  return {
    ...attack, ...path,
    total: path.cum[path.cum.length - 1], impact: null,
  };
}

export function segIndexAt(cum: number[], d: number): number {
  let lo = 0, hi = cum.length - 1;
  if (hi <= 0) return 0;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  return lo;
}
