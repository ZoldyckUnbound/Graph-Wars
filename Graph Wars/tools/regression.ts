import assert from "node:assert/strict";
import { BlockGrid, MAPS, PLAYER_R, WORLD, buildWorld, type Pt } from "../src/game/core";
import { Game, MODES, type ModeId } from "../src/game/engine";
import { firstObstacleHit, segmentCircleEntry } from "../src/game/geometry";
import { parseEquation, distToSeg, type FamilyId } from "../src/game/math";
import { computeAttack } from "../src/game/trajectory";
import { botLockTime, equationDifficulty, planBotShot, significantDigits } from "../src/game/bots";

let passed = 0, failed = 0;
function test(name: string, run: () => void) {
  try { run(); passed++; console.log(`PASS ${name}`); }
  catch (error) { failed++; console.error(`FAIL ${name}\n${(error as Error).stack}`); }
}
function close(actual: number, expected: number, tolerance = 1e-7) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}
function fixture(mode: ModeId = "classic", count = 3, seed = 1001) {
  const g = new Game();
  g.startMatch("TEST", seed);
  g.world = { ...buildWorld(MAPS[0]), grid: new BlockGrid(), decos: [], hazards: [] };
  g.modeId = mode;
  g.players = g.players.slice(0, count);
  const positions = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: -15, y: 12 }, { x: 17, y: 14 }];
  g.players.forEach((p, i) => Object.assign(p, positions[i], { vx: 0, vy: 0 }));
  g.beginRound();
  g.players.forEach((p) => { p.planAt = Infinity; p.willLock = false; });
  return g;
}
function submit(g: Game, id: number, src: string, dir: 1 | -1 = 1) {
  g["applyLock"](g.players[id], src, dir);
}
function beam(g: Game, src = "y=0", id = 0, dir: 1 | -1 = 1) {
  const atk = computeAttack(src, dir, g.players[id], g.world!.grid);
  assert.ok(atk.valid, `${src} should be valid: ${atk.reason}`);
  return g["createBeam"](g.players[id], atk);
}
function travel(g: Game, b: ReturnType<typeof beam>, distance: number) {
  b.dist = Math.min(distance, b.atk.total);
  g["scanBeam"](b);
  if (b.dist >= b.atk.total) g["finishBeam"](b);
}
function until(g: Game, predicate: () => boolean, max = 6000) {
  for (let i = 0; i < max && !predicate(); i++) g.update(0.025);
  assert.ok(predicate(), `State stalled in ${g.phase}/${g.res.stage}`);
}

test("online match seeds create the same eight-player roster, votes relay per player, and disconnects kill", () => {
  const roster = [{ name: "ALPHA" }, { name: "BETA" }, { name: "GAMMA" }];
  const a = new Game(), b = new Game();
  a.startOnlineMatch(roster, 0, 77123);
  b.startOnlineMatch(roster, 2, 77123);
  assert.equal(a.players.length, 8);
  assert.deepEqual(a.players.map((p) => [p.name, p.color, p.tier]), b.players.map((p) => [p.name, p.color, p.tier]));
  assert.deepEqual(a.snapshot().players.filter((p) => p.isLocal).map((p) => p.id), [0]);
  assert.deepEqual(b.snapshot().players.filter((p) => p.isLocal).map((p) => p.id), [2]);
  a.applyOnlineAction(1, { type: "vote", value: 1 });
  b.applyOnlineAction(1, { type: "vote", value: 1 });
  a.applyOnlineAction(1, { type: "vote", value: 2 });
  b.applyOnlineAction(1, { type: "vote", value: 2 });
  assert.deepEqual(a.votes, b.votes);
  a.phase = "setup"; b.phase = "setup";
  a.applyOnlineAction(1, { type: "draft", value: "y=x^2" });
  b.applyOnlineAction(1, { type: "draft", value: "y=x^2" });
  a.applyOnlineAction(1, { type: "direction", dir: -1 });
  b.applyOnlineAction(1, { type: "direction", dir: -1 });
  assert.equal(a.players[1].src, "y=x^2"); assert.equal(a.players[1].dir, -1);
  a.applyOnlineAction(1, { type: "disconnect" });
  assert.equal(a.players[1].alive, false);
  assert.equal(a.players[1].disconnected, true);
});

test("obstacles are hit at their actual coordinates, not their mirrored coordinates", () => {
  const grid = new BlockGrid(); grid.set(6, 4, 1);
  const a = computeAttack("y=0", 1, { x: 0, y: 4.5 }, grid);
  close(a.impact!.x, 6); close(a.impact!.y, 4.5);
  assert.equal(computeAttack("y=0", 1, { x: 0, y: -4.5 }, grid).impact, null);
});
test("steep segments cannot tunnel through a one-cell wall", () => {
  const grid = new BlockGrid(); grid.set(0, 2, 1);
  const hit = firstObstacleHit(grid, { x: 0.01, y: 0 }, { x: 0.1, y: 8 });
  close(hit!.point.y, 2);
  const a = computeAttack("y=25x", 1, { x: 0, y: 0 }, grid);
  close(a.impact!.x, 0.08); close(a.impact!.y, 2);
});
test("negative-direction and point-blank impacts end exactly on cover", () => {
  const grid = new BlockGrid(); grid.set(-3, 0, 1);
  const a = computeAttack("y=0", -1, { x: -1.99, y: 0.5 }, grid);
  assert.ok(a.valid); close(a.total, 0.01); close(a.world.at(-1)!.x, -2);
});
test("every grid mutation invalidates its visual and preview caches", () => {
  const g = fixture(); const grid = g.world!.grid;
  const original = grid.revision;
  grid.set(6, 0, 1); assert.ok(grid.revision > original);
  g.players[0].y = 0.5; g.setSrc("y=0"); close(g.preview!.total, 6);
  grid.clear(6.5, 0.5, 1); g.refreshPreview();
  assert.equal(g.preview!.impact, null); close(g.preview!.total, 34);
});
test("graphs span the entire battlefield in either direction", () => {
  const grid = new BlockGrid();
  close(computeAttack("y=0", 1, { x: -30, y: 0 }, grid).total, 64);
  close(computeAttack("y=0", -1, { x: 30, y: 0 }, grid).total, 64);
  close(computeAttack("x=0", 1, { x: 0, y: -19 }, grid).total, 40);
  close(computeAttack("x=0", -1, { x: 0, y: 19 }, grid).total, 40);
});
test("all finite functions start at the actual local origin without connector lines", () => {
  const grid = new BlockGrid(); const owner = { x: -10.5, y: -6.5 };
  for (const src of ["x", "x+3", "(x-2)^2", "cos(x)", "e^(0.1x)", "ln(1+x)", "abs(x)", "x/(1+x^2)", "y=3", "x=5"]) {
    const a = computeAttack(src, 1, owner, grid);
    assert.ok(a.valid, src); assert.deepEqual(a.world[0], owner, src);
    assert.ok(Math.hypot(a.world[1].x - owner.x, a.world[1].y - owner.y) <= 0.351, src);
  }
});
test("undefined functions never generate fabricated origin-to-asymptote attacks", () => {
  for (const src of ["1/x", "ln(x)", "x/0", "sqrt(-x)", "sin(", "0/0", "asin(3x)/0"]) {
    const a = computeAttack(src, 1, { x: 0, y: 0 }, new BlockGrid());
    assert.equal(a.valid, false, src); assert.equal(a.world.length, 0, src);
  }
});
test("a bare output offset is folded away, leaving the graph on (0,0)", () => {
  const linear = parseEquation("y=x+3");
  close(linear.fn!(2), 2);
  assert.equal(linear.effective, "y = x");
  assert.ok(linear.corrected);
  const sine = parseEquation("y=sin(x)+2");
  close(sine.fn!(1), Math.sin(1));
  assert.equal(sine.effective, "y = sin(x)");
  assert.ok(sine.corrected);
});

test("input offsets keep their shape and are corrected with an output shift", () => {
  const parabola = parseEquation("y=(x-2)^2");
  close(parabola.fn!(0), 0);
  close(parabola.fn!(2), -4);
  close(parabola.fn!(3), -3);
  assert.equal(parabola.effective, "y = (x-2)^2-4");

  const knee = parseEquation("y=3tanh(x+10)");
  assert.ok(knee.ok, knee.error);
  assert.equal(knee.family, "hyperbolic");
  assert.ok(knee.families!.includes("hyperbolic"), "the shift must not flatten the curve to linear");
  close(knee.fn!(0), 0);
  assert.equal(knee.effective, "y = 3*tanh(x+10)-3");
  const slope = (x: number) => Math.abs(knee.fn!(x + 0.25) - knee.fn!(x - 0.25));
  assert.ok(slope(-10) > 1, `expected a steep knee at x=-10, got ${slope(-10)}`);
  assert.ok(slope(-10) > 500 * slope(0), "the knee must stay at x=-10, not slide to the origin");
  assert.ok(knee.fn!(-20) < -5, "the left tail must survive the correction");

  // `sin(x+1)` keeps its phase: the crest stays at pi/2 - 1, not at pi/2.
  const phase = parseEquation("y=sin(x+1)");
  close(phase.fn!(0), 0);
  let bestX = 0, bestY = -Infinity;
  for (let x = -1; x <= 3; x += 0.01) {
    const y = phase.fn!(x);
    if (y > bestY) { bestY = y; bestX = x; }
  }
  assert.ok(Math.abs(bestX - (Math.PI / 2 - 1)) < 0.02, `crest slid to x=${bestX}`);
});

test("constants keep their meaning in denominators and as scalars", () => {
  close(parseEquation("y=x/(1+x^2)").fn!(2), 0.4);
  close(parseEquation("y=ln(1+x)").fn!(2), Math.log(3));
  close(parseEquation("y=x/(2+3)").fn!(10), 2);
  close(parseEquation("y=2*(x^2+x)").fn!(2), 12);
  close(parseEquation("y=3").fn!(7), 0);
  close(parseEquation("x=5").fn!(7), 0);
});

test("sin(1000x) is a legal dense zigzag, not an undefined graph", () => {
  const grid = new BlockGrid();
  const parsed = parseEquation("y=sin(1000x)");
  assert.ok(parsed.ok, parsed.error);
  assert.equal(parsed.family, "trig");
  assert.equal(parsed.effective, "y = sin(1000x)");
  close(parsed.fn!(0), 0);

  const attack = computeAttack("y=sin(1000x)", 1, { x: 0, y: 0 }, grid);
  assert.ok(attack.valid, `sin(1000x) came back ${attack.reason}`);
  assert.deepEqual(attack.world[0], { x: 0, y: 0 });
  assert.ok(attack.world.length >= 8000, `expected a dense trace, got ${attack.world.length}`);
  assert.ok(attack.display.length < 3000, `drawing path must stay thin, got ${attack.display.length}`);
  assert.ok(attack.display.length < attack.world.length, "rendering uses the thinned path");
  assert.ok(attack.world[attack.world.length - 1].x > 30, "the beam reaches across the map");

  let crossings = 0;
  for (let i = 1; i < attack.world.length; i++) {
    if (Math.sign(attack.world[i - 1].y) !== Math.sign(attack.world[i].y)) crossings++;
  }
  assert.ok(crossings > 2000, `expected many sharp turns, got ${crossings}`);
  assert.ok(crossings > attack.world.length * 0.3, "the zigzag is dense, not a straight line");

  const negative = computeAttack("y=sin(1000x)", -1, { x: 0, y: 0 }, grid);
  assert.ok(negative.valid && negative.world[negative.world.length - 1].x < -30, "both graph sides work");
});

test("other sharp-turn functions stay usable and anchored", () => {
  const grid = new BlockGrid();
  for (const [src, turns] of [
    ["y=sin(50x)", 20], ["y=3tanh(x+10)", 0], ["y=0.2x^3", 0],
    ["y=cos(80x)-1", 30], ["y=abs(40x)", 0], ["y=2sin(40x)+3cos(20x)", 20],
  ] as Array<[string, number]>) {
    const attack = computeAttack(src, 1, { x: -12, y: -4 }, grid);
    assert.ok(attack.valid, `${src} -> ${attack.reason}`);
    assert.deepEqual(attack.world[0], { x: -12, y: -4 }, src);
    let extrema = 0;
    for (let i = 1; i < attack.world.length - 1; i++) {
      const a = attack.world[i].y - attack.world[i - 1].y;
      const b = attack.world[i + 1].y - attack.world[i].y;
      if (a * b < 0) extrema++;
    }
    if (turns) assert.ok(extrema > turns, `${src} expected ${turns} turns, got ${extrema}`);
    assert.ok(attack.total > 4, `${src} is too short to be a weapon`);
  }
});
test("malformed numbers, incorrect arguments, and oversized equations are rejected", () => {
  for (const src of ["1.2.3x", "sin(x,x)", "pow(x)", "y=x+y", "x".repeat(2000), "constructor(x)"]) {
    assert.equal(parseEquation(src).ok, false, src.slice(0, 50));
  }
  close(parseEquation("1e-4*x").fn!(10), 0.001);
});
test("the effective equation preserves parentheses and can be parsed back", () => {
  for (const src of ["2*(x^2+x)", "x/(1+x^2)", "(2*x)^2", "x-(x+x^3)", "x=0.5*y^2"]) {
    const p = parseEquation(src), q = parseEquation(p.effective!);
    assert.ok(q.ok, p.effective);
    for (const x of [0, 0.2, 0.8, 2]) close(p.fn!(x), q.fn!(x), 1e-8);
  }
});
test("curve sampling follows trigonometric bends rather than jumping between them", () => {
  const a = computeAttack("y=5*sin(4*x)", 1, { x: 0, y: 0 }, new BlockGrid());
  assert.ok(a.valid);
  for (let i = 1; i < a.world.length; i++) {
    const left = a.world[i - 1], right = a.world[i];
    const x = (left.x + right.x) / 2;
    assert.ok(distToSeg({ x, y: 5 * Math.sin(4 * x) }, left, right) < 0.03, "chord tracks the bend");
  }
});
test("the beam cannot hit a player before its visible head reaches the body", () => {
  const g = fixture(); g.players[1].x = 2;
  const b = beam(g);
  b.atk.world = [{ x: 0, y: 0 }, { x: 20, y: 0 }];
  b.atk.cum = [0, 20]; b.atk.total = 20;
  travel(g, b, 0.01); assert.ok(g.players[1].alive);
  travel(g, b, 1.16); assert.ok(g.players[1].alive);
  travel(g, b, 1.18); assert.equal(g.players[1].alive, false);
});
test("a near miss outside the visible body does not count", () => {
  const g = fixture(); g.players[1].y = PLAYER_R + 0.051;
  const b = beam(g); travel(g, b, 20);
  assert.ok(g.players[1].alive); assert.equal(g.players[0].hits, 0);
  assert.equal(segmentCircleEntry({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 1 }, 0.99), null);
});
test("graphs pass through players, stop at real cover, and remove a small chunk", () => {
  const g = fixture(); g.players[1].x = 3; Object.assign(g.players[2], { x: 6, y: 0 });
  g.world!.grid.set(9, 0, 1); g.world!.grid.set(15, 0, 1);
  const b = beam(g); travel(g, b, 20);
  assert.equal(g.players[1].alive, false); assert.equal(g.players[2].alive, false);
  assert.equal(g.players[0].kills, 2); close(b.dist, 9);
  assert.equal(g.world!.grid.at(9, 0), 0); assert.equal(g.world!.grid.at(15, 0), 1);
});
test("a launched shot never stops at cover destroyed before it arrives", () => {
  const g = fixture(); g.players[1].y = 10;
  g.world!.grid.set(6, 0, 1); g.world!.grid.set(12, 0, 1);
  const first = beam(g), second = beam(g);
  travel(g, first, 10); close(first.dist, 6);
  travel(g, second, 8); close(second.dist, 8); assert.equal(second.done, false);
  travel(g, second, 20); close(second.dist, 12);
});
test("eliminated players lose their queued shots", () => {
  const g = fixture();
  submit(g, 0, "y=0"); submit(g, 1, "y=0", -1); g.players[2].skipped = true;
  until(g, () => g.round === 2 || g.phase === "gameover");
  assert.equal(g.players[1].alive, false); assert.equal(g.players[1].shots, 0);
  assert.ok(g.players[0].alive); assert.equal(g.players[0].shots, 1);
});
test("unlock/relock moves to the back and locked functions cannot be changed", () => {
  const g = fixture(); g.setSrc("y=x"); g.humanLock(); submit(g, 1, "y=x");
  assert.equal(g.players[0].shots, 0);
  g.setSrc("y=-x"); g.setDir(-1);
  assert.equal(g.humanSrc, "y=x"); assert.equal(g.humanDir, 1);
  g.humanUnlock(); g.setSrc("y=0.2x"); g.humanLock();
  assert.ok(g.players[0].lockOrder > g.players[1].lockOrder);
  assert.equal(g.players[0].shots, 0);
});

for (const mode of MODES) {
  test(`${mode.name}: timer expiry submits the current function after locked shots`, () => {
    const g = fixture(mode.id); g.rouletteFamily = "quadratic";
    submit(g, 1, "y=x"); g.players[2].skipped = true;
    g.setSrc("y=0.1x"); g.roundTime = 0.01; g.update(0.025);
    assert.equal(g.phase, "resolve"); assert.ok(g.players[0].locked);
    assert.equal(g.players[0].src, "y=0.1x");
    assert.ok(g.players[0].lockOrder > g.players[1].lockOrder);
  });
  test(`${mode.name}: undefined auto-submissions skip without leaking the equation`, () => {
    const g = fixture(mode.id);
    g.players.slice(1).forEach((p) => { p.skipped = true; });
    const secret = "x/(0*987654321)";
    g.setSrc(secret); g.roundTime = 0.01; g.update(0.025);
    until(g, () => g.round === 2);
    assert.equal(g.players[0].shots, 0);
    assert.ok(g.notifs.some((n) => n.text === "Undefined"));
    assert.ok(!JSON.stringify(g.snapshot()).includes(secret));
    assert.equal(g.beams.length, 0);
  });
  test(`${mode.name}: blank and explicitly skipped rounds cannot stall`, () => {
    const g = fixture(mode.id);
    g.players.slice(1).forEach((p) => { p.skipped = true; });
    g.roundTime = 0.01; until(g, () => g.round === 2);
    assert.equal(g.players[0].shots, 0);
    g.players.slice(1).forEach((p) => { p.skipped = true; });
    g.setSrc("y=x"); g.humanSkip(); until(g, () => g.round === 3);
    assert.equal(g.players[0].shots, 0);
  });
  test(`${mode.name}: players cannot walk, and preparation is 60 real seconds`, () => {
    const g = fixture(mode.id); const positions = g.players.map(({ x, y }) => ({ x, y }));
    g.keys = { w: true, a: true, d: true, arrowup: true };
    g.timeScale = 0.1; g.update(1);
    close(g.roundTime, 59); assert.deepEqual(g.players.map(({ x, y }) => ({ x, y })), positions);
  });
}

test("Roulette detects alternate syntax and rejects mixed or forbidden families at launch", () => {
  for (const [src, family] of [["x*x", "quadratic"], ["x*x*x", "cubic"], ["x^0.5", "root"], ["pow(x,4)", "polynomial"], ["1/(1+x)", "rational"]]) {
    assert.equal(parseEquation(src).family, family, src);
  }
  for (const src of ["sin(x)", "x*x*x", "x^0.5", "sin(x)+x*x"]) {
    const g = fixture("roulette"); g.rouletteFamily = "quadratic";
    submit(g, 0, src); g.players.slice(1).forEach((p) => { p.skipped = true; });
    until(g, () => g.round === 2);
    assert.equal(g.players[0].shots, 0, src); assert.ok(g.players.every((p) => p.alive));
  }
  const g = fixture("roulette"); g.rouletteFamily = "rational";
  g.setSrc("y=x/(1+x^2)"); g.humanLock(); assert.ok(g.players[0].attack!.valid);
});
test("Hardcore exposes no preview reach", () => {
  const g = fixture("hardcore"); g.setSrc("y=0.2x^2");
  assert.equal(g.snapshot().previewReach, 0);
});
test("Knockout launches all valid shots simultaneously and counts them once", () => {
  const g = fixture("knockout");
  submit(g, 0, "y=0"); submit(g, 1, "y=0", -1); g.players[2].skipped = true;
  g.update(0.01);
  assert.equal(g.beams.length, 2);
  close(g.beams[0].born, g.beams[1].born);
  assert.ok(g.beams.every((b) => b.dist === 0));
  assert.deepEqual(g.players.map((p) => p.shots), [1, 1, 0]);
});
test("Knockout hits once per beam and knocks along the curve's local tangent", () => {
  const g = fixture("knockout"); Object.assign(g.players[1], { x: 2, y: 4 });
  const b = beam(g, "y=x^2"); travel(g, b, 10);
  const p = g.players[1];
  assert.ok(p.alive, "a single hit never kills in Knockout");
  assert.ok(p.vx > 0 && p.vy > 0, "pushed along the tangent");
  assert.ok(p.vy / p.vx > 3 && p.vy / p.vx < 4.5, `knockback slope: ${p.vy / p.vx}`);
  const impulse = Math.hypot(p.vx, p.vy);
  assert.ok(impulse > 55 && impulse < 75, `knockback impulse out of range: ${impulse}`);
  travel(g, b, 20); assert.ok(p.alive, "the same beam cannot hit twice");
});
test("Knockout displacement is bounded and never tunnels into cover", () => {
  const g = fixture("knockout"); Object.assign(g.players[1], { x: 4, y: 0.5, vx: 38, vy: 0 });
  for (let y = -3; y <= 3; y++) g.world!.grid.set(6, y, 1);
  g.phase = "resolve"; g.res.stage = "settle";
  for (let i = 0; i < 30; i++) {
    g.update(0.025);
    assert.ok(g.world!.grid.discFree(g.players[1].x, g.players[1].y, PLAYER_R));
  }
  assert.ok(Math.abs(g.players[1].x - 4) < 6);
});
test("Knockback travel is strong but bounded, and cover stops it", () => {
  const g = fixture("knockout");
  const p = g.players[1];
  Object.assign(p, { x: 0, y: 0.5, vx: 0, vy: 0 });
  g.phase = "resolve";
  g.res = { queue: [], idx: 0, stage: "settle", t: 0, beam: null, banner: null };
  p.vx = 67.5;
  let travelled = 0;
  for (let i = 0; i < 220; i++) {
    const before = p.x;
    g["stepPlayers"](0.025);
    travelled += p.x - before;
  }
  assert.ok(travelled > 8 && travelled < 16, `a shove moves you ${travelled.toFixed(1)} units`);

  const walled = fixture("knockout");
  const q = walled.players[1];
  Object.assign(q, { x: 0, y: 0.5, vx: 0, vy: 0 });
  for (let y = -3; y <= 3; y++) walled.world!.grid.set(4, y, 1);
  walled.phase = "resolve";
  walled.res = { queue: [], idx: 0, stage: "settle", t: 0, beam: null, banner: null };
  q.vx = 67.5;
  for (let i = 0; i < 60; i++) walled["stepPlayers"](0.025);
  assert.ok(q.x < 4, "cover absorbs the shove");
  assert.ok(walled.world!.grid.discFree(q.x, q.y, PLAYER_R), "never tunnelled into the wall");
});

test("Knockout eliminates by knocking a player past the arena edge", () => {
  const g = fixture("knockout");
  const victim = g.players[1];
  Object.assign(victim, { x: WORLD.maxX - 3, y: 0.5, vx: 0, vy: 0 });
  g.phase = "resolve";
  g.res = { queue: [], idx: 0, stage: "settle", t: 0, beam: null, banner: null };
  victim.vx = 67.5;
  for (let i = 0; i < 60 && victim.alive; i++) g["stepPlayers"](0.025);
  assert.equal(victim.alive, false, "the edge is the weapon");
  const kill = g.kills[0];
  assert.equal(kill.kind, "ringout");
  assert.match(kill.eq, /KNOCKED OUT OF BOUNDS/);
  assert.equal(g.kills.length, 1);
});

test("Knockout no longer uses three-life stability", () => {
  const g = fixture("knockout");
  const p = g.players[1];
  Object.assign(p, { x: 0, y: 0.5 });
  for (let i = 0; i < 3; i++) {
    const b = beam(g, "y=0");
    travel(g, b, 20);
    b.done = false; b.checked = 0; b.hitPlayers.clear();
    Object.assign(p, { x: 0, y: 0.5, vx: 0, vy: 0, alive: true });
  }
  assert.ok(p.alive, "three hits in the open must not be a death sentence");
});

test("Bots stack several functions and reach for two opponents at once", () => {
  const grid = new BlockGrid();
  const g = fixture();
  const self = { id: 0, x: -18, y: -6 };
  const foes = [
    { id: 1, x: 12, y: 4, alive: true, kills: 2, threat: 6 },
    { id: 2, x: 6, y: -12, alive: true, kills: 1, threat: 3 },
  ];
  let stacked = 0, twoUp = 0, bothHit = 0, total = 0;
  for (let i = 0; i < 24; i++) {
    const shot = planBotShot(self, foes, grid, 10, null, g.rnd);
    if (!shot) continue;
    total++;
    const atk = computeAttack(shot.src, shot.dir, self, grid);
    assert.ok(atk.valid, `${shot.src} -> ${atk.reason}`);
    if (shot.terms > 1) stacked++;
    if (shot.targets > 1) {
      twoUp++;
      assert.ok(shot.lockDelay >= 34, "two-target curves commit at the end of the round");
      assert.ok(shot.lockDelay > 0 && shot.terms >= 2);
      let hitCount = 0;
      for (const foe of foes) {
        for (let k = 1; k < atk.world.length; k++) {
          if (distToSeg(foe, atk.world[k - 1], atk.world[k]) < PLAYER_R * 1.35) { hitCount++; break; }
        }
      }
      if (hitCount === 2) bothHit++;
    }
  }
  assert.ok(total >= 20, `bots stayed active: ${total}`);
  assert.ok(stacked >= 4, `expected stacked curves, got ${stacked}`);
  assert.ok(twoUp >= 4, `expected two-target solutions, got ${twoUp}`);
  assert.ok(bothHit / Math.max(1, twoUp) > 0.55, `two-target accuracy too low: ${bothHit}/${twoUp}`);
});

test("Bots use the advanced function families asked for", () => {
  const grid = new BlockGrid();
  const g = fixture();
  const self = { id: 0, x: -10, y: 0 };
  const foes = [{ id: 1, x: 18, y: 6, alive: true, kills: 0, threat: 0 }];
  const collect = (tier: number) => {
    const seen = new Set<string>();
    for (let i = 0; i < 110; i++) {
      const shot = planBotShot(self, foes, grid, tier, null, g.rnd);
      if (!shot) continue;
      const src = shot.src;
      if (/e\^\(/.test(src) && /\//.test(src)) seen.add("logistic");
      if (/\/\(1\+\(/.test(src)) seen.add("lorentzian");
      if (/ln\(/.test(src)) seen.add("logarithm");
      if (/sin\(/.test(src)) seen.add("sine");
      if (/cos\(/.test(src)) seen.add("cosine");
      if (/acos\(/.test(src)) seen.add("arccos");
      if (/tanh\(/.test(src)) seen.add("tanh");
    }
    return seen;
  };
  const medium = collect(7);
  for (const name of ["sine", "cosine", "arccos", "tanh"]) {
    assert.ok(medium.has(name), `medium tier never used ${name}`);
  }
  assert.ok(!medium.has("logarithm"), "ln is reserved for the top tier");
  const high = collect(10);
  for (const name of ["logistic", "lorentzian", "logarithm", "sine", "cosine", "arccos", "tanh"]) {
    assert.ok(high.has(name), `top tier never used ${name}`);
  }
});

test("Low and mid bots write tidy coefficients, not noise digits", () => {
  const grid = new BlockGrid();
  const g = fixture();
  const self = { id: 0, x: -12, y: -4 };
  const foes = [{ id: 1, x: 16, y: 7, alive: true, kills: 0, threat: 0 }];
  for (const [tier, cap] of [[1, 2], [3, 2], [6, 3], [8, 3]] as Array<[number, number]>) {
    let worst = 0, sample = "";
    for (let i = 0; i < 32; i++) {
      const shot = planBotShot(self, foes, grid, tier, null, g.rnd);
      if (!shot) continue;
      for (const token of shot.src.match(/-?\d+(?:\.\d+)?/g) ?? []) {
        const digits = significantDigits(token);
        if (digits > worst) { worst = digits; sample = shot.src; }
      }
    }
    assert.ok(worst <= cap, `tier ${tier} used ${worst} significant digits in ${sample}`);
  }
});

test("Roulette never rolls the same extra family twice running", () => {
  const g = new Game();
  g.startMatch("ROULETTE", 4242);
  g.botVoteAt.fill(Infinity);
  g.castVote(0);
  let voted = false, lastRound = -1;
  const seen: string[] = [];
  for (let i = 0; i < 2500 && g.phase !== "gameover"; i++) {
    if (g.phase === "votemode" && !voted) {
      g.botVoteAt.fill(Infinity);
      g.castVote(MODES.findIndex((m) => m.id === "roulette"));
      voted = true;
    }
    if (g.phase === "intro") g.skipIntro();
    if (g.phase === "setup") {
      if (g.round !== lastRound) {
        lastRound = g.round;
        if (g.rouletteFamily) seen.push(g.rouletteFamily);
      }
      g.roundTime = 0.01;
      g.players.forEach((pl) => { if (!pl.isHuman) pl.skipped = true; });
    }
    g.update(0.1);
  }
  assert.ok(seen.length >= 3, `expected several rounds, got ${seen.length}`);
  for (const fam of seen) assert.notEqual(fam, "linear", "the extra family is never linear");
  for (let i = 1; i < seen.length; i++) {
    assert.notEqual(seen[i], seen[i - 1], "the extra family must not repeat back to back");
  }
});

test("the advanced functions the brief asked for all classify and fire", () => {
  const grid = new BlockGrid();
  const cases: Array<[string, FamilyId]> = [
    ["y = 3/(1+e^(-0.2*(x+4)))", "exponential"],
    ["y = 5/(1+(0.3*(x-7))^2)", "rational"],
    ["y = 2*sin(1.2*x)/(1+e^(-0.18*(x+5)))", "trig"],
    ["y = ln(1+(0.25*(x+3))^2)", "logarithmic"],
    ["y = acos(0.05*x)", "invtrig"],
    ["y = 3tanh(x)-5tanh(x-25)", "hyperbolic"],
  ];
  for (const [src, fam] of cases) {
    const parsed = parseEquation(src);
    assert.ok(parsed.ok, `${src} -> ${parsed.error}`);
    assert.equal(parsed.family, fam, src);
    close(parsed.fn!(0), 0);
    const attack = computeAttack(src, 1, { x: -12, y: -4 }, grid);
    assert.ok(attack.valid, `${src} -> ${attack.reason}`);
    assert.deepEqual(attack.world[0], { x: -12, y: -4 }, src);
    assert.ok(attack.total > 3, `${src} is too short to be a weapon`);
  }
});

test("match resets clear killfeeds, effects, camera state, and pending transitions", () => {
  const g = fixture(); const b = beam(g); travel(g, b, 12);
  assert.ok(g.kills.length);
  g.startMatch("REMATCH", 99);
  assert.equal(g.kills.length, 0); assert.equal(g.killCard, null); assert.equal(g.ghost, null);
  assert.equal(g.shockwaves.length, 0); assert.equal(g.preview, null); assert.equal(g.timeScale, 1);
  g.quitToMenu(); g.update(2); assert.equal(g.phase, "menu"); assert.equal(g.players.length, 0);
});
test("spectating automatically follows a living player", () => {
  const g = fixture(); g.players[0].alive = false; g.spectateId = 1; g.players[1].alive = false;
  assert.equal(g.viewer.id, 2);
});
test("stationary players are not arbitrarily killed at the end of a round", () => {
  const g = fixture("classic", 2); g.players.forEach((p) => { p.skipped = true; });
  until(g, () => g.round === 2);
  assert.ok(g.players.every((p) => p.alive));
  g.round = g.maxRounds; g.players.forEach((p) => { p.skipped = true; });
  until(g, () => g.phase === "gameover");
  assert.equal(g.winner, null); assert.match(g.resultReason, /DRAW/);
  assert.ok(g.players.every((p) => p.alive));
});
test("round-limit winners follow the stated scoring, not array order", () => {
  const g = fixture(); g.round = g.maxRounds; g.players[2].kills = 2;
  g.players.forEach((p) => { p.skipped = true; });
  until(g, () => g.phase === "gameover"); assert.equal(g.winner, 2);
});
test("camera zoom/pan keep cursor coordinates correct and fit the full map above the console", () => {
  const g = fixture(); g.view = { w: 1200, h: 800 };
  g.setMouse(600, 180, true); g.zoomBy(1.3, 600, 180);
  const first = g.screenToWorld(600, 180); close(g.mouse.wx, first.x); close(g.mouse.wy, first.y);
  g.panBy(120, 80); const second = g.screenToWorld(600, 180);
  close(g.mouse.wx, second.x); close(g.mouse.wy, second.y);
  g.fitMap();
  const top = g.worldToScreen(WORLD.minX, WORLD.maxY), bottom = g.worldToScreen(WORLD.maxX, WORLD.minY);
  assert.ok(top.x >= 0 && top.y >= g.viewPadding.top);
  assert.ok(bottom.x <= g.view.w && bottom.y <= g.view.h - g.viewPadding.bottom);
});
test("bot commitment times vary, increase with equation complexity, and respect skill", () => {
  const simple = equationDifficulty("y=x"), complex = equationDifficulty("y=2*sin(3*x)+0.05*x^3");
  for (const tier of [1, 6, 10]) {
    assert.ok(botLockTime(tier, complex, () => 0.5) > botLockTime(tier, simple, () => 0.5));
    assert.notEqual(botLockTime(tier, simple, () => 0.1), botLockTime(tier, simple, () => 0.9));
    assert.ok(botLockTime(tier, complex, () => 0.99) < 60);
  }
  assert.ok(botLockTime(10, complex, () => 0.5) < botLockTime(1, complex, () => 0.5));
});
test("left-facing bots solve the actual negative branch rather than flipping it twice", () => {
  const grid = new BlockGrid();
  const source = { id: 0, x: 20, y: 0 };
  const foe = { id: 1, x: -15, y: -7, alive: true, kills: 0, threat: 0 };
  const g = fixture();
  let hitCount = 0;
  for (let i = 0; i < 30; i++) {
    const shot = planBotShot(source, [foe], grid, 10, null, g.rnd);
    if (!shot) continue;
    const a = computeAttack(shot.src, shot.dir, source, grid);
    if (a.world.some((p, j) => j > 0 && distToSeg(foe, a.world[j - 1], p) <= PLAYER_R)) hitCount++;
  }
  assert.ok(hitCount >= 20, `${hitCount}/30 clear left-facing opportunities hit`);
});
test("map and mode votes last 15 seconds, reject invalid ballots, and resolve ties legally", () => {
  const g = new Game(); g.startMatch("VOTER", 75); g.botVoteAt.fill(Infinity);
  g.castVote(1); g.castVote(-1); g.castVote(100); g.update(14.9);
  assert.equal(g.phase, "votemap"); close(g.voteT, 0.1, 1e-6);
  g.update(0.1); until(g, () => g.phase === "votemode"); assert.equal(g.mapId, MAPS[1].id);
  g.botVoteAt.fill(Infinity); g.votes = [3, 0, 3, 1]; g.voteT = 0.01; g.update(0.025);
  assert.ok(g.voteResult!.tie); assert.ok([0, 2].includes(g.voteResult!.idx));
});

for (const map of MAPS) {
  test(`${map.name}: 24 seeded spawn rolls are separated and outside obstacles/hazards`, () => {
    const layouts = new Set<string>();
    for (let seed = 1; seed <= 24; seed++) {
      const g = new Game(); g.startMatch("SPAWN", seed); g.mapId = map.id; g.world = buildWorld(map);
      g["placePlayers"](); layouts.add(JSON.stringify(g.players.map(({ x, y }) => [x, y])));
      assert.ok(g.players.length >= 6 && g.players.length <= 9);
      for (const p of g.players) {
        assert.ok(g.world.grid.discFree(p.x, p.y, PLAYER_R + 0.1));
        assert.ok(g.world.hazards.every((h) => Math.hypot(p.x - h.x, p.y - h.y) >= h.r + 2));
        for (const q of g.players) if (q.id !== p.id) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= 4);
      }
    }
    assert.equal(layouts.size, 24);
  });
}

for (const seed of [107, 821]) for (const map of MAPS) for (const mode of MODES) {
  test(`full match: ${map.id}/${mode.id}, seed ${seed}`, () => {
    const g = new Game(); g.startMatch("PLAYER", seed);
    g.botVoteAt.fill(Infinity); g.castVote(MAPS.indexOf(map));
    let votedMode = false;
    for (let frame = 0; frame < 15000 && g.phase !== "gameover"; frame++) {
      if (g.phase === "votemode" && !votedMode) {
        g.botVoteAt.fill(Infinity); g.castVote(MODES.indexOf(mode)); votedMode = true;
      }
      if (g.phase === "intro") g.skipIntro();
      if (g.phase === "setup" && g.roundTime <= 55) {
        const h = g.players[0];
        if (h.alive && !h.locked && !h.skipped && !g.humanSrc) {
          const foes = g.players.filter((p) => p.id !== h.id).map((p) => ({ ...p, threat: p.damage }));
          const shot = planBotShot(h, foes, g.world!.grid, 10, g.modeId === "roulette" ? g.rouletteFamily : null, g.rnd);
          if (shot) { g.setSrc(shot.src); g.setDir(shot.dir); if (seed === 107) g.humanLock(); }
          else g.humanSkip();
        }
      }
      g.update(0.1);
      for (const p of g.players) {
        assert.ok([p.x, p.y, p.vx, p.vy].every(Number.isFinite));
        if (p.alive && g.world) assert.ok(g.world.grid.discFree(p.x, p.y, PLAYER_R - 1e-7));
      }
      assert.ok(Number.isFinite(g.cam.x) && Number.isFinite(g.cam.y) && Number.isFinite(g.cam.z));
    }
    assert.equal(g.mapId, map.id); assert.equal(g.modeId, mode.id); assert.equal(g.phase, "gameover");
    if (g.winner !== null) assert.ok(g.players[g.winner].alive, "winner must actually be alive");
    else assert.match(g.resultReason, /DRAW/);
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;