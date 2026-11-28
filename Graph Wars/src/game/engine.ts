/* ============================================================
   GRAPH WARS — engine: phases, voting, turns, beams, camera
   ============================================================ */
import {
  BEAM_W, COLS, MAPS, PLAYER_R, ROWS, WORLD, buildWorld, mapById,
  type BlockGrid, type Deco, type Hazard, type Pt, type World,
} from "./core";
import {
  FAMILY_LABEL, ROULETTE_FAMILIES, parseEquation, pointAt,
  type FamilyId,
} from "./math";
import { computeAttack, flightAttack, pathSpan, segIndexAt, type Attack } from "./trajectory";
import { firstObstacleHit, lerpPoint, segmentCircleEntry } from "./geometry";
import { bandOf, botLockTime, botVotes, equationDifficulty, makeBots, planBotShot, skillFor, PLAYER_COLORS } from "./bots";
import { sfx } from "./audio";

export type ModeId = "classic" | "roulette" | "knockout" | "hardcore";
export type Phase =
  | "menu" | "votemap" | "votemode" | "votemap-pending" | "votemode-pending"
  | "intro" | "setup" | "resolve" | "gameover";

export interface ModeDef { id: ModeId; name: string; tag: string; desc: string; rules: string[]; accent: string; }

export const MODES: ModeDef[] = [
  {
    id: "classic", name: "CLASSIC", tag: "TURN ORDER = LOCK ORDER", accent: "#2f6bff",
    desc: "Full function library, live preview. First to lock in fires first.",
    rules: ["Preview line shown", "One life — a single graph through you ends it", "Unlocking pushes you to the back of the queue", "10-round limit: eliminations, then hits; tied scores draw"],
  },
  {
    id: "roulette", name: "ROULETTE", tag: "ONE FAMILY PER ROUND", accent: "#ffd23f",
    desc: "Linear is always legal. Each round rolls a fresh extra family, never the same one twice in a row.",
    rules: ["Linear + one randomly rolled family per round", "The rolled family never repeats back to back", "Off-family shots come back UNDEFINED", "10-round limit: eliminations, then hits; tied scores draw"],
  },
  {
    id: "knockout", name: "KNOCKOUT", tag: "SIMULTANEOUS FIRE", accent: "#ff7a1a",
    desc: "Everyone launches at once and graphs shove hard. Get knocked past the arena edge and you are out.",
    rules: ["Everybody is anchored — nobody walks", "Graphs shove you 2.5x harder than before", "Knocked past the arena edge and you are eliminated", "Cover absorbs knockback — walls are survival", "8-round limit: eliminations, then hits; ties draw"],
  },
  {
    id: "hardcore", name: "HARDCORE", tag: "NO PREVIEW", accent: "#ff2e63",
    desc: "No aim assist. Only your cursor coordinates and your intuition.",
    rules: ["Preview line removed entirely", "Long curves can strike several opponents", "Pure mathematical instinct", "10-round limit: eliminations, then hits; tied scores draw"],
  },
];

export const modeById = (id: string) => MODES.find((m) => m.id === id) ?? MODES[0];

/* ------------------------------- entities ------------------------------- */

export interface P {
  id: number; name: string; color: string; isHuman: boolean; tier: number;
  x: number; y: number; vx: number; vy: number;
  alive: boolean;
  disconnected?: boolean;
  locked: boolean; skipped: boolean; lockOrder: number;
  src: string; dir: 1 | -1; attack: Attack | null; family: FamilyId | null;
  decideAt: number; willLock: boolean; planAt: number; planned: { src: string; dir: 1 | -1 } | null;
  kills: number; shots: number; hits: number; damage: number;
  flash: number; lockPulse: number; elimT: number; hitT: number; deathT: number;
  focus: boolean;
}

export interface Beam {
  owner: number; atk: Attack; dist: number; speed: number; checked: number;
  done: boolean; color: string; born: number; headFx: number;
  hitPlayers: Set<number>;
  impactCell: Pt | null;
}

export interface KillEvent {
  id: number; killer: string; killerColor: string; victim: string; victimColor: string;
  eq: string; family: string; round: number; kind: "graph" | "ringout"; t: number;
}

export interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  size: number; color: string; kind: "spark" | "chunk" | "ring" | "confetti" | "smoke" | "shard";
  rot: number; vr: number; grav: number;
}

export interface Shock { x: number; y: number; r: number; max: number; life: number; maxLife: number; color: string; width: number; }

export interface FloatText {
  x: number; y: number; vy: number; life: number; max: number;
  text: string; color: string; size: number; weight: string;
}

export interface Notif { id: number; text: string; sub?: string; kind: "info" | "kill" | "bad" | "good" | "round"; t: number; }

interface ResolveState {
  queue: number[]; idx: number; stage: "reveal" | "fire" | "undefined" | "pause" | "sim" | "settle";
  t: number; beam: Beam | null; banner: { name: string; eq: string; color: string; tag: string } | null;
}

/* ------------------------------- helpers ------------------------------- */

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** A graph shoves hard enough that the arena edge is always a threat. */
const KNOCKBACK = 67.5;
const RING_MARGIN = PLAYER_R * 0.6;

/* ------------------------------- engine ------------------------------- */

export class Game {
  phase: Phase = "menu";
  time = 0;
  rnd = mulberry32((Math.random() * 1e9) | 0);
  private fxRnd = mulberry32(0);
  onlineSimulation = false;

  private fxRandom() {
    return this.onlineSimulation ? this.fxRnd() : this.rnd();
  }
  view = { w: 1280, h: 760 };
  cameraOffset = { x: 0, y: 0 };
  viewPadding = { top: 76, bottom: 260, left: 20, right: 20 };

  mapId = "arena";
  modeId: ModeId = "classic";
  world: World | null = null;
  gridVersion = 0;

  players: P[] = [];
  humanId = 0;
  spectateId = -1;
  round = 0;
  maxRounds = 20;
  roundTime = 60;
  roundStartT = 0;
  rouletteFamily: FamilyId | null = null;
  lastRouletteFamily: FamilyId | null = null;
  lockSeq = 0;
  winner: number | null = null;
  resultReason = "";
  matchOver = false;

  beams: Beam[] = [];
  shockwaves: Shock[] = [];
  ghost: { x: number; y: number; color: string; t: number; name: string } | null = null;
  kills: KillEvent[] = [];
  killId = 1;
  killCard: KillEvent | null = null;
  killCardT = 0;
  particles: Particle[] = [];
  texts: FloatText[] = [];
  notifs: Notif[] = [];
  notifId = 1;

  voteKind: "map" | "mode" = "map";
  voteT = 15;
  votes: number[] = [];
  humanVote = -1;
  private onlineVotes = new Map<number, number>();
  voteResult: { idx: number; label: string; tie: boolean } | null = null;
  voteFlash = 0;
  botVoteAt: number[] = [];

  introT = 0;
  introStage = 0;
  res: ResolveState = { queue: [], idx: 0, stage: "reveal", t: 0, beam: null, banner: null };

  cam = { x: 0, y: 0, z: 30, tx: 0, ty: 0, tz: 30, shake: 0, roll: 0 };
  freeCam = false;
  mapFitted = false;
  timeScale = 1;
  flashFx = 0;
  flashColor = "#ffffff";
  mouse = { x: 0, y: 0, wx: 0, wy: 0, inside: false };
  markers: Pt[] = [];
  keys: Record<string, boolean> = {};

  humanSrc = "";
  humanDir: 1 | -1 = 1;
  humanError = "";
  humanEffective = "";
  humanFamily: FamilyId | null = null;
  humanCorrected = false;
  preview: Attack | null = null;
  previewKey = "";
  lockShake = 0;
  private previousPositions = new Map<number, Pt>();

  /* ---------------------------- lifecycle ---------------------------- */

  startMatch(name: string, seed = (Math.random() * 1e9) | 0) {
    this.quitToMenu();
    this.rnd = mulberry32(seed);
    this.fxRnd = mulberry32(seed ^ 0x5f3759df);
    this.onlineSimulation = false;
    const botCount = 5 + Math.floor(this.rnd() * 4); // 5..8
    const bots = makeBots(botCount, this.rnd, 0);
    this.players = [
      { ...this.blankPlayer(0, name.trim() || "YOU", PLAYER_COLORS[0], false, -1) },
      ...bots.map((b, i) => this.blankPlayer(i + 1, b.name, b.color, true, b.tier)),
    ];
    this.humanId = 0;
    this.spectateId = -1;
    this.round = 0;
    this.winner = null;
    this.matchOver = false;
    this.beams = [];
    this.particles = [];
    this.texts = [];
    this.notifs = [];
    this.markers = [];
    this.world = null;
    this.humanSrc = "";
    this.humanDir = 1;
    this.humanError = "";
    this.preview = null;
    this.onlineVotes.clear();
    this.startVote("map");
  }

  /** Starts the same game rules with a shared, server-issued roster and seed. */
  startOnlineMatch(roster: Array<{ name: string }>, localSlot: number, seed: number) {
    this.quitToMenu();
    this.rnd = mulberry32(seed);
    this.fxRnd = mulberry32(seed ^ 0x5f3759df);
    this.onlineSimulation = true;
    const realPlayers = roster.slice(0, 8);
    const bots = makeBots(Math.max(0, 8 - realPlayers.length), this.rnd, 0);
    this.players = [
      ...realPlayers.map((player, i) => this.blankPlayer(i, player.name.trim() || `PLAYER ${i + 1}`, PLAYER_COLORS[i % PLAYER_COLORS.length], false, -1)),
      ...bots.map((bot, i) => this.blankPlayer(realPlayers.length + i, bot.name, bot.color, true, bot.tier)),
    ];
    this.humanId = localSlot >= 0 && localSlot < realPlayers.length ? localSlot : -1;
    this.spectateId = this.players.find((p) => p.alive && p.id !== this.humanId)?.id ?? 0;
    this.round = 0;
    this.winner = null;
    this.matchOver = false;
    this.beams = [];
    this.particles = [];
    this.texts = [];
    this.notifs = [];
    this.markers = [];
    this.world = null;
    this.humanSrc = "";
    this.humanDir = 1;
    this.humanError = "";
    this.preview = null;
    this.onlineVotes.clear();
    this.startVote("map");
  }

  private blankPlayer(id: number, name: string, color: string, isBot: boolean, tier: number): P {
    return {
      id, name, color, isHuman: !isBot, tier,
      x: 0, y: 0, vx: 0, vy: 0, alive: true,
      locked: false, skipped: false, lockOrder: -1,
      src: "", dir: 1, attack: null, family: null,
      decideAt: 30, willLock: true, planAt: 0, planned: null,
      kills: 0, shots: 0, hits: 0, damage: 0,
      flash: 0, lockPulse: 0, elimT: 0, hitT: 0, deathT: -1, focus: false,
    };
  }

  private startVote(kind: "map" | "mode") {
    this.voteKind = kind;
    this.voteT = 15;
    this.humanVote = -1;
    this.onlineVotes.clear();
    this.voteResult = null;
    this.voteFlash = 0;
    const n = kind === "map" ? MAPS.length : MODES.length;
    this.votes = new Array(n).fill(0);
    this.botVoteAt = this.players.filter((p) => !p.isHuman).map(() => 1 + this.rnd() * 12.5);
    this.phase = kind === "map" ? "votemap" : "votemode";
  }

  castVote(idx: number) {
    if (this.humanId < 0) return;
    this.applyVote(this.humanId, idx);
    this.humanVote = this.onlineVotes.get(this.humanId) ?? -1;
  }

  /** Apply another connected player's input to this deterministic client simulation. */
  applyOnlineAction(playerId: number, action: { type: string; value?: string | number; dir?: 1 | -1 }) {
    const player = this.players[playerId];
    if (!player || !player.alive) return;
    if (action.type === "vote") {
      this.applyVote(playerId, Number(action.value));
      return;
    }
    if (action.type === "draft" && this.phase === "setup" && !player.locked && !player.skipped && typeof action.value === "string") {
      player.src = action.value.slice(0, 1024);
      return;
    }
    if (action.type === "direction" && this.phase === "setup" && !player.locked && !player.skipped && (action.dir === 1 || action.dir === -1)) {
      player.dir = action.dir;
      return;
    }
    if (action.type === "lock" && typeof action.value === "string" && (action.dir === 1 || action.dir === -1)) {
      this.applyLock(player, action.value.slice(0, 1024), action.dir);
    } else if (action.type === "unlock" && this.phase === "setup" && player.locked) {
      player.locked = false; player.lockOrder = -1; player.attack = null;
    } else if (action.type === "skip" && this.phase === "setup" && !player.locked) {
      player.skipped = true;
    } else if (action.type === "disconnect") {
      player.alive = false;
      player.disconnected = true;
      player.locked = false;
      player.skipped = true;
      player.deathT = this.time;
      this.pushNotif(`${player.name.toUpperCase()} DISCONNECTED`, "ELIMINATED FROM THE MATCH", "bad");
    }
  }

  private applyVote(playerId: number, idx: number) {
    if ((this.phase !== "votemap" && this.phase !== "votemode") || this.voteResult
      || !Number.isInteger(idx) || idx < 0 || idx >= this.votes.length) return;
    const previous = this.onlineVotes.get(playerId);
    if (previous === idx) return;
    if (previous !== undefined) this.votes[previous] = Math.max(0, this.votes[previous] - 1);
    this.onlineVotes.set(playerId, idx);
    this.votes[idx]++;
    if (playerId === this.humanId) this.humanVote = idx;
    sfx.vote();
  }

  private finishVote() {
    const n = this.votes.length;
    let best = -1;
    let tied: number[] = [];
    for (let i = 0; i < n; i++) {
      if (this.votes[i] > best) { best = this.votes[i]; tied = [i]; }
      else if (this.votes[i] === best) tied.push(i);
    }
    if (best <= 0) tied = Array.from({ length: n }, (_, i) => i);
    const win = tied[Math.floor(this.rnd() * tied.length)];
    this.voteResult = { idx: win, label: "", tie: tied.length > 1 };
    this.voteFlash = 1;
    sfx.voteWin();

    if (this.voteKind === "map") {
      this.mapId = MAPS[win].id;
      this.voteResult.label = MAPS[win].name;
      this.world = buildWorld(mapById(this.mapId));
      this.gridVersion++;
      this.placePlayers();
      this.pushNotif(`MAP SELECTED · ${MAPS[win].name}`, this.voteResult.tie ? "TIE — RANDOMISED" : "PLURALITY", "good");
      this.cam.x = this.cam.tx = 0; this.cam.y = this.cam.ty = 0; this.cam.z = this.cam.tz = 12;
      this.pendingNext = "vote-mode";
      this.phase = "votemode-pending";
    } else {
      this.modeId = MODES[win].id;
      this.voteResult.label = MODES[win].name;
      this.pushNotif(`MODE SELECTED · ${MODES[win].name}`, this.voteResult.tie ? "TIE — RANDOMISED" : "PLURALITY", "good");
      this.pendingNext = "intro";
      this.phase = "votemap-pending";
    }
    this.pendingT = 0;
  }

  /** Spawn points are re-rolled every match: scattered, separated, open, never in cover or hazards. */
  generateSpawns(count: number): Pt[] {
    const g = this.grid;
    const hazards = this.world!.hazards;
    const pts: Pt[] = [];
    const x0 = WORLD.minX + 3.5, x1 = WORLD.maxX - 3.5;
    const y0 = WORLD.minY + 3.5, y1 = WORLD.maxY - 3.5;
    let sep = 17;
    for (let attempt = 0; attempt < 5000 && pts.length < count; attempt++) {
      if (attempt % 500 === 499) sep = Math.max(6.5, sep - 2.2);
      const x = Math.round((x0 + this.rnd() * (x1 - x0)) * 2) / 2;
      const y = Math.round((y0 + this.rnd() * (y1 - y0)) * 2) / 2;
      if (!g.discFree(x, y, PLAYER_R + 1.2)) continue;
      if (hazards.some((h) => Math.hypot(x - h.x, y - h.y) < h.r + 2.6)) continue;
      if (pts.some((q) => Math.hypot(q.x - x, q.y - y) < sep)) continue;
      // needs breathing room: at least 3 of 8 rays must stay clear for 7 units
      let open = 0;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + this.rnd() * 0.2;
        let clear = true;
        for (let d = 1.3; d < 7.5; d += 0.55) {
          if (g.solidAtWorld(x + Math.cos(a) * d, y + Math.sin(a) * d)) { clear = false; break; }
        }
        if (clear) open++;
      }
      if (open < 3) continue;
      pts.push({ x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2 });
    }
    // authored fallbacks, then a last-ditch relaxation so nobody is left out
    if (pts.length < count) {
      const authored = [...mapById(this.mapId).spawns].sort(() => this.rnd() - 0.5);
      for (const s of authored) {
        if (pts.length >= count) break;
        const q = { x: s.x + 0.5, y: s.y + 0.5 };
        if (!pts.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 5)
          && !hazards.some((h) => Math.hypot(q.x - h.x, q.y - h.y) < h.r + 2.6)
          && g.discFree(q.x, q.y, PLAYER_R + 0.5)) pts.push(q);
      }
    }
    while (pts.length < count) {
      let best: Pt | null = null, clearance = -Infinity;
      for (let x = Math.ceil(x0); x <= x1; x += 2) {
        for (let y = Math.ceil(y0); y <= y1; y += 2) {
          if (hazards.some((h) => Math.hypot(x - h.x, y - h.y) < h.r + 2.6)) continue;
          const distance = Math.min(...pts.map((p) => Math.hypot(x - p.x, y - p.y)), 100);
          if (distance > clearance) { best = { x, y }; clearance = distance; }
        }
      }
      if (!best || clearance < PLAYER_R * 2 + 1) throw new Error("No safe spawn position available");
      g.clear(best.x, best.y, PLAYER_R + 2);
      pts.push(best);
    }
    for (let i = pts.length - 1; i > 0; i--) {
      const j = Math.floor(this.rnd() * (i + 1));
      [pts[i], pts[j]] = [pts[j], pts[i]];
    }
    for (const q of pts) g.clear(q.x, q.y, PLAYER_R + 0.5);
    return pts;
  }

  private placePlayers() {
    if (!this.world) return;
    const spawns = this.generateSpawns(this.players.length);
    this.players.forEach((p, i) => {
      const s = spawns[i % spawns.length];
      p.x = s.x; p.y = s.y;
      p.vx = 0; p.vy = 0;
      p.alive = true;
      p.kills = 0; p.shots = 0; p.hits = 0; p.damage = 0;
      p.locked = false; p.skipped = false; p.lockOrder = -1;
      p.src = ""; p.attack = null; p.family = null; p.elimT = 0; p.hitT = 0; p.deathT = -1;
      p.planned = null; p.planAt = 0; p.vx = 0; p.vy = 0;
      this.world!.grid.clear(p.x, p.y, PLAYER_R + 0.35);
    });
    this.spectateId = this.players.find((p) => p.id !== this.humanId && p.alive)?.id ?? -1;
  }

  private beginIntro() {
    this.freeCam = false;
    this.introT = 0;
    this.introStage = 0;
    this.phase = "intro";
    this.round = 0;
    this.maxRounds = this.modeId === "knockout" ? 8 : 10;
    this.lastRouletteFamily = null;
    this.pushNotif("MATCH STARTING", `${mapById(this.mapId).name} · ${modeById(this.modeId).name}`, "round");
    this.cam.z = 46; this.cam.tz = 46;
  }

  skipIntro() {
    if (this.phase === "intro") { this.introT = 99; }
  }

  quitToMenu() {
    const view = this.view;
    Object.assign(this, new Game(), { view });
  }

  beginRound() {
    if (!this.world || !this.players.length) return;
    this.round++;
    this.timeScale = 1;
    this.roundTime = 60;
    this.roundStartT = this.time;
    this.lockSeq = 0;
    this.beams = [];
    this.preview = null;
    this.previewKey = "";
    this.humanSrc = "";
    this.humanDir = 1;
    this.humanError = "";
    this.humanEffective = "";
    this.humanFamily = null;
    this.humanCorrected = false;
    this.rouletteFamily = null;
    let stagger = 0;
    for (const p of this.players) {
      p.locked = false; p.skipped = false; p.lockOrder = -1; p.src = ""; p.attack = null; p.family = null;
      p.planned = null;
      if (p.isHuman) continue;
      const sk = skillFor(p.tier);
      p.willLock = bandOf(p.tier) === "afk" ? this.rnd() > 0.85 : this.rnd() > 0.04 - sk.mistake * 0.1;
      // thinking is spread across the first seconds so nobody hitches the frame
      p.planAt = 0.4 + stagger * 0.42 + this.rnd() * 0.6;
      p.decideAt = 1e6;
      stagger++;
    }
    if (this.modeId === "roulette") {
      const roll = ROULETTE_FAMILIES.filter((f) => f !== this.lastRouletteFamily);
      this.rouletteFamily = roll[Math.floor(this.rnd() * roll.length)] ?? ROULETTE_FAMILIES[0];
      this.lastRouletteFamily = this.rouletteFamily;
      this.pushNotif(`ROUND ${this.round} · FAMILY UNLOCKED`, `LINEAR + ${FAMILY_LABEL[this.rouletteFamily]}`, "round");
    } else {
      this.pushNotif(`ROUND ${this.round}`, this.modeId === "knockout" ? "SIMULTANEOUS FIRE - KNOCKBACK ONLY" : "COMPOSE YOUR FUNCTION · 60 SECONDS", "round");
    }
    sfx.roundStart();
    this.phase = "setup";
    if (this.round === 1) this.fitMap();
  }

  /* ---------------------------- human input ---------------------------- */

  setSrc(v: string) {
    if (!this.canEdit()) return;
    this.humanSrc = v.slice(0, 1024);
    this.refreshPreview();
  }
  setDir(d: 1 | -1) {
    if (!this.canEdit() || (d !== 1 && d !== -1) || this.humanDir === d) return;
    this.humanDir = d;
    sfx.click();
    this.refreshPreview();
  }
  toggleDir() { this.setDir(this.humanDir === 1 ? -1 : 1); }

  private canEdit() {
    const h = this.players[this.humanId];
    return this.phase === "setup" && h?.alive && !h.locked && !h.skipped;
  }

  private get grid(): BlockGrid {
    return this.world!.grid;
  }

  refreshPreview() {
    const h = this.players[this.humanId];
    if (!this.world || !h) return;
    const key = `${this.humanSrc}|${this.humanDir}|${h.x}|${h.y}|${this.grid.revision}|${this.rouletteFamily}`;
    if (key === this.previewKey) return;
    this.previewKey = key;
    const src = this.humanSrc.trim();
    if (!src) { this.preview = null; this.humanError = ""; this.humanEffective = ""; this.humanFamily = null; this.humanCorrected = false; return; }
    const parsed = parseEquation(src);
    this.humanFamily = parsed.family ?? null;
    this.humanCorrected = !!parsed.corrected;
    if (!parsed.ok) {
      this.humanError = parsed.error ?? "UNDEFINED";
      this.humanEffective = "";
      this.preview = null;
      return;
    }
    const atk = computeAttack(src, this.humanDir, { x: h.x, y: h.y }, this.grid);
    this.preview = atk;
    this.humanEffective = atk.effective;
    this.humanError = atk.valid ? "" : atk.reason === "BLOCKED" ? "BLOCKED AT POINT BLANK" : "UNDEFINED — NO GRAPH LEAVES YOUR ORIGIN";
  }

  familyAllowed(f: FamilyId | null, families: FamilyId[] = f ? [f] : []) {
    if (this.modeId !== "roulette" || !this.rouletteFamily) return true;
    return families.length > 0 && families.every((family) => family === "linear" || family === this.rouletteFamily);
  }

  private attackFor(p: P, src = p.src, dir = p.dir): Attack {
    const atk = computeAttack(src, dir, p, this.grid);
    if (this.familyAllowed(atk.family, atk.families)) return atk;
    return { ...atk, valid: false, reason: "UNDEFINED", world: [], cum: [0], total: 0,
      impact: null, fullWorld: [], fullCum: [0], fullTotal: 0 };
  }

  humanLock() {
    const h = this.players[this.humanId];
    if (!this.canEdit()) return;
    this.refreshPreview();
    if (!this.humanSrc.trim()) { this.humanError = "TYPE A FUNCTION FIRST"; this.lockShake = 1; sfx.deny(); return; }
    this.applyLock(h, this.humanSrc, this.humanDir);
  }

  humanUnlock() {
    const h = this.players[this.humanId];
    if (!h || !h.alive || !h.locked || this.phase !== "setup") return;
    h.locked = false; h.lockOrder = -1; h.attack = null;
    this.pushNotif("YOU UNLOCKED", "RE-LOCK TO TAKE A NEW QUEUE POSITION", "info");
    sfx.unlockSoft();
  }

  humanSkip() {
    const h = this.players[this.humanId];
    if (!h || !h.alive || this.phase !== "setup" || h.locked || h.skipped) return;
    h.skipped = true;
    this.pushNotif("YOU SKIPPED THE ROUND", "", "info");
    sfx.back();
  }

  private applyLock(p: P, src: string, dir: 1 | -1) {
    if (this.phase !== "setup" || !p.alive || p.locked || p.skipped) return;
    const atk = this.attackFor(p, src, dir);
    p.src = src; p.dir = dir; p.attack = atk; p.family = atk.family;
    p.locked = true; p.skipped = false;
    p.lockOrder = ++this.lockSeq;
    p.lockPulse = 1;
    if (p.id === this.humanId) {
      sfx.lock();
      this.pushNotif(`LOCKED IN · POSITION #${p.lockOrder}`, atk.valid ? atk.effective : "Undefined", "good");
    } else {
      sfx.tick();
      const shown = atk.valid ? atk.effective : "Undefined";
      this.pushNotif(`${p.name.toUpperCase()} LOCKED IN`, this.modeId === "knockout" && atk.valid ? "READY FOR SIMULTANEOUS FIRE" : shown, "info");
    }
    for (let i = 0; i < 12; i++)
      this.spark(p.x, p.y, p.color, 3 + this.fxRandom() * 5, 0.4);
  }

  pushNotif(text: string, sub: string, kind: Notif["kind"]) {
    this.notifs.unshift({ id: this.notifId++, text, sub, kind, t: this.time });
    if (this.notifs.length > 7) this.notifs.pop();
  }

  /* ---------------------------- update ---------------------------- */

  update(dtRaw: number) {
    if (!Number.isFinite(dtRaw) || dtRaw <= 0) return;
    const steps = Math.ceil(Math.min(dtRaw, 60) / 0.025);
    const slice = Math.min(dtRaw, 60) / steps;
    for (let step = 0; step < steps; step++) this.tick(slice);
  }

  private tick(dtRaw: number) {
    // elimination slow-motion
    this.timeScale += (1 - this.timeScale) * Math.min(1, dtRaw * 2.1);
    const dt = dtRaw * this.timeScale;
    this.flashFx = Math.max(0, this.flashFx - dtRaw * 1.7);
    this.killCardT = Math.max(0, this.killCardT - dtRaw);
    this.time += dt;
    this.cam.shake *= Math.pow(0.0025, dt);
    this.lockShake = Math.max(0, this.lockShake - dt * 3);
    this.voteFlash = Math.max(0, this.voteFlash - dt * 0.55);
    this.previousPositions = new Map(this.players.map((p) => [p.id, { x: p.x, y: p.y }]));
    this.stepPlayers(dt);
    this.stepParticles(dt);
    this.stepTexts(dt);
    this.stepCamera(dt);

    switch (this.phase) {
      case "votemap": case "votemode": this.updateVote(dtRaw); break;
      case "votemode-pending": case "votemap-pending": this.updatePending(dt); break;
      case "intro": this.updateIntro(dt); break;
      case "setup": this.updateSetup(dtRaw); break;
      case "resolve": this.updateResolve(dt); break;
      case "gameover": this.updateGameover(dt); break;
      default: break;
    }
  }

  pendingT = 0;
  pendingNext: "vote-mode" | "intro" | null = null;
  private updatePending(dt: number) {
    this.pendingT += dt;
    // slow cinematic drift over the freshly chosen battlefield
    const k = this.pendingT;
    this.cam.tx = Math.sin(k * 0.35) * 14;
    this.cam.ty = Math.cos(k * 0.27) * 8;
    this.cam.tz = clamp(this.cam.tz + dt * 5, 12, 19);
    if (this.pendingT >= 1.9) {
      const next = this.pendingNext;
      this.pendingNext = null;
      this.pendingT = 0;
      if (next === "vote-mode") this.startVote("mode");
      else if (next === "intro") this.beginIntro();
    }
  }

  private updateVote(dt: number) {
    this.voteT -= dt;
    const bots = this.players.filter((p) => !p.isHuman);
    for (let i = 0; i < bots.length; i++) {
      if (this.botVoteAt[i] === undefined) continue;
      this.botVoteAt[i] -= dt;
      if (this.botVoteAt[i] <= 0) {
        this.botVoteAt[i] = 1e9;
        const n = this.voteKind === "map" ? MAPS.length : MODES.length;
        const v = botVotes(bots[i].tier, n, this.rnd);
        if (v >= 0) this.votes[v]++;
      }
    }
    if (this.voteT <= 5 && this.voteT + dt > 5) sfx.tickHot();
    if (this.voteT <= 0) { this.voteT = 0; this.finishVote(); }
    this.cam.tx = Math.sin(this.time * 0.16) * 12;
    this.cam.ty = Math.cos(this.time * 0.13) * 7;
    this.cam.tz = 17;
  }

  private updateIntro(dt: number) {
    this.introT += dt;
    const t = this.introT;
    if (t < 2.4) {
      const k = t / 2.4;
      this.cam.tx = -30 + k * 26; this.cam.ty = -14 + k * 8; this.cam.tz = 30 + k * 6;
      if (this.introStage === 0) { this.introStage = 1; sfx.introHit(); this.cam.shake = 8; }
    } else if (t < 4.8) {
      const k = (t - 2.4) / 2.4;
      this.cam.tx = -4 + k * 30; this.cam.ty = -6 + k * 16; this.cam.tz = 36 - k * 14;
      if (this.introStage === 1) { this.introStage = 2; sfx.introHit(); this.cam.shake = 6; }
    } else if (t < 7.0) {
      const h = this.players[this.humanId] ?? this.players.find((p) => p.alive);
      if (!h) return;
      this.cam.tx = h.x; this.cam.ty = h.y; this.cam.tz = 34;
      if (this.introStage === 2) { this.introStage = 3; sfx.whoosh(); }
      if (Math.random() < dt * 14) this.confetti(h.x + (this.fxRandom() - 0.5) * 12, h.y + (this.fxRandom() - 0.5) * 8);
    } else {
      this.beginRound();
    }
  }

  private updateSetup(dt: number) {
    const prev = this.roundTime;
    this.roundTime -= dt;
    const sec = Math.ceil(this.roundTime);
    if (sec <= 5 && sec >= 1 && Math.ceil(prev) !== sec) sfx.tickHot();
    if (sec === 10 && Math.ceil(prev) !== 10) {
      const hu = this.players[this.humanId];
      if (hu && hu.alive && !hu.locked && !hu.skipped) {
        this.pushNotif("10 SECONDS REMAINING", "YOU HAVE NOT LOCKED IN A FUNCTION", "bad");
        sfx.tickHot();
      }
    }
    const elapsed = 60 - this.roundTime;

    for (const p of this.players) {
      if (!p.alive || p.isHuman || p.locked || p.skipped) continue;
      if (!p.planned && elapsed >= p.planAt) {
        if (!p.willLock) { p.skipped = true; continue; }
        const shot = this.botPlan(p);
        if (!shot) { p.skipped = true; continue; }
        p.planned = shot;
        // lock-in clock is derived from how complex the finished equation is
        p.decideAt = Math.min(57, Math.max(elapsed + 0.4 + this.rnd(),
          botLockTime(p.tier, equationDifficulty(shot.src), this.rnd) + (shot.lockDelay ?? 0)));
      }
      if (p.planned && elapsed >= p.decideAt) {
        const shot = p.planned;
        p.planned = null;
        this.applyLock(p, shot.src, shot.dir);
      }
    }

    this.refreshPreview();
    if (this.roundTime <= 0) {
      this.roundTime = 0;
      this.buzzerFire();
    }
    const allSet = this.players.filter((p) => p.alive).every((p) => p.locked || p.skipped);
    if (this.roundTime <= 0 || allSet) this.startResolve();
  }

  private botPlan(p: P) {
    return planBotShot(
      { id: p.id, x: p.x, y: p.y },
      this.players.filter((q) => q.id !== p.id).map((q) => ({
        id: q.id, x: q.x, y: q.y, alive: q.alive, kills: q.kills, threat: q.damage,
      })),
      this.grid, p.tier,
      this.modeId === "roulette" ? this.rouletteFamily : null,
      this.rnd,
    );
  }

  /** The buzzer fires whatever is sitting in the input — no free passes. */
  private buzzerFire() {
    let auto = 0;
    for (const p of this.players) {
      if (!p.alive || p.locked || p.skipped) continue;
      if (p.isHuman) {
        const src = p.id === this.humanId ? this.humanSrc.trim() : p.src.trim();
        const dir = p.id === this.humanId ? this.humanDir : p.dir;
        if (!src) { p.skipped = true; continue; }
        this.applyLock(p, src, dir);
        this.pushNotif("BUZZER - AUTO-SUBMITTED", p.attack?.valid ? "QUEUED AFTER LOCKED SHOTS" : "Undefined", "bad");
        auto++;
        continue;
      }
      const shot = p.planned ?? this.botPlan(p);
      p.planned = null;
      if (!shot) { p.skipped = true; continue; }
      this.applyLock(p, shot.src, shot.dir);
      auto++;
    }
    if (auto) {
      sfx.tickHot();
      this.cam.shake = Math.max(this.cam.shake, 5);
      this.floatText(this.viewer.x, this.viewer.y + 2.4, "BUZZER", "#ffd23f", 30, "700");
    }
  }

  /* ---------------------------- resolve ---------------------------- */

  private startResolve() {
    if (this.players.filter((p) => p.alive).length <= 1) {
      this.finishMatch(this.players.filter((p) => p.alive));
      return;
    }
    const shooters = this.players.filter((p) => p.alive && p.locked).sort((a, b) => a.lockOrder - b.lockOrder);
    if (this.modeId === "knockout") {
      this.beams = [];
      for (const p of shooters) {
        const atk = this.attackFor(p);
        p.attack = atk;
        if (!atk.valid) { this.notifyUndefined(p); continue; }
        this.beams.push(this.createBeam(p, atk));
        p.shots++;
      }
      this.res = { queue: [], idx: 0, stage: this.beams.length ? "sim" : "settle", t: 0, beam: null, banner: null };
      if (this.beams.length) { sfx.launch(0.8); this.cam.shake = 9; }
      this.pushNotif("ALL GRAPHS LAUNCHED", `${this.beams.length} SIMULTANEOUS ATTACKS IN FLIGHT`, "round");
    } else {
      this.res = { queue: shooters.map((p) => p.id), idx: 0, stage: "reveal", t: 0, beam: null, banner: null };
      if (!shooters.length) {
        this.res.stage = "pause";
        this.pushNotif("NO GRAPHS FIRED", "EVERY SURVIVOR SKIPPED THE ROUND", "info");
      } else this.enterReveal();
    }
    this.phase = "resolve";
  }

  private enterReveal() {
    const r = this.res;
    while (r.idx < r.queue.length && !this.byId(r.queue[r.idx])?.alive) r.idx++;
    if (r.idx >= r.queue.length) { r.stage = "pause"; r.t = 0; r.banner = null; return; }
    const p = this.byId(r.queue[r.idx]);
    r.stage = "reveal"; r.t = 0; r.beam = null;
    const atk = this.attackFor(p);
    p.attack = atk;
    if (!atk || !atk.valid) {
      r.banner = { name: p.name, eq: "", color: p.color, tag: "UNDEFINED" };
    } else {
      r.banner = {
        name: p.name, eq: atk.effective || atk.src, color: p.color,
        tag: FAMILY_LABEL[atk.family] + (p.id === this.humanId ? " · YOU" : ""),
      };
      if (p.id !== this.humanId) this.pushNotif(`${p.name.toUpperCase()} SUBMITTED`, atk.effective || atk.src, "info");
    }
  }

  private launchCurrent() {
    const r = this.res;
    if (r.idx >= r.queue.length) { r.stage = "pause"; r.t = 1; return; }
    const p = this.byId(r.queue[r.idx]);
    if (!p?.alive) { r.stage = "pause"; r.t = 0; return; }
    p.attack = this.attackFor(p);
    if (!p.attack.valid) { r.stage = "undefined"; r.t = 0; this.notifyUndefined(p); return; }
    const beam = this.createBeam(p, p.attack);
    r.beam = beam; this.beams = [beam];
    r.stage = "fire"; r.t = 0;
    sfx.launch(1 + (this.fxRandom() - 0.5) * 0.2);
    this.cam.shake = 7;
    p.shots++;
    for (let i = 0; i < 18; i++) this.spark(p.x, p.y, p.color, 5 + this.fxRandom() * 9, 0.55);
  }

  private createBeam(p: P, attack: Attack): Beam {
    const atk = flightAttack(attack);
    // Travel time tracks spatial reach, so a densely oscillating graph still
    // arrives at the same pace as a plain line covering the same ground.
    const base = this.modeId === "knockout" ? 18 : this.modeId === "hardcore" ? 62 : 54;
    const speed = atk.total / clamp(pathSpan(atk.world) / base, 0.35, 8);
    return {
      owner: p.id, atk, dist: 0, checked: 0,
      speed,
      done: false, color: p.color, born: this.time, headFx: 0,
      hitPlayers: new Set(), impactCell: null,
    };
  }

  private notifyUndefined(p: P) {
    p.skipped = true;
    this.pushNotif("Undefined", `${p.name.toUpperCase()} SKIPS THE ROUND`, "bad");
    this.floatText(p.x, p.y + 1.6, "Undefined", "#ff2e63", 26, "700");
    sfx.undefinedErr();
  }

  private updateResolve(dt: number) {
    const r = this.res;
    r.t += dt;
    if (this.modeId === "knockout") {
      if (r.stage === "sim") {
        let live = 0;
        for (const b of this.beams) {
          if (b.done) continue;
          live++;
          b.dist = Math.min(b.atk.total, b.dist + b.speed * dt);
          this.scanBeam(b);
          if (b.dist >= b.atk.total) { this.finishBeam(b); }
          else if (Math.random() < dt * 26) {
            const h = pointAt(b.atk.world, b.atk.cum, b.dist);
            this.spark(h.x, h.y, b.color, 2.5, 0.28);
          }
        }
        // camera on action (or on whoever the human is spectating)
        const heads = this.beams.filter((b) => !b.done).map((b) => pointAt(b.atk.world, b.atk.cum, b.dist));
        const focus = this.viewer;
        const pts = heads.length ? heads : [{ x: focus.x, y: focus.y }];
        this.framePoints(pts, 16, 40, focus.alive ? { x: focus.x, y: focus.y } : null);
        if (!live) { r.stage = "settle"; r.t = 0; }
      } else if (r.stage === "settle") {
        const focus = this.viewer;
        this.framePoints([{ x: focus.x, y: focus.y }], 26, 32, null);
        if (r.t > 1.9) this.endRound();
      }
      return;
    }

    // turn-based
    const shooter = r.idx < r.queue.length ? this.byId(r.queue[r.idx]) : null;
    if (r.stage === "reveal") {
      if (shooter) this.framePoints([{ x: shooter.x, y: shooter.y }], 34, 40, null);
      if (r.t > 1.5) this.launchCurrent();
    } else if (r.stage === "fire") {
      const b = r.beam!;
      b.dist = Math.min(b.atk.total, b.dist + b.speed * dt);
      this.scanBeam(b);
      const head = pointAt(b.atk.world, b.atk.cum, b.dist);
      if (Math.random() < dt * 40) this.spark(head.x, head.y, b.color, 3, 0.3);
      if (b.dist >= b.atk.total) { this.finishBeam(b); r.stage = "pause"; r.t = 0; }
      else {
        const ahead = pointAt(b.atk.world, b.atk.cum, Math.min(b.atk.total, b.dist + 10));
        const behind = pointAt(b.atk.world, b.atk.cum, Math.max(0, b.dist - 14));
        this.framePoints([head, ahead, behind], 22, 42, null);
      }
    } else if (r.stage === "undefined") {
      if (!shooter) { r.stage = "pause"; r.t = 1; return; }
      this.framePoints([{ x: shooter.x, y: shooter.y }], 36, 40, null);
      if (r.t > 1.25) { r.stage = "pause"; r.t = 0; }
    } else if (r.stage === "pause") {
      if (r.t > 0.65) {
        r.idx++;
        if (r.idx >= r.queue.length) this.endRound();
        else this.enterReveal();
      }
    }
  }

  // Only the newly travelled part can collide. A hit does not stop the graph;
  // only an actual solid cell or the map edge terminates it.
  private scanBeam(b: Beam) {
    if (b.done || b.dist <= b.checked) return;
    const sweepStart = b.checked, sweepEnd = b.dist;
    const span = sweepEnd - sweepStart;
    const { world: points, cum } = b.atk;
    const owner = this.byId(b.owner);
    for (let i = segIndexAt(cum, sweepStart); i < points.length - 1 && cum[i] < sweepEnd; i++) {
      const length = cum[i + 1] - cum[i];
      if (length < 1e-12) continue;
      const d0 = Math.max(sweepStart, cum[i]);
      const d1 = Math.min(sweepEnd, cum[i + 1]);
      const a = lerpPoint(points[i], points[i + 1], (d0 - cum[i]) / length);
      const end = lerpPoint(points[i], points[i + 1], (d1 - cum[i]) / length);
      const wall = firstObstacleHit(this.grid, a, end);
      const c = wall?.point ?? end;
      const endDistance = d0 + (d1 - d0) * (wall?.t ?? 1);
      const contacts: Array<{ player: P; t: number }> = [];
      for (const p of this.players) {
        if (!p.alive || p.id === b.owner || b.hitPlayers.has(p.id)) continue;
        const previous = this.modeId === "knockout" ? this.previousPositions.get(p.id) ?? p : p;
        const q0 = lerpPoint(previous, p, (d0 - sweepStart) / span);
        const q1 = lerpPoint(previous, p, (endDistance - sweepStart) / span);
        const contact = segmentCircleEntry(
          { x: a.x - q0.x, y: a.y - q0.y },
          { x: c.x - q1.x, y: c.y - q1.y }, { x: 0, y: 0 }, PLAYER_R + BEAM_W,
        );
        if (contact !== null) contacts.push({ player: p, t: contact });
      }
      contacts.sort((left, right) => left.t - right.t);
      for (const contact of contacts) {
        b.hitPlayers.add(contact.player.id);
        this.registerHit(b, contact.player, owner, {
          x: points[i + 1].x - points[i].x, y: points[i + 1].y - points[i].y,
        });
      }
      if (wall) {
        b.atk.impact = wall.point;
        b.impactCell = wall.cell;
        b.dist = endDistance;
        b.atk.total = endDistance;
        break;
      }
    }
    b.checked = b.dist;
  }

  private registerHit(b: Beam, q: P, owner: P, tangent: Pt) {
    if (!q.alive) return;
    q.hitT = 0.35; q.flash = 1;
    owner.hits++;
    const dx = tangent.x, dy = tangent.y;
    const len = Math.hypot(dx, dy) || 1;
    if (this.modeId === "knockout") {
      q.vx += (dx / len) * KNOCKBACK; q.vy += (dy / len) * KNOCKBACK;
      const speed = Math.hypot(q.vx, q.vy);
      const cap = KNOCKBACK * 1.35;
      if (speed > cap) { q.vx *= cap / speed; q.vy *= cap / speed; }
      owner.damage++;
      sfx.knock();
      this.cam.shake = Math.max(this.cam.shake, 13);
      this.floatText(q.x, q.y + 1.5, "KNOCKED", q.color, 26, "700");
      for (let i = 0; i < 22; i++) this.spark(q.x, q.y, q.color, 9, 0.5);
      this.ring(q.x, q.y, q.color);
      this.shock(q.x, q.y, q.color, 5.5, 0.4);
      this.pushNotif(`${q.name.toUpperCase()} KNOCKED BACK`, `${owner.name} · WATCH THE EDGE`, "info");
    } else {
      this.eliminate(q, owner, b);
    }
  }

  private recordKill(ev: Omit<KillEvent, "id" | "t">) {
    const full: KillEvent = { ...ev, id: this.killId++, t: this.time };
    this.kills.unshift(full);
    if (this.kills.length > 8) this.kills.pop();
    this.killCard = full;
    this.killCardT = 3.1;
    return full;
  }

  private eliminate(q: P, owner: P, b: Beam) {
    if (!q.alive) return;
    q.alive = false; q.elimT = 1.8; q.vx = 0; q.vy = 0; q.deathT = this.time;
    owner.kills++;
    const eq = b.atk.effective || b.atk.src || "—";

    /* ── the show ── */
    sfx.eliminate();
    this.timeScale = 0.1;                       // deep slow-motion
    this.flashFx = 1; this.flashColor = "#ffffff";
    this.cam.shake = Math.max(this.cam.shake, 30);
    this.ghost = { x: q.x, y: q.y, color: q.color, t: 1.9, name: q.name };
    this.shock(q.x, q.y, "#ffffff", 9, 0.5, 0.55);
    this.shock(q.x, q.y, q.color, 15, 0.85, 0.4);
    this.shock(q.x, q.y, owner.color, 22, 1.25, 0.28);
    for (let i = 0; i < 90; i++) this.spark(q.x, q.y, i % 4 === 0 ? "#ffffff" : i % 4 === 1 ? owner.color : q.color, 7 + this.fxRandom() * 26, 1.5);
    for (let i = 0; i < 26; i++) this.shard(q.x, q.y, i % 2 ? q.color : "#ffffff", 6 + this.fxRandom() * 13);
    for (let i = 0; i < 10; i++) this.ring(q.x, q.y, q.color);
    this.floatText(q.x, q.y + 2.1, "ELIMINATED", "#ff2e63", 40, "700");
    this.floatText(q.x, q.y + 0.7, eq, owner.color, 19, "600");

    this.recordKill({
      killer: owner.name, killerColor: owner.color,
      victim: q.name, victimColor: q.color,
      eq, family: FAMILY_LABEL[b.atk.family] ?? "", round: this.round, kind: "graph",
    });
    if (q.id === this.humanId) {
      this.pushNotif("YOU ARE OUT", "SPECTATING UNTIL A WINNER IS DECIDED", "bad");
      this.spectateId = this.players.find((p) => p.alive && p.id !== this.humanId)?.id ?? -1;
      sfx.defeat();
    } else if (owner.id === this.humanId) {
      this.pushNotif("ELIMINATION CONFIRMED", `${q.name.toUpperCase()} · ${eq}`, "good");
    }
  }

  private finishBeam(b: Beam) {
    if (b.done) return;
    b.done = true;
    b.dist = b.atk.total;
    if (b.atk.impact && b.impactCell && this.grid.at(b.impactCell.x, b.impactCell.y)) {
      const imp = b.atk.impact;
      const removed = this.grid.bite(imp.x, imp.y, 1.75);
      if (removed.length) {
        this.gridVersion++;
        this.cam.shake = Math.max(this.cam.shake, 11);
        sfx.chunk();
        const pal = mapById(this.mapId).palette;
        for (const c of removed) {
          for (let i = 0; i < 5; i++)
            this.particles.push({
              x: c.x + this.fxRandom(), y: c.y + this.fxRandom(),
              vx: (this.fxRandom() - 0.5) * 14, vy: (this.fxRandom() - 0.5) * 14 + 4,
              life: 0.9, max: 0.9, size: 0.18 + this.fxRandom() * 0.3,
              color: pal[Math.floor(this.fxRandom() * pal.length)], kind: "chunk",
              rot: this.fxRandom() * 6, vr: (this.fxRandom() - 0.5) * 12, grav: 22,
            });
        }
        this.floatText(imp.x, imp.y + 1.2, `-${removed.length}`, "#ffffff", 20, "700");
      }
    }
  }

  /** Knockout Mode: the arena edge is the weapon. */
  private ringOut(q: P) {
    if (!q.alive) return;
    q.alive = false; q.elimT = 1.8; q.vx = 0; q.vy = 0; q.deathT = this.time;
    sfx.eliminate();
    this.timeScale = 0.1;
    this.flashFx = 1; this.flashColor = "#ffffff";
    this.cam.shake = Math.max(this.cam.shake, 30);
    this.ghost = { x: q.x, y: q.y, color: q.color, t: 1.9, name: q.name };
    this.shock(q.x, q.y, "#ffffff", 10, 0.55, 0.55);
    this.shock(q.x, q.y, q.color, 18, 0.95, 0.4);
    this.shock(q.x, q.y, "#ff2e63", 26, 1.3, 0.26);
    for (let i = 0; i < 80; i++) {
      this.spark(q.x, q.y, i % 3 === 0 ? "#ffffff" : i % 3 === 1 ? q.color : "#ff2e63", 10 + this.fxRandom() * 24, 1.5);
    }
    for (let i = 0; i < 22; i++) this.shard(q.x, q.y, i % 2 ? q.color : "#ffffff", 8 + this.fxRandom() * 12);
    for (let i = 0; i < 8; i++) this.ring(q.x, q.y, q.color);
    this.floatText(q.x, q.y + 2.1, "RING OUT", "#ff2e63", 42, "700");
    this.recordKill({
      killer: "THE ARENA EDGE", killerColor: "#ff2e63",
      victim: q.name, victimColor: q.color,
      eq: "KNOCKED OUT OF BOUNDS", family: "RING OUT", round: this.round, kind: "ringout",
    });
    if (q.id === this.humanId) {
      this.pushNotif("YOU ARE OUT", "SPECTATING UNTIL A WINNER IS DECIDED", "bad");
      this.spectateId = this.players.find((pl) => pl.alive && pl.id !== this.humanId)?.id ?? -1;
      sfx.defeat();
    } else {
      this.pushNotif(`${q.name.toUpperCase()} KNOCKED OUT`, "LEFT THE ARENA", "kill");
    }
  }

  private decayField(strong = false) {
    if (!this.world) return;
    const g = this.world.grid;
    const want = strong ? 20 : 6;
    const rad = strong ? 2.7 : 1.9;
    const picks: Pt[] = [];
    for (let i = 0; i < 900 && picks.length < want; i++) {
      const x = WORLD.minX + this.rnd() * (WORLD.maxX - WORLD.minX);
      const y = WORLD.minY + this.rnd() * (WORLD.maxY - WORLD.minY);
      if (g.solidAtWorld(x, y)) picks.push({ x, y });
    }
    let n = 0;
    for (const q of picks) {
      const removed = g.bite(q.x, q.y, rad);
      n += removed.length;
      for (const c of removed) this.spark(c.x + 0.5, c.y + 0.5, "#ffd23f", 6, 0.8);
    }
    if (n) {
      this.gridVersion++;
      this.pushNotif("COVER DECAY", `${n} BLOCKS COLLAPSED — SIGHTLINES OPENING`, "bad");
      this.cam.shake = Math.max(this.cam.shake, 6);
      sfx.chunk();
    }
  }

  private endRound() {
    this.beams = [];
    this.res = { queue: [], idx: 0, stage: "reveal", t: 0, beam: null, banner: null };
    if (this.modeId === "knockout") {
      for (const p of this.players) {
        if (!p.alive) continue;
        for (const hz of this.world!.hazards) {
          const d = Math.hypot(p.x - hz.x, p.y - hz.y);
          if (d < hz.r) {
            const angle = Math.atan2(p.y - hz.y, p.x - hz.x);
            p.vx += Math.cos(angle) * KNOCKBACK * 0.95;
            p.vy += Math.sin(angle) * KNOCKBACK * 0.95;
            this.floatText(p.x, p.y + 1.4, "HAZARD KICK", hz.color, 22, "700");
            this.shock(p.x, p.y, hz.color, 7, 0.5);
            sfx.hit();
            break;
          }
        }
      }
    }
    const alive = this.players.filter((p) => p.alive);
    if (alive.length <= 1 || this.round >= this.maxRounds) { this.finishMatch(alive); return; }
    const strong = alive.length <= 3 || this.round >= 7;
    if (this.round >= 3 || (this.modeId === "knockout" && this.round >= 5)) this.decayField(strong);
    this.beginRound();
  }

  private finishMatch(alive: P[]) {
    let w: P | null = alive.length === 1 ? alive[0] : null;
    this.resultReason = w ? "LAST PLAYER STANDING" : "DRAW - NO SURVIVORS";
    if (alive.length > 1) {
      const compare = (a: P, b: P) => b.kills - a.kills || b.hits - a.hits || b.damage - a.damage;
      const ranked = [...alive].sort(compare);
      w = compare(ranked[0], ranked[1]) === 0 ? null : ranked[0];
      this.resultReason = w
        ? "ROUND LIMIT - ELIMINATIONS, THEN HITS"
        : "DRAW - TIED AT THE ROUND LIMIT";
    }
    this.winner = w ? w.id : null;
    this.matchOver = true;
    this.phase = "gameover";
    this.gameoverT = 0;
    if (w) {
      this.pushNotif("WINNER", `${w.name.toUpperCase()} TAKES THE MATCH`, "good");
      if (w.id === this.humanId) sfx.victory(); else sfx.defeat();
    } else this.pushNotif("MATCH DRAW", this.resultReason, "info");
  }

  gameoverT = 0;
  private updateGameover(dt: number) {
    this.gameoverT += dt;
    this.freeCam = false;
    const w = this.winner !== null ? this.byId(this.winner) : null;
    if (w) {
      this.cam.tx = w.x; this.cam.ty = w.y;
      this.cam.tz = clamp(30 + Math.sin(this.time * 0.5) * 3, 26, 40);
      if (this.gameoverT < 4 && Math.random() < dt * 30) this.confetti(w.x + (this.fxRandom() - 0.5) * 26, w.y + 14);
    }
    for (const p of this.players) if (!p.alive) p.elimT = Math.max(0, p.elimT - dt);
  }

  /* ---------------------------- movement ---------------------------- */

  /** Nobody walks. Combatants are anchored to their origin; only knockback
      displacement (Knockout Mode) and screen effects move a body. */
  private stepPlayers(dt: number) {
    for (const p of this.players) {
      p.hitT = Math.max(0, p.hitT - dt);
      p.flash = Math.max(0, p.flash - dt * 2.6);
      p.lockPulse = Math.max(0, p.lockPulse - dt);
      if (!p.alive) { p.elimT = Math.max(0, p.elimT - dt * 0.7); continue; }
      if (this.modeId !== "knockout" || this.phase !== "resolve" || !this.world) { p.vx = 0; p.vy = 0; continue; }
      if (![p.x, p.y, p.vx, p.vy].every(Number.isFinite)) throw new Error("Non-finite player physics");
      const fr = Math.pow(0.0035, dt);
      p.vx *= fr; p.vy *= fr;
      this.integrate(p, dt);
    }
  }

  private integrate(p: P, dt: number) {
    const steps = Math.max(1, Math.ceil((Math.hypot(p.vx, p.vy) * dt) / 0.35));
    for (let i = 0; i < steps; i++) {
      const sx = (p.vx * dt) / steps, sy = (p.vy * dt) / steps;
      if (!this.circleBlocked(p.x + sx, p.y, PLAYER_R)) p.x += sx; else p.vx *= -0.25;
      if (!this.circleBlocked(p.x, p.y + sy, PLAYER_R)) p.y += sy; else p.vy *= -0.25;
      if (this.modeId === "knockout") {
        if (p.x < WORLD.minX - RING_MARGIN || p.x > WORLD.maxX + RING_MARGIN
          || p.y < WORLD.minY - RING_MARGIN || p.y > WORLD.maxY + RING_MARGIN) {
          this.ringOut(p);
          return;
        }
      } else {
        p.x = clamp(p.x, WORLD.minX + PLAYER_R, WORLD.maxX - PLAYER_R);
        p.y = clamp(p.y, WORLD.minY + PLAYER_R, WORLD.maxY - PLAYER_R);
      }
    }
  }

  circleBlocked(x: number, y: number, r: number): boolean {
    return !this.grid.discFree(x, y, r);
  }

  /* ---------------------------- camera ---------------------------- */

  framePoints(pts: Pt[], minZ: number, maxZ: number, extra: Pt | null) {
    if (!pts.length || this.freeCam) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const all = extra ? [...pts, extra] : pts;
    for (const p of all) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const pad = 7;
    const z = Math.min(this.view.w / (x1 - x0 + pad * 2), this.view.h / (y1 - y0 + pad * 2));
    this.cam.tx = (x0 + x1) / 2;
    this.cam.ty = (y0 + y1) / 2;
    this.cam.tz = clamp(z, minZ, maxZ);
  }

  /** zoom that frames the whole 68 × 42 plane */
  cameraCenter(): Pt {
    const { top, bottom, left, right } = this.viewPadding;
    return { x: (this.view.w + left - right) / 2, y: (this.view.h + top - bottom) / 2 };
  }

  fitZoom() {
    const { top, bottom, left, right } = this.viewPadding;
    return Math.max(1, Math.min((this.view.w - left - right) / (COLS + 5), (this.view.h - top - bottom) / (ROWS + 5)));
  }
  minZoom() { return Math.min(this.fitZoom() * 0.86, 11); }

  zoomBy(factor: number, sx: number, sy: number) {
    if (!this.world || !Number.isFinite(factor) || factor <= 0) return;
    const before = this.screenToWorld(sx, sy);
    this.cam.tz = clamp(this.cam.tz * factor, this.minZoom(), 82);
    this.cam.z = this.cam.tz;
    const after = this.screenToWorld(sx, sy);
    this.cam.tx = clamp(this.cam.x + (before.x - after.x), WORLD.minX - 14, WORLD.maxX + 14);
    this.cam.ty = clamp(this.cam.y + (before.y - after.y), WORLD.minY - 14, WORLD.maxY + 14);
    this.cam.x = this.cam.tx; this.cam.y = this.cam.ty;
    this.freeCam = true;
    this.mapFitted = false;
    this.refreshCursor();
  }

  zoomStep(factor: number) { const c = this.cameraCenter(); this.zoomBy(factor, c.x, c.y); }

  panBy(dxPx: number, dyPx: number) {
    if (!this.world) return;
    this.cam.tx = clamp(this.cam.tx - dxPx / this.cam.z, WORLD.minX - 14, WORLD.maxX + 14);
    this.cam.ty = clamp(this.cam.ty + dyPx / this.cam.z, WORLD.minY - 14, WORLD.maxY + 14);
    this.cam.x = this.cam.tx; this.cam.y = this.cam.ty;
    this.freeCam = true;
    this.mapFitted = false;
    this.refreshCursor();
  }

  fitMap() {
    if (!this.world) return;
    this.cam.tx = 0; this.cam.ty = 0;
    this.cam.tz = this.fitZoom();
    this.cam.x = 0; this.cam.y = 0; this.cam.z = this.cam.tz;
    this.freeCam = true;
    this.mapFitted = true;
    this.refreshCursor();
    sfx.click();
  }

  followMe() { this.freeCam = false; this.mapFitted = false; sfx.click(); }

  private stepCamera(dt: number) {
    if (!this.freeCam && this.phase === "setup") {
      const focus = this.viewer;
      if (focus) { this.cam.tx = focus.x; this.cam.ty = focus.y; }
      this.cam.tz = 30;
    }
    const m = 14;
    this.cam.tx = clamp(this.cam.tx, WORLD.minX - m, WORLD.maxX + m);
    this.cam.ty = clamp(this.cam.ty, WORLD.minY - m, WORLD.maxY + m);
    this.cam.tz = clamp(this.cam.tz, this.minZoom(), 82);
    const k = 1 - Math.pow(0.0016, dt);
    this.cam.x += (this.cam.tx - this.cam.x) * k;
    this.cam.y += (this.cam.ty - this.cam.y) * k;
    this.cam.z += (this.cam.tz - this.cam.z) * (1 - Math.pow(0.006, dt));
    this.refreshCursor();
  }

  byId(id: number): P { return this.players[id] ?? this.players[0]; }

  screenToWorld(sx: number, sy: number): Pt {
    const c = this.cameraCenter();
    return { x: (sx - c.x - this.cameraOffset.x) / this.cam.z + this.cam.x,
      y: -(sy - c.y - this.cameraOffset.y) / this.cam.z + this.cam.y };
  }
  worldToScreen(wx: number, wy: number): Pt {
    const c = this.cameraCenter();
    return { x: (wx - this.cam.x) * this.cam.z + c.x + this.cameraOffset.x,
      y: -(wy - this.cam.y) * this.cam.z + c.y + this.cameraOffset.y };
  }

  refreshCursor() {
    const p = this.screenToWorld(this.mouse.x, this.mouse.y);
    this.mouse.wx = p.x; this.mouse.wy = p.y;
  }

  setMouse(sx: number, sy: number, inside: boolean) {
    this.mouse.x = sx; this.mouse.y = sy; this.mouse.inside = inside;
    const w = this.screenToWorld(sx, sy);
    this.mouse.wx = w.x; this.mouse.wy = w.y;
  }

  addMarker() {
    if (!this.mouse.inside) return;
    this.markers.push({ x: this.mouse.wx, y: this.mouse.wy });
    if (this.markers.length > 4) this.markers.shift();
    sfx.click();
  }
  clearMarkers() { this.markers = []; }

  /* ---------------------------- fx ---------------------------- */

  shock(x: number, y: number, color: string, max: number, life: number, width = 0.5) {
    this.shockwaves.push({ x, y, r: 0.2, max, life, maxLife: life, color, width });
  }
  shard(x: number, y: number, color: string, spd: number) {
    const a = this.fxRandom() * Math.PI * 2;
    this.particles.push({
      x, y, vx: Math.cos(a) * spd * (0.5 + this.fxRandom()), vy: Math.sin(a) * spd * (0.5 + this.fxRandom()),
      life: 1.6, max: 1.6, size: 0.22 + this.fxRandom() * 0.42, color, kind: "shard",
      rot: this.fxRandom() * 6, vr: (this.fxRandom() - 0.5) * 22, grav: 9,
    });
  }
  spark(x: number, y: number, color: string, spd: number, life: number) {
    const a = this.fxRandom() * Math.PI * 2;
    this.particles.push({
      x, y, vx: Math.cos(a) * spd * (0.4 + this.fxRandom()), vy: Math.sin(a) * spd * (0.4 + this.fxRandom()),
      life, max: life, size: 0.08 + this.fxRandom() * 0.16, color, kind: "spark",
      rot: 0, vr: 0, grav: 3,
    });
  }
  ring(x: number, y: number, color: string) {
    this.particles.push({ x, y, vx: 0, vy: 0, life: 0.55, max: 0.55, size: 0.6, color, kind: "ring", rot: 0, vr: 0, grav: 0 });
  }
  confetti(x: number, y: number) {
    const cols = ["#ff2e63", "#2f6bff", "#93e02f", "#ff7a1a", "#17c3e8", "#ffd23f"];
    this.particles.push({
      x, y, vx: (this.fxRandom() - 0.5) * 12, vy: -this.fxRandom() * 8,
      life: 3.4, max: 3.4, size: 0.28 + this.fxRandom() * 0.3,
      color: cols[Math.floor(this.fxRandom() * cols.length)], kind: "confetti",
      rot: this.fxRandom() * 6, vr: (this.fxRandom() - 0.5) * 14, grav: 11,
    });
  }
  floatText(x: number, y: number, text: string, color: string, size: number, weight: string) {
    this.texts.push({ x, y, vy: 1.5, life: 1.5, max: 1.5, text, color, size, weight });
  }
  private stepParticles(dt: number) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.life -= dt;
      w.r += (w.max - w.r) * Math.min(1, dt * 5.5);
      if (w.life <= 0) this.shockwaves.splice(i, 1);
    }
    if (this.ghost) { this.ghost.t -= dt; if (this.ghost.t <= 0) this.ghost = null; }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy -= p.grav * dt * 0.12;
      p.vx *= Math.pow(0.12, dt); p.vy *= Math.pow(0.12, dt);
      p.rot += p.vr * dt;
      if (p.kind === "confetti") { p.vy -= 9 * dt; p.vx *= Math.pow(0.6, dt); }
    }
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
  }
  private stepTexts(dt: number) {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt; t.y += t.vy * dt; t.vy *= Math.pow(0.25, dt);
      if (t.life <= 0) this.texts.splice(i, 1);
    }
  }

  /* ---------------------------- snapshot ---------------------------- */

  get viewer(): P {
    const h = this.players[this.humanId];
    if (h && h.alive) return h;
    const s = this.players[this.spectateId];
    if (s?.alive) return s;
    const next = this.players.find((p) => p.alive);
    if (next) { this.spectateId = next.id; return next; }
    return h;
  }

  setSpectate(id: number) {
    if (this.players[this.humanId]?.alive || !this.players[id]?.alive) return;
    this.spectateId = id;
    this.freeCam = false;
    this.mapFitted = false;
    sfx.spectate();
  }

  snapshot() {
    const v = this.viewer;
    const h = this.players[this.humanId];
    return {
      phase: this.phase,
      mapId: this.mapId,
      mapName: mapById(this.mapId).name,
      modeId: this.modeId,
      mode: modeById(this.modeId),
      round: this.round,
      maxRounds: this.maxRounds,
      roundTime: this.roundTime,
      rouletteFamily: this.rouletteFamily,
      rouletteLabel: this.rouletteFamily ? FAMILY_LABEL[this.rouletteFamily] : "",
      voteKind: this.voteKind,
      voteT: this.voteT,
      votes: [...this.votes],
      humanVote: this.humanVote,
      voteResult: this.voteResult,
      introT: this.introT,
      banner: this.res.banner,
      resolveStage: this.res.stage,
      resolveIdx: this.res.idx,
      resolveLen: this.res.queue.length,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, color: p.color, alive: p.alive, isHuman: p.isHuman,
        isLocal: p.id === this.humanId, disconnected: !!p.disconnected,
        locked: p.locked, skipped: p.skipped, lockOrder: p.lockOrder,
        kills: p.kills, hits: p.hits, shots: p.shots, damage: p.damage,
        src: p.locked && p.attack ? (p.attack.valid ? p.attack.src : "") : "",
        family: p.family, x: p.x, y: p.y,
      })),
      human: h ? {
        alive: h.alive, locked: h.locked, skipped: h.skipped, lockOrder: h.lockOrder,
        kills: h.kills, shots: h.shots,
        local: { x: h.x - (v ? v.x : 0), y: h.y - (v ? v.y : 0) },
      } : null,
      notifs: this.notifs.slice(0, 6),
      winner: this.winner,
      resultReason: this.resultReason,
      cursor: {
        wx: this.mouse.wx, wy: this.mouse.wy,
        lx: this.mouse.wx - (v ? v.x : 0), ly: this.mouse.wy - (v ? v.y : 0),
        inside: this.mouse.inside,
      },
      viewer: v ? { id: v.id, name: v.name, x: v.x, y: v.y, alive: v.alive } : null,
      humanError: this.humanError,
      humanEffective: this.humanEffective,
      humanFamily: this.humanFamily,
      humanCorrected: this.humanCorrected,
      humanDir: this.humanDir,
      humanAxis: this.preview ? this.preview.axis : ("x" as "x" | "y"),
      previewReach: this.modeId !== "hardcore" && this.preview?.valid ? this.preview.total : 0,
      familyOk: this.familyAllowed(this.humanFamily, this.preview?.families),
      lockShake: this.lockShake,
      markers: [...this.markers],
      alive: this.players.filter((p) => p.alive).length,
      total: this.players.length,
      gameoverT: this.gameoverT,
      beamCount: this.beams.length,
      zoom: this.cam.z,
      freeCam: this.freeCam,
      fitZoom: this.fitZoom(),
      zoomPct: Math.round((this.cam.z / 30) * 100),
      kills: this.kills.slice(0, 6),
      killCard: this.killCardT > 0 ? this.killCard : null,
      killCardT: this.killCardT,
      slowmo: this.timeScale < 0.75,
    };
  }
}

export type Snap = ReturnType<Game["snapshot"]>;
export type { Deco, Hazard };
