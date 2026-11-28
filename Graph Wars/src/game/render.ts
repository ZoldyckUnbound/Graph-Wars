/* ============================================================
   GRAPH WARS — renderer: desmos-paper battlefield + cinematics
   ============================================================ */
import { BEAM_W, COLS, MAPS, PLAYER_R, ROWS, WORLD, buildWorld, type BlockGrid, type Deco, type MapDef } from "./core";
import type { Game } from "./engine";
import { pointAt } from "./math";

const BLOCK_PX = 32;

function hexA(hex: string, a: number) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}


export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cache: HTMLCanvasElement | null = null;
  cacheVer = -1;
  cacheGrid: BlockGrid | null = null;
  dpr = 1;
  t = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
  }

  resize(w: number, h: number) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
  }

  /* ---------------- block layer cache ---------------- */
  private buildCache(g: Game) {
    if (!g.world) return;
    if (!this.cache) {
      this.cache = document.createElement("canvas");
      this.cache.width = COLS * BLOCK_PX;
      this.cache.height = ROWS * BLOCK_PX;
    }
    const c = this.cache.getContext("2d")!;
    c.clearRect(0, 0, this.cache.width, this.cache.height);
    const grid = g.world.grid;
    const pal = g.world.palette;
    const S = BLOCK_PX;
    for (let cy = WORLD.minY; cy < WORLD.maxY; cy++) {
      for (let cx = WORLD.minX; cx < WORLD.maxX; cx++) {
        if (!grid.at(cx, cy)) continue;
        const tint = grid.tint[grid.idx(cx, cy)];
        const col = pal[(tint - 1 + pal.length) % pal.length];
        // canvas y is flipped: row 0 == WORLD.maxY
        const px = (cx - WORLD.minX) * S;
        const py = (WORLD.maxY - 1 - cy) * S;
        c.fillStyle = col;
        c.fillRect(px, py, S, S);
        c.fillStyle = hexA("#ffffff", 0.3);
        c.fillRect(px, py, S, S * 0.3);
        c.fillStyle = hexA("#000000", 0.16);
        c.fillRect(px, py + S * 0.78, S, S * 0.22);
        c.strokeStyle = hexA("#06121f", 0.55);
        c.lineWidth = 2;
        // outline only on exposed edges
        if (!grid.at(cx, cy + 1)) { c.beginPath(); c.moveTo(px, py + 1); c.lineTo(px + S, py + 1); c.stroke(); }
        if (!grid.at(cx, cy - 1)) { c.beginPath(); c.moveTo(px, py + S - 1); c.lineTo(px + S, py + S - 1); c.stroke(); }
        if (!grid.at(cx - 1, cy)) { c.beginPath(); c.moveTo(px + 1, py); c.lineTo(px + 1, py + S); c.stroke(); }
        if (!grid.at(cx + 1, cy)) { c.beginPath(); c.moveTo(px + S - 1, py); c.lineTo(px + S - 1, py + S); c.stroke(); }
      }
    }
    this.cacheVer = grid.revision;
    this.cacheGrid = grid;
  }

  /* ---------------- main draw ---------------- */
  draw(g: Game, dt: number) {
    this.t += dt;
    const ctx = this.ctx;
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    g.view.w = W; g.view.h = H;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // backdrop paper
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#f7f8f3");
    bg.addColorStop(1, "#eceee6");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    if (!g.world) { this.drawEmptyBackdrop(ctx, W, H); return; }
    if (this.cacheGrid !== g.world.grid || this.cacheVer !== g.world.grid.revision) this.buildCache(g);

    const z = g.cam.z;
    const sh = g.cam.shake;
    const ox = (Math.random() - 0.5) * sh;
    const oy = (Math.random() - 0.5) * sh;
    const center = g.cameraCenter();
    g.cameraOffset = { x: ox, y: oy };
    g.refreshCursor();

    ctx.save();
    ctx.translate(center.x + ox, center.y + oy);
    ctx.scale(z, -z);
    ctx.translate(-g.cam.x, -g.cam.y);

    const topLeft = g.screenToWorld(-2, -2), bottomRight = g.screenToWorld(W + 2, H + 2);
    const view = { x0: topLeft.x, x1: bottomRight.x, y0: bottomRight.y, y1: topLeft.y };

    this.drawOutOfBounds(ctx, view);
    this.drawGrid(ctx, g, view, z);
    this.drawDecos(ctx, g, view);
    this.drawHazards(ctx, g);
    if (this.cache) {
      // The cached bitmap is top-down; world coordinates are bottom-up.
      ctx.save();
      ctx.scale(1, -1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.cache, WORLD.minX, -WORLD.maxY, COLS, ROWS);
      ctx.restore();
    }
    this.drawMarkers(ctx, g);
    this.drawAimRuler(ctx, g);
    this.drawPreview(ctx, g);
    this.drawBeams(ctx, g, z);
    this.drawShockwaves(ctx, g, z);
    this.drawParticles(ctx, g);
    this.drawGhost(ctx, g, z);
    this.drawPlayers(ctx, g, z);
    ctx.restore();

    // screen-space pass
    this.drawSlowmo(ctx, g, W, H);
    this.drawLabels(ctx, g);
    this.drawCursor(ctx, g, W, H);
    this.drawBorder(ctx, g, W, H);
  }

  private drawEmptyBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number) {
    ctx.fillStyle = "#071019";
    ctx.fillRect(0, 0, W, H);
    const s = 34;
    ctx.strokeStyle = "rgba(70,130,215,0.10)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = (this.t * 5) % s; x < W; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = (this.t * 3) % s; y < H; y += s) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.strokeStyle = "rgba(120,180,255,0.20)";
    ctx.beginPath();
    ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
    ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H);
    ctx.stroke();
    const cols = ["#ff2e63", "#2f6bff", "#93e02f", "#ffd23f"];
    for (let i = 0; i < 4; i++) {
      const prog = ((this.t * 0.16 + i * 0.6) % 2.4) / 2.4;
      ctx.strokeStyle = hexA(cols[i], 0.4);
      ctx.lineWidth = 2;
      ctx.shadowColor = hexA(cols[i], 0.5);
      ctx.shadowBlur = 12;
      ctx.beginPath();
      const N = Math.floor(200 * prog);
      for (let k = 0; k <= N; k++) {
        const x = (k / 200) * 24 - 12;
        const y = Math.sin(x * (0.4 + i * 0.22) + i) * (2 + i * 0.9) + Math.cos(x * 0.3) * i;
        const px = W / 2 + x * (W / 26), py = H / 2 - y * (H / 26);
        k === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }

  private drawOutOfBounds(ctx: CanvasRenderingContext2D, v: { x0: number; y0: number; x1: number; y1: number }) {
    ctx.fillStyle = "#dfe3d8";
    const L = WORLD.minX, R = WORLD.maxX, B = WORLD.minY, T = WORLD.maxY;
    ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, B - v.y0);
    ctx.fillRect(v.x0, T, v.x1 - v.x0, v.y1 - T);
    ctx.fillRect(v.x0, B, L - v.x0, T - B);
    ctx.fillRect(R, B, v.x1 - R, T - B);
    // hatch
    ctx.save();
    ctx.beginPath();
    ctx.rect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
    ctx.rect(L, B, R - L, T - B);
    ctx.clip("evenodd");
    ctx.strokeStyle = "rgba(20,40,70,0.10)";
    ctx.lineWidth = 0.18;
    for (let i = -80; i < 160; i += 2) {
      ctx.beginPath(); ctx.moveTo(v.x0 + i, v.y0); ctx.lineTo(v.x0 + i + (v.y1 - v.y0), v.y1); ctx.stroke();
    }
    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D, g: Game, v: { x0: number; y0: number; x1: number; y1: number }, z: number) {
    const minor = z > 16;
    const origin = g.viewer ?? { x: 0, y: 0 };
    ctx.lineWidth = 1 / z;
    if (minor) {
      ctx.strokeStyle = "rgba(38,78,140,0.10)";
      ctx.beginPath();
      for (let x = origin.x + Math.ceil(v.x0 - origin.x); x <= v.x1; x++) { ctx.moveTo(x, v.y0); ctx.lineTo(x, v.y1); }
      for (let y = origin.y + Math.ceil(v.y0 - origin.y); y <= v.y1; y++) { ctx.moveTo(v.x0, y); ctx.lineTo(v.x1, y); }
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(38,78,140,0.20)";
    ctx.lineWidth = 1.4 / z;
    ctx.beginPath();
    for (let x = origin.x + Math.ceil((v.x0 - origin.x) / 5) * 5; x <= v.x1; x += 5) { ctx.moveTo(x, v.y0); ctx.lineTo(x, v.y1); }
    for (let y = origin.y + Math.ceil((v.y0 - origin.y) / 5) * 5; y <= v.y1; y += 5) { ctx.moveTo(v.x0, y); ctx.lineTo(v.x1, y); }
    ctx.stroke();

    // local axes through the viewer's origin — every player is (0,0)
    const o = g.viewer;
    if (o) {
      ctx.strokeStyle = "rgba(12,26,48,0.62)";
      ctx.lineWidth = 2.2 / z;
      ctx.beginPath();
      ctx.moveTo(v.x0, o.y); ctx.lineTo(v.x1, o.y);
      ctx.moveTo(o.x, v.y0); ctx.lineTo(o.x, v.y1);
      ctx.stroke();
      // arrow heads
      const a = 1.1;
      ctx.fillStyle = "rgba(12,26,48,0.62)";
      ctx.beginPath();
      ctx.moveTo(v.x1, o.y); ctx.lineTo(v.x1 - a, o.y + a * 0.5); ctx.lineTo(v.x1 - a, o.y - a * 0.5); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(o.x, v.y1); ctx.lineTo(o.x - a * 0.5, v.y1 - a); ctx.lineTo(o.x + a * 0.5, v.y1 - a); ctx.fill();
    }
  }

  private drawDecos(ctx: CanvasRenderingContext2D, g: Game, v: { x0: number; y0: number; x1: number; y1: number }) {
    if (!g.world) return;
    for (const d of g.world.decos) {
      if (d.x < v.x0 - 8 || d.x > v.x1 + 8 || d.y < v.y0 - 8 || d.y > v.y1 + 8) continue;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot + (d.spin ? this.t * d.spin : 0));
      ctx.globalAlpha = d.alpha;
      ctx.fillStyle = d.color;
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 0.28;
      drawDecoShape(ctx, d);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawHazards(ctx: CanvasRenderingContext2D, g: Game) {
    if (!g.world) return;
    for (const hz of g.world.hazards) {
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 2.4 + hz.x);
      const grd = ctx.createRadialGradient(hz.x, hz.y, 0, hz.x, hz.y, hz.r * (1 + pulse * 0.12));
      grd.addColorStop(0, hexA(hz.color, 0.34));
      grd.addColorStop(0.6, hexA(hz.color, 0.14));
      grd.addColorStop(1, hexA(hz.color, 0));
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.r * (1 + pulse * 0.12), 0, 7); ctx.fill();
      ctx.save();
      ctx.translate(hz.x, hz.y);
      ctx.rotate(this.t * 0.7);
      ctx.strokeStyle = hexA(hz.color, 0.75);
      ctx.lineWidth = 0.16;
      ctx.setLineDash([0.7, 0.7]);
      ctx.beginPath(); ctx.arc(0, 0, hz.r * 0.82, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.rotate(-this.t * 1.6);
      ctx.strokeStyle = hexA("#ffffff", 0.6);
      ctx.beginPath(); ctx.arc(0, 0, hz.r * 0.45, 0, 4.2); ctx.stroke();
      ctx.restore();
    }
  }

  private drawMarkers(ctx: CanvasRenderingContext2D, g: Game) {
    const o = g.viewer;
    for (const m of g.markers) {
      ctx.strokeStyle = "rgba(12,26,48,0.75)";
      ctx.lineWidth = 0.09;
      ctx.beginPath(); ctx.arc(m.x, m.y, 0.55, 0, 7); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(m.x - 0.9, m.y); ctx.lineTo(m.x + 0.9, m.y);
      ctx.moveTo(m.x, m.y - 0.9); ctx.lineTo(m.x, m.y + 0.9);
      ctx.stroke();
      if (o) {
        ctx.fillStyle = "rgba(12,26,48,0.85)";
        ctx.font = `600 ${0.62}px "IBM Plex Mono", monospace`;
        ctx.save(); ctx.scale(1, -1);
        ctx.textAlign = "left";
        ctx.fillText(`(${(m.x - o.x).toFixed(1)}, ${(m.y - o.y).toFixed(1)})`, m.x + 1, -(m.y + 0.9));
        ctx.restore();
      }
    }
  }

  /** straight ruler from your own origin to the cursor — suppressed in Hardcore */
  private drawAimRuler(ctx: CanvasRenderingContext2D, g: Game) {
    const h = g.players[g.humanId];
    if (!h || !h.alive || g.phase !== "setup" || !g.mouse.inside || g.modeId === "hardcore") return;
    const m = { x: g.mouse.wx, y: g.mouse.wy };
    ctx.save();
    ctx.strokeStyle = hexA(h.color, 0.4);
    ctx.lineWidth = 0.07;
    ctx.setLineDash([0.34, 0.34]);
    ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.lineTo(m.x, m.y); ctx.stroke();
    ctx.setLineDash([]);
    const d = Math.hypot(m.x - h.x, m.y - h.y);
    const mx = (h.x + m.x) / 2, my = (h.y + m.y) / 2;
    ctx.fillStyle = hexA("#0b1a2b", 0.85);
    ctx.beginPath(); ctx.arc(mx, my, 0.34, 0, 7); ctx.fill();
    ctx.fillStyle = "#ffd23f";
    ctx.font = `600 ${0.42}px "IBM Plex Mono", monospace`;
    ctx.save(); ctx.scale(1, -1); ctx.textAlign = "center";
    ctx.fillText(`r=${d.toFixed(1)}`, mx, -my + 0.16);
    ctx.restore();
    ctx.restore();
  }

  private drawPreview(ctx: CanvasRenderingContext2D, g: Game) {
    if (g.modeId === "hardcore") return;
    const h = g.players[g.humanId];
    if (!h) return;
    const showOwn = g.phase === "setup" && h.alive && !h.skipped && g.preview?.valid
      && g.familyAllowed(g.preview.family, g.preview.families) && g.preview.world.length > 1;
    if (showOwn) {
      const pts = g.preview!.display;
      ctx.save();
      ctx.strokeStyle = hexA(h.color, 0.85);
      ctx.lineWidth = 0.14;
      ctx.setLineDash([0.55, 0.45]);
      ctx.lineDashOffset = -this.t * 3;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = hexA(h.color, 0.5);
      const end = pts[pts.length - 1];
      ctx.beginPath(); ctx.arc(end.x, end.y, 0.42, 0, 7); ctx.fill();
      ctx.restore();
    }
    // reveal: the submitted function appears in full before it launches
    if (g.phase === "resolve" && g.modeId !== "knockout" && g.res.stage === "reveal" && g.res.banner
      && g.res.idx < g.res.queue.length) {
      const p = g.byId(g.res.queue[g.res.idx]);
      const atk = p?.attack;
      if (atk && atk.valid && atk.display.length > 1) {
        const shown = atk.display;
        const k = Math.min(1, g.res.t / 1.1);
        const n = Math.min(shown.length, Math.max(2, Math.floor(shown.length * k)));
        const atkW = shown;
        ctx.save();
        ctx.strokeStyle = hexA(p.color, 0.32);
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(atkW[0].x, atkW[0].y);
        for (let i = 1; i < n; i++) ctx.lineTo(atkW[i].x, atkW[i].y);
        ctx.stroke();
        ctx.strokeStyle = hexA("#ffffff", 0.5);
        ctx.lineWidth = 0.16;
        ctx.setLineDash([0.4, 0.5]);
        ctx.beginPath();
        ctx.moveTo(atkW[0].x, atkW[0].y);
        for (let i = 1; i < n; i++) ctx.lineTo(atkW[i].x, atkW[i].y);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawBeams(ctx: CanvasRenderingContext2D, g: Game, z: number) {
    for (const b of g.beams) {
      const atk = b.atk;
      const pts = atk.world;
      if (!pts || pts.length < 2) continue;
      // dense path for the head, thinned path for the strokes
      const disp = atk.display.length > 1 ? atk.display : pts;
      const dcum = atk.display.length > 1 ? atk.displayCum : atk.cum;
      const totalD = atk.cum[atk.cum.length - 1] || 1;
      const totalP = dcum[dcum.length - 1] || 1;
      const shown = b.dist * (totalP / totalD);
      const head = pointAt(pts, atk.cum, b.dist);
      ctx.save();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      // outer glow
      ctx.strokeStyle = hexA(b.color, 0.16);
      ctx.lineWidth = 26 / z;
      this.strokePartial(ctx, disp, dcum, shown);
      ctx.strokeStyle = hexA(b.color, 0.42);
      ctx.lineWidth = 11 / z;
      this.strokePartial(ctx, disp, dcum, shown);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = BEAM_W * 2;
      this.strokePartial(ctx, disp, dcum, shown);
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.lineWidth = Math.min(BEAM_W, 1.7 / z);
      this.strokePartial(ctx, disp, dcum, shown);
      // head
      if (!b.done) {
        const r = 14 / z;
        const grd = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, r * 2.4);
        grd.addColorStop(0, "rgba(255,255,255,0.95)");
        grd.addColorStop(0.35, hexA(b.color, 0.7));
        grd.addColorStop(1, hexA(b.color, 0));
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(head.x, head.y, r * 2.4, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
  }

  private strokePartial(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], cum: number[], dist: number) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] <= dist) ctx.lineTo(pts[i].x, pts[i].y);
      else {
        const h = pointAt(pts, cum, dist);
        ctx.lineTo(h.x, h.y);
        break;
      }
    }
    ctx.stroke();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, g: Game) {
    for (const p of g.particles) {
      const k = p.life / p.max;
      ctx.globalAlpha = Math.max(0, Math.min(1, k));
      if (p.kind === "ring") {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 0.22 * k + 0.05;
        ctx.beginPath(); ctx.arc(p.x, p.y, (1 - k) * 4.2 + 0.4, 0, 7); ctx.stroke();
      } else if (p.kind === "shard") {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.size); ctx.lineTo(p.size * 0.85, p.size * 0.7); ctx.lineTo(-p.size * 0.85, p.size * 0.7);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(6,18,31,0.55)"; ctx.lineWidth = 0.05; ctx.stroke();
        ctx.restore();
      } else if (p.kind === "chunk") {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.strokeStyle = "rgba(6,18,31,0.5)"; ctx.lineWidth = 0.05;
        ctx.strokeRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      } else if (p.kind === "confetti") {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + k * 0.9), 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawPlayers(ctx: CanvasRenderingContext2D, g: Game, z: number) {
    for (const p of g.players) {
      const r = PLAYER_R;
      if (!p.alive) {
        const k = 1 - p.elimT;
        ctx.save();
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2 / z;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * (0.6 + k * 0.4), 0, 7); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x - r * 0.45, p.y - r * 0.45); ctx.lineTo(p.x + r * 0.45, p.y + r * 0.45);
        ctx.moveTo(p.x + r * 0.45, p.y - r * 0.45); ctx.lineTo(p.x - r * 0.45, p.y + r * 0.45);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      ctx.save();
      const onStage = g.phase === "resolve" && g.modeId !== "knockout"
        && g.res.idx < g.res.queue.length && g.res.queue[g.res.idx] === p.id;
      if (onStage) {
        const pulse = 0.5 + 0.5 * Math.sin(this.t * 6);
        ctx.strokeStyle = hexA(p.color, 0.35 + pulse * 0.4);
        ctx.lineWidth = (2 + pulse * 2) / z;
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 1.1 + pulse * 0.5, 0, 7); ctx.stroke();
        ctx.strokeStyle = hexA("#ffffff", 0.5);
        ctx.lineWidth = 1.4 / z;
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 2.2 + pulse * 0.9, 0, 7); ctx.stroke();
      }
      // ground shadow
      ctx.fillStyle = "rgba(12,26,48,0.14)";
      ctx.beginPath(); ctx.ellipse(p.x, p.y - r * 0.95, r * 0.95, r * 0.34, 0, 0, 7); ctx.fill();
      // locked-in rotating ring
      if (p.locked) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(this.t * 1.5);
        ctx.strokeStyle = hexA(p.color, 0.85);
        ctx.lineWidth = 2.4 / z;
        ctx.setLineDash([0.5, 0.42]);
        ctx.beginPath(); ctx.arc(0, 0, r + 0.42 + Math.sin(this.t * 5) * 0.05, 0, 7); ctx.stroke();
        ctx.restore();
      }
      // body
      ctx.fillStyle = p.flash > 0.4 ? "#ffffff" : "#fdfdfb";
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
      const outline = Math.min(4.2 / z, r);
      ctx.lineWidth = outline;
      ctx.strokeStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, r - outline / 2, 0, 7);
      ctx.stroke();
      ctx.fillStyle = hexA(p.color, 0.18);
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.98, 0, 7); ctx.fill();
      // origin crosshair — you are always (0,0)
      ctx.strokeStyle = "rgba(10,22,40,0.75)";
      ctx.lineWidth = 1.6 / z;
      ctx.beginPath();
      ctx.moveTo(p.x - r * 0.5, p.y); ctx.lineTo(p.x + r * 0.5, p.y);
      ctx.moveTo(p.x, p.y - r * 0.5); ctx.lineTo(p.x, p.y + r * 0.5);
      ctx.stroke();
      if (p.flash > 0) {
        ctx.fillStyle = hexA("#ffffff", p.flash * 0.85);
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.5, 0, 7); ctx.fill();
      }
      // aim side indicator for the human
      if (p.id === g.humanId && g.phase === "setup") {
        const d = g.humanDir;
        ctx.save();
        ctx.translate(p.x, p.y);
        if (g.preview?.axis === "y") ctx.rotate(Math.PI / 2);
        ctx.translate(d * (r + 0.55), 0);
        ctx.fillStyle = hexA(p.color, 0.9);
        ctx.beginPath();
        ctx.moveTo(d * 0.5, 0); ctx.lineTo(-d * 0.18, 0.3); ctx.lineTo(-d * 0.18, -0.3);
        ctx.fill();
        ctx.restore();
      }
      // ring-out danger halo: the edge is always the real threat
      if (g.modeId === "knockout") {
        const gap = Math.min(p.x - WORLD.minX, WORLD.maxX - p.x, p.y - WORLD.minY, WORLD.maxY - p.y);
        if (gap < 13) {
          const k = 1 - Math.max(0, gap) / 13;
          ctx.strokeStyle = hexA("#ff2e63", 0.2 + k * 0.65);
          ctx.lineWidth = (2 + k * 5) / z;
          ctx.beginPath(); ctx.arc(p.x, p.y, r + 1.1 + k * 1.1, 0, 7); ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  /* ---------------- screen-space pass ---------------- */
  private drawShockwaves(ctx: CanvasRenderingContext2D, g: Game, z: number) {
    for (const w of g.shockwaves) {
      const k = w.life / w.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, k * k);
      ctx.strokeStyle = w.color;
      ctx.lineWidth = (w.width * (0.35 + k) * 60) / z;
      ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, 7); ctx.stroke();
      ctx.globalAlpha = Math.max(0, k * 0.5);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = (w.width * 22) / z;
      ctx.beginPath(); ctx.arc(w.x, w.y, w.r * 0.94, 0, 7); ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /** the torn silhouette of an eliminated combatant */
  private drawGhost(ctx: CanvasRenderingContext2D, g: Game, z: number) {
    const gh = g.ghost;
    if (!gh) return;
    const k = 1 - Math.max(0, Math.min(1, gh.t / 1.9));
    const fade = Math.max(0, 1 - k * 1.15);
    ctx.save();
    ctx.translate(gh.x, gh.y);
    ctx.globalAlpha = fade;
    // white-hot core
    const core = Math.max(0.05, 1.5 * (1 - k));
    const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, core * 3);
    grd.addColorStop(0, "rgba(255,255,255,0.95)");
    grd.addColorStop(0.4, hexA(gh.color, 0.6));
    grd.addColorStop(1, hexA(gh.color, 0));
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(0, 0, core * 3, 0, 7); ctx.fill();
    // torn axes flying apart
    ctx.rotate(k * 2.4);
    ctx.strokeStyle = gh.color;
    ctx.lineWidth = 3.2 / z;
    ctx.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0.5 + k * 3.4, 0);
      ctx.lineTo(1.3 + k * 7.5, 0);
      ctx.stroke();
    }
    // shattering body ring
    ctx.rotate(-k * 5);
    ctx.strokeStyle = hexA("#ffffff", fade);
    ctx.lineWidth = 2.4 / z;
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2 + k * 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_R * (1 + k * 2.6), a0, a0 + 0.55 - k * 0.4);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private drawSlowmo(ctx: CanvasRenderingContext2D, g: Game, W: number, H: number) {
    if (g.timeScale >= 0.75) return;
    const k = (0.75 - g.timeScale) / 0.65;
    ctx.save();
    const grd = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.22, W / 2, H / 2, Math.max(W, H) * 0.72);
    grd.addColorStop(0, "rgba(255,46,99,0)");
    grd.addColorStop(1, `rgba(255,46,99,${0.42 * k})`);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 0.16 * k;
    ctx.fillStyle = "#ffffff";
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private drawLabels(ctx: CanvasRenderingContext2D, g: Game) {
    const z = g.cam.z;
    for (const p of g.players) {
      const s = g.worldToScreen(p.x, p.y);
      if (s.x < -200 || s.x > g.view.w + 200 || s.y < -120 || s.y > g.view.h + 120) continue;
      const isYou = p.id === g.humanId;
      // name plate
      ctx.save();
      ctx.textAlign = "center";
      const label = p.alive ? (isYou ? `${p.name} (YOU)` : p.name) : `${p.name} ✕`;
      ctx.font = `700 ${isYou ? 13 : 12}px "Chakra Petch", sans-serif`;
      const w = ctx.measureText(label).width + 16;
      const y = s.y - PLAYER_R * z - (g.modeId === "knockout" ? 26 : 16);
      ctx.globalAlpha = p.alive ? 1 : 0.42;
      ctx.fillStyle = isYou ? p.color : "rgba(8,18,30,0.82)";
      ctx.beginPath();
      const hh = 18, rr = 3;
      ctx.moveTo(s.x - w / 2 + rr, y - hh / 2);
      ctx.lineTo(s.x + w / 2 - rr, y - hh / 2);
      ctx.quadraticCurveTo(s.x + w / 2, y - hh / 2, s.x + w / 2, y - hh / 2 + rr);
      ctx.lineTo(s.x + w / 2, y + hh / 2 - rr);
      ctx.quadraticCurveTo(s.x + w / 2, y + hh / 2, s.x + w / 2 - rr, y + hh / 2);
      ctx.lineTo(s.x - w / 2 + rr, y + hh / 2);
      ctx.quadraticCurveTo(s.x - w / 2, y + hh / 2, s.x - w / 2, y + hh / 2 - rr);
      ctx.lineTo(s.x - w / 2, y - hh / 2 + rr);
      ctx.quadraticCurveTo(s.x - w / 2, y - hh / 2, s.x - w / 2 + rr, y - hh / 2);
      ctx.fill();
      ctx.fillStyle = isYou ? "#06121f" : "#eaf2fb";
      ctx.fillText(label, s.x, y + 4.5);
      ctx.restore();

      // floating equation label for locked-in players
      if (p.locked && p.alive && p.attack) {
        const shown = p.attack.valid ? p.attack.effective || p.attack.src : "";
        const txt = shown || "Undefined";
        ctx.save();
        ctx.font = `600 12px "IBM Plex Mono", monospace`;
        const tw = Math.min(260, ctx.measureText(txt).width + 18);
        const ly = y - 24;
        ctx.fillStyle = "rgba(255,255,255,0.94)";
        ctx.strokeStyle = hexA(p.color, 0.9);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.rect(s.x - tw / 2, ly - 10, tw, 20);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#0b1a2b";
        ctx.textAlign = "center";
        ctx.fillText(txt, s.x, ly + 4, tw - 8);
        // queue position
        if (g.modeId !== "knockout" && p.lockOrder > 0) {
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(s.x - tw / 2 - 8, ly, 9, 0, 7); ctx.fill();
          ctx.fillStyle = "#06121f";
          ctx.font = `700 11px "Chakra Petch", sans-serif`;
          ctx.fillText(String(p.lockOrder), s.x - tw / 2 - 8, ly + 4);
        }
        ctx.restore();
      }
      // local coordinate readout under each player
      if (p.alive && z > 22) {
        ctx.save();
        ctx.font = `500 10px "IBM Plex Mono", monospace`;
        ctx.fillStyle = "rgba(10,22,40,0.5)";
        ctx.textAlign = "center";
        const viewer = g.viewer;
        const coords = viewer ? `(${(p.x - viewer.x).toFixed(1)}, ${(p.y - viewer.y).toFixed(1)})` : "";
        ctx.fillText(coords, s.x, s.y + PLAYER_R * z + 13);
        ctx.restore();
      }
    }
    // ghost name of the fallen
    if (g.ghost) {
      const gh = g.ghost;
      const k = 1 - Math.max(0, Math.min(1, gh.t / 1.9));
      const s2 = g.worldToScreen(gh.x, gh.y);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k * 1.2);
      ctx.textAlign = "center";
      ctx.font = `700 ${Math.round(20 + k * 26)}px "Archivo Black", sans-serif`;
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(6,18,31,0.9)";
      ctx.strokeText(gh.name.toUpperCase(), s2.x, s2.y - 34 - k * 34);
      ctx.fillStyle = gh.color;
      ctx.fillText(gh.name.toUpperCase(), s2.x, s2.y - 34 - k * 34);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    // floating combat text
    for (const t of g.texts) {
      const s = g.worldToScreen(t.x, t.y);
      const k = t.life / t.max;
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.font = `${t.weight} ${t.size}px "Chakra Petch", sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(6,18,31,0.85)";
      ctx.strokeText(t.text, s.x, s.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, s.x, s.y);
      ctx.restore();
    }
  }

  private drawCursor(ctx: CanvasRenderingContext2D, g: Game, W: number, H: number) {
    if (!g.mouse.inside || g.phase === "menu") return;
    const o = g.viewer;
    const { x, y } = g.mouse;
    ctx.save();
    ctx.strokeStyle = "rgba(12,26,48,0.35)";
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y); ctx.lineTo(W, y);
    ctx.moveTo(x, 0); ctx.lineTo(x, H);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(12,26,48,0.8)";
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 12, y); ctx.lineTo(x - 9, y);
    ctx.moveTo(x + 9, y); ctx.lineTo(x + 12, y);
    ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 9);
    ctx.moveTo(x, y + 9); ctx.lineTo(x, y + 12);
    ctx.stroke();
    if (o) {
      const lx = g.mouse.wx - o.x, ly = g.mouse.wy - o.y;
      const txt = `(${lx.toFixed(2)}, ${ly.toFixed(2)})`;
      ctx.font = `600 13px "IBM Plex Mono", monospace`;
      const w = ctx.measureText(txt).width + 16;
      const bx = Math.min(W - w - 8, x + 14), by = Math.min(H - 34, y + 14);
      ctx.fillStyle = "#0b1a2b";
      ctx.fillRect(bx, by, w, 22);
      ctx.fillStyle = "#ffd23f";
      ctx.textAlign = "left";
      ctx.fillText(txt, bx + 8, by + 15.5);
    }
    ctx.restore();
  }

  private drawBorder(ctx: CanvasRenderingContext2D, g: Game, W: number, H: number) {
    const a = g.worldToScreen(WORLD.minX, WORLD.maxY);
    const b = g.worldToScreen(WORLD.maxX, WORLD.minY);
    ctx.save();
    ctx.strokeStyle = "rgba(8,18,30,0.85)";
    ctx.lineWidth = 3;
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.strokeStyle = hexA("#2f6bff", 0.5);
    ctx.lineWidth = 1;
    ctx.strokeRect(a.x - 4, a.y - 4, b.x - a.x + 8, b.y - a.y + 8);
    ctx.restore();
    // impact flash
    if (g.flashFx > 0.001) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.55, g.flashFx * 0.5);
      ctx.fillStyle = g.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    // cinematic letterbox during intro / gameover
    const box = g.phase === "intro" ? 46 : g.phase === "gameover" ? 34 : 0;
    if (box) {
      ctx.fillStyle = "#050b13";
      const h = box;
      ctx.fillRect(0, 0, W, h);
      ctx.fillRect(0, H - h, W, h);
    }
  }
}

function drawDecoShape(ctx: CanvasRenderingContext2D, d: Deco) {
  const s = d.s;
  switch (d.kind) {
    case "circle":
      ctx.beginPath(); ctx.arc(0, 0, s, 0, 7); ctx.fill(); break;
    case "ring":
      ctx.lineWidth = s * 0.16;
      ctx.beginPath(); ctx.arc(0, 0, s, 0, 7); ctx.stroke(); break;
    case "square":
      ctx.fillRect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6); break;
    case "diamond":
      ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s, 0); ctx.lineTo(0, s); ctx.lineTo(-s, 0); ctx.closePath(); ctx.fill(); break;
    case "triangle":
      ctx.beginPath(); ctx.moveTo(0, s); ctx.lineTo(-s * 0.9, -s * 0.7); ctx.lineTo(s * 0.9, -s * 0.7); ctx.closePath(); ctx.fill(); break;
    case "plus":
      ctx.fillRect(-s, -s * 0.28, s * 2, s * 0.56);
      ctx.fillRect(-s * 0.28, -s, s * 0.56, s * 2); break;
    case "wave": {
      ctx.lineWidth = s * 0.1;
      ctx.beginPath();
      for (let i = -20; i <= 20; i++) {
        const x = (i / 20) * s;
        const y = Math.sin(i * 0.7) * s * 0.14;
        i === -20 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke(); break;
    }
    case "star": {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const rr = i % 2 === 0 ? s : s * 0.45;
        const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill(); break;
    }
  }
}

/* ---------------- map thumbnails for the vote cards ---------------- */
export function drawMapThumb(canvas: HTMLCanvasElement, mapId: string) {
  const def: MapDef = MAPS.find((m) => m.id === mapId) ?? MAPS[0];
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#fbfbf6";
  ctx.fillRect(0, 0, W, H);
  const s = Math.min(W / (WORLD.maxX - WORLD.minX), H / (WORLD.maxY - WORLD.minY));
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(s, -s);
  ctx.strokeStyle = "rgba(38,78,140,0.16)";
  ctx.lineWidth = 1 / s;
  ctx.beginPath();
  for (let x = WORLD.minX; x <= WORLD.maxX; x += 2) { ctx.moveTo(x, WORLD.minY); ctx.lineTo(x, WORLD.maxY); }
  for (let y = WORLD.minY; y <= WORLD.maxY; y += 2) { ctx.moveTo(WORLD.minX, y); ctx.lineTo(WORLD.maxX, y); }
  ctx.stroke();
  const w = buildWorld(def);
  for (const d of w.decos) {
    ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot);
    ctx.globalAlpha = Math.min(0.7, d.alpha + 0.15);
    ctx.fillStyle = d.color; ctx.strokeStyle = d.color; ctx.lineWidth = 0.3;
    drawDecoShape(ctx, d);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  for (const hz of w.hazards) {
    ctx.fillStyle = hexA(hz.color, 0.28);
    ctx.beginPath(); ctx.arc(hz.x, hz.y, hz.r, 0, 7); ctx.fill();
  }
  const g = w.grid;
  for (let cy = WORLD.minY; cy < WORLD.maxY; cy++)
    for (let cx = WORLD.minX; cx < WORLD.maxX; cx++) {
      if (!g.at(cx, cy)) continue;
      ctx.fillStyle = w.palette[(g.tint[g.idx(cx, cy)] - 1 + w.palette.length) % w.palette.length];
      ctx.fillRect(cx, cy, 1.02, 1.02);
    }
  ctx.strokeStyle = "rgba(8,18,30,0.8)";
  ctx.lineWidth = 2 / s;
  ctx.strokeRect(WORLD.minX, WORLD.minY, WORLD.maxX - WORLD.minX, WORLD.maxY - WORLD.minY);
  ctx.restore();
}

/* ---------------- animated menu backdrop ---------------- */
export function drawMenuBackdrop(canvas: HTMLCanvasElement, t: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
    canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#060d16";
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;
  const s = Math.min(W, H) / 26;
  ctx.strokeStyle = "rgba(90,150,230,0.10)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = cx % s; x < W; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = cy % s; y < H; y += s) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
  ctx.strokeStyle = "rgba(120,180,255,0.28)";
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();

  const curves: Array<[string, (x: number) => number, number]> = [
    ["#ff2e63", (x) => Math.sin(x * 0.7) * 3.2, 0],
    ["#2f6bff", (x) => 0.16 * x * x - 4, 1.7],
    ["#93e02f", (x) => Math.tanh(x * 0.6) * 4.4, 3.1],
    ["#ffd23f", (x) => 0.05 * x * x * x * 0.4, 4.4],
    ["#17c3e8", (x) => Math.sin(x * 1.7) * Math.exp(-Math.abs(x) * 0.09) * 5, 5.6],
  ];
  for (const [col, fn, ph] of curves) {
    const prog = ((t * 0.22 + ph) % 6.2) / 6.2;
    ctx.strokeStyle = hexA(col, 0.5);
    ctx.lineWidth = 2.2;
    ctx.shadowColor = hexA(col, 0.55);
    ctx.shadowBlur = 14;
    ctx.beginPath();
    const N = Math.floor(240 * prog);
    for (let i = 0; i <= N; i++) {
      const x = -12 + (i / 240) * 24;
      const y = fn(x);
      const px = cx + x * s, py = cy - y * s;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (prog < 0.995) {
      const x = -12 + prog * 24;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(cx + x * s, cy - fn(x) * s, 3.2, 0, 7); ctx.fill();
    }
  }
  // drifting decorations
  const shapes = [
    [0.14, 0.2, "#ff2e63", "star"], [0.86, 0.24, "#ffd23f", "circle"],
    [0.2, 0.8, "#17c3e8", "triangle"], [0.8, 0.78, "#93e02f", "square"],
    [0.5, 0.12, "#2f6bff", "diamond"],
  ] as const;
  for (let i = 0; i < shapes.length; i++) {
    const [fx, fy, col, kind] = shapes[i];
    ctx.save();
    ctx.translate(W * fx, H * fy + Math.sin(t * 0.8 + i) * 12);
    ctx.rotate(t * 0.25 + i);
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 3;
    drawDecoShape(ctx, { kind, x: 0, y: 0, s: 16, color: col, rot: 0, alpha: 0.4 } as Deco);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

export function drawPlayerToken(canvas: HTMLCanvasElement, color: string, alive: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const s = canvas.width;
  ctx.clearRect(0, 0, s, s);
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.globalAlpha = alive ? 1 : 0.4;
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(0, 0, s * 0.34, 0, 7); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = s * 0.1;
  ctx.stroke();
  ctx.strokeStyle = "rgba(10,22,40,0.7)"; ctx.lineWidth = s * 0.045;
  ctx.beginPath();
  ctx.moveTo(-s * 0.17, 0); ctx.lineTo(s * 0.17, 0);
  ctx.moveTo(0, -s * 0.17); ctx.lineTo(0, s * 0.17);
  ctx.stroke();
  ctx.restore();
}

