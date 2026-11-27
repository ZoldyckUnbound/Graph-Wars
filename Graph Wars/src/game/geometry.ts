import { WORLD, type BlockGrid, type Pt } from "./core";

export interface Rect { minX: number; maxX: number; minY: number; maxY: number }
export interface ObstacleContact { point: Pt; cell: Pt; t: number }

export const lerpPoint = (a: Pt, b: Pt, t: number): Pt => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export function segmentRect(a: Pt, b: Pt, rect: Rect): { enter: number; exit: number } | null {
  let enter = 0, exit = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, rect.minX, rect.maxX],
    [a.y, b.y - a.y, rect.minY, rect.maxY],
  ]) {
    if (Math.abs(d) < 1e-12) {
      if (p < lo || p > hi) return null;
      continue;
    }
    const t0 = (lo - p) / d, t1 = (hi - p) / d;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
    if (enter > exit) return null;
  }
  return { enter, exit };
}

// Test the entire travelled segment, not just its sampled endpoints.
export function firstObstacleHit(grid: BlockGrid, a: Pt, b: Pt): ObstacleContact | null {
  let hit: ObstacleContact | null = null;
  const x0 = Math.max(WORLD.minX, Math.floor(Math.min(a.x, b.x) - 1e-9));
  const x1 = Math.min(WORLD.maxX - 1, Math.floor(Math.max(a.x, b.x)));
  const y0 = Math.max(WORLD.minY, Math.floor(Math.min(a.y, b.y) - 1e-9));
  const y1 = Math.min(WORLD.maxY - 1, Math.floor(Math.max(a.y, b.y)));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!grid.at(x, y)) continue;
      const interval = segmentRect(a, b, { minX: x, maxX: x + 1, minY: y, maxY: y + 1 });
      if (!interval || interval.exit < 1e-10) continue;
      if (!hit || interval.enter < hit.t) {
        hit = { point: lerpPoint(a, b, interval.enter), cell: { x, y }, t: interval.enter };
      }
    }
  }
  return hit;
}

// Returns first contact with the actual circular body, including tangencies.
export function segmentCircleEntry(a: Pt, b: Pt, center: Pt, radius: number): number | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  const ox = a.x - center.x, oy = a.y - center.y;
  const c = ox * ox + oy * oy - radius * radius;
  if (c <= 0) return 0;
  const aa = dx * dx + dy * dy;
  if (aa < 1e-18) return null;
  const bb = 2 * (ox * dx + oy * dy);
  const discriminant = bb * bb - 4 * aa * c;
  if (discriminant < 0) return null;
  const t = (-bb - Math.sqrt(discriminant)) / (2 * aa);
  return t >= 0 && t <= 1 ? t : null;
}

export function clipPathToWorld(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    if (p.x >= WORLD.minX && p.x <= WORLD.maxX && p.y >= WORLD.minY && p.y <= WORLD.maxY) {
      out.push(p);
      continue;
    }
    const a = out[out.length - 1];
    if (a) {
      const clip = segmentRect(a, p, WORLD);
      if (clip) out.push(lerpPoint(a, p, clip.exit));
    }
    break;
  }
  return out;
}

export function tracePath(grid: BlockGrid, points: Pt[]): { points: Pt[]; contact: ObstacleContact | null } {
  if (!points.length) return { points: [], contact: null };
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const contact = firstObstacleHit(grid, points[i - 1], points[i]);
    if (contact) {
      out.push(contact.point);
      return { points: out, contact };
    }
    out.push(points[i]);
  }
  return { points: out, contact: null };
}