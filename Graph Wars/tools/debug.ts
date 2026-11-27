/* deep-dive: why do shots not connect in a live match? */
import { Game, MODES } from "../src/game/engine";
import { MAPS, PLAYER_R } from "../src/game/core";
import { planBotShot } from "../src/game/bots";

(globalThis as unknown as { window: { setTimeout: (f: () => void, ms: number) => void } }).window = {
  setTimeout: (f) => f(),
};

const g = new Game();
g.startMatch("TESTER");
g.castVote(0); g.votes[0] = 99; g.voteT = 0.001;

let locked = 0, valid = 0, invalid = 0, hits = 0, blocked = 0, selfFrozen = 0;
const missReasons: Record<string, number> = {};

let guard = 0;
let lastRound = 0;
while (g.phase !== "gameover" && guard++ < 200000) {
  g.update(1 / 30);
  if (g.phase === "votemode") {
    const mi = MODES.findIndex((m) => m.id === "classic");
    g.castVote(mi); g.votes[mi] = 99; g.voteT = 0.001;
  }
  if (g.phase === "intro") g.introT += 0.5;
  if (g.phase === "setup") {
    const h = g.players[0];
    if (h.alive && !h.locked && !h.skipped && g.roundTime < 55) {
      const foes = g.players.filter((p) => p.alive && p.id !== 0)
        .map((p) => ({ id: p.id, x: p.x, y: p.y, alive: p.alive, kills: p.kills, threat: 0 }));
      const shot = planBotShot({ id: 0, x: h.x, y: h.y }, foes, g.world!.grid, 10, g.rouletteFamily, g.rnd);
      if (shot) { g.setSrc(shot.src); g.setDir(shot.dir); g.humanLock(); } else g.humanSkip();
    }
  }
  // tally locks as they happen
  for (const p of g.players) {
    const key = `${p.id}`;
    if ((p as unknown as Record<string, number>)[`_seen${g.round}`] !== 1 && p.locked) {
      (p as unknown as Record<string, number>)[`_seen${g.round}`] = 1;
      locked++;
      if (p.attack?.valid) valid++; else { invalid++; missReasons[p.attack?.reason ?? "none"] = (missReasons[p.attack?.reason ?? "none"] ?? 0) + 1; }
      void key;
    }
  }
  if (g.round !== lastRound) {
    if (lastRound > 0) {
      const hs = g.players.reduce((a, p) => a + p.hits, 0);
      const ks = g.players.reduce((a, p) => a + p.kills, 0);
      console.log(`round ${String(lastRound).padEnd(3)} alive=${g.players.filter((p) => p.alive).length} locked=${g.players.filter((p) => p.locked).length} skipped=${g.players.filter((p) => p.skipped).length} hits=${hs} kills=${ks}`);
    }
    lastRound = g.round;
  }
}
hits = g.players.reduce((a, p) => a + p.hits, 0);
console.log("\nlocks:", locked, "valid:", valid, "invalid:", invalid, JSON.stringify(missReasons));
console.log("total hits registered:", hits);
console.log("winner:", g.winner !== null ? g.players[g.winner]?.name : "none", "rounds:", g.round);
console.log("alive:", g.players.filter((p) => p.alive).length);
console.log("\nper-player:");
for (const p of g.players) {
  let nearest = Infinity;
  for (const q of g.players) if (q.id !== p.id) nearest = Math.min(nearest, Math.hypot(p.x - q.x, p.y - q.y));
  console.log(`  ${p.name.padEnd(16)} tier=${String(p.tier).padEnd(2)} alive=${p.alive ? "Y" : "n"} kills=${p.kills} hits=${p.hits} shots=${p.shots} nearestFoe=${nearest.toFixed(1)} pos=${p.x.toFixed(1)},${p.y.toFixed(1)}`);
}

// how often is a straight line between two players blocked by cover?
let clear = 0, total = 0;
for (const p of g.players) {
  for (const q of g.players) {
    if (q.id <= p.id) continue;
    total++;
    let blockedHere = false;
    const n = 120;
    for (let i = 1; i < n; i++) {
      const x = p.x + ((q.x - p.x) * i) / n, y = p.y + ((q.y - p.y) * i) / n;
      if (g.world!.grid.solidAtWorld(x, y)) { blockedHere = true; break; }
    }
    if (!blockedHere) clear++;
  }
}
console.log(`\nline of sight between pairs: ${clear}/${total} clear (${Math.round((clear / total) * 100)}%) · PLAYER_R=${PLAYER_R} · map=${MAPS[g.mapId === "arena" ? 0 : 0].name}`);
console.log("mode:", g.modeId, "map:", g.mapId);
