import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const server = await createServer({ server: { host: "127.0.0.1", port: 5183, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ headless: true });
const base = "http://127.0.0.1:5183";
let passed = 0, failed = 0;
await mkdir("artifacts", { recursive: true });
const errors = [];
async function test(name, run) {
  try { await run(); passed++; console.log(`PASS ${name}`); }
  catch (error) { failed++; console.error(`FAIL ${name}\n${error.stack}`); }
}
function listen(page) { page.on("pageerror", (error) => errors.push(error.message)); }

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  listen(page);
  await page.goto(base);
  await page.evaluate(async () => {
    const { audio } = await import("/src/game/audio.ts"); audio.setMuted(true);
  });
  for (const mapId of ["arena", "sanctuary", "fracture", "orbit"]) {
    await test(`${mapId}: every visible solid matches its collision cell at two zoom levels`, async () => {
      const result = await page.evaluate(async (id) => {
        const { Game } = await import("/src/game/engine.ts");
        const { Renderer } = await import("/src/game/render.ts");
        const { WORLD, MAPS, buildWorld } = await import("/src/game/core.ts");
        const g = new Game();
        g.world = buildWorld(MAPS.find((m) => m.id === id));
        g.world.decos = []; g.world.hazards = [];
        g.phase = "setup"; g.viewPadding = { top: 0, bottom: 0, left: 0, right: 0 };
        const canvas = document.createElement("canvas");
        const renderer = new Renderer(canvas); renderer.resize(1440, 900);
        const mismatches = [];
        let checked = 0;
        for (const z of [8, 18]) {
          g.cam = { x: 0, y: 0, z, tx: 0, ty: 0, tz: z, shake: 0, roll: 0 };
          renderer.draw(g, 0);
          const data = renderer.ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          for (let y = WORLD.minY; y < WORLD.maxY; y++) for (let x = WORLD.minX; x < WORLD.maxX; x++) {
            const p = g.worldToScreen(x + 0.5, y + 0.5);
            const offset = (Math.floor(p.y * renderer.dpr) * canvas.width + Math.floor(p.x * renderer.dpr)) * 4;
            const pixel = Array.from(data.slice(offset, offset + 3));
            if (g.world.grid.at(x, y)) {
              const tint = g.world.grid.tint[g.world.grid.idx(x, y)];
              const color = g.world.palette[tint - 1];
              const expected = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
              if (expected.some((v, i) => Math.abs(v - pixel[i]) > 3)) mismatches.push({ x, y, z, pixel, expected });
            } else if (pixel.some((v) => v < 200)) mismatches.push({ x, y, z, pixel, expected: "empty paper" });
            checked++;
          }
        }
        return { checked, mismatches: mismatches.slice(0, 10) };
      }, mapId);
      assert.equal(result.checked, 5712);
      assert.deepEqual(result.mismatches, []);
    });
  }
  await test("destroyed bricks disappear immediately, including after swapping maps", async () => {
    const result = await page.evaluate(async () => {
      const { Game } = await import("/src/game/engine.ts");
      const { Renderer } = await import("/src/game/render.ts");
      const { BlockGrid, MAPS, buildWorld } = await import("/src/game/core.ts");
      const g = new Game(); g.world = { ...buildWorld(MAPS[0]), grid: new BlockGrid(), decos: [], hazards: [] };
      g.phase = "setup"; g.viewPadding = { top: 0, bottom: 0, left: 0, right: 0 };
      g.cam = { x: 0, y: 0, z: 16, tx: 0, ty: 0, tz: 16, shake: 0, roll: 0 };
      const c = document.createElement("canvas"), r = new Renderer(c); r.resize(1440, 900);
      const pixel = (x, y) => {
        const p = g.worldToScreen(x, y);
        return Array.from(r.ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data).slice(0, 3);
      };
      g.world.grid.set(6, 4, 1); r.draw(g, 0);
      const before = pixel(6.5, 4.5), mirror = pixel(6.5, -4.5);
      g.world.grid.bite(6.5, 4.5, 0.8); r.draw(g, 0);
      const after = pixel(6.5, 4.5);
      g.world.grid = new BlockGrid(); g.world.grid.set(-7, -5, 2); r.draw(g, 0);
      return { before, mirror, after, replacement: pixel(-6.5, -4.5), old: pixel(6.5, 4.5) };
    });
    assert.deepEqual(result.before, [47, 107, 255]);
    assert.deepEqual(result.replacement, [255, 122, 26]);
    for (const p of [result.mirror, result.after, result.old]) assert.ok(p.every((value) => value > 210));
  });
  await test("Hardcore draws neither an aiming path nor a pre-launch path", async () => {
    const result = await page.evaluate(async () => {
      const { Game } = await import("/src/game/engine.ts");
      const { Renderer } = await import("/src/game/render.ts");
      const { BlockGrid, MAPS, buildWorld } = await import("/src/game/core.ts");
      const { computeAttack } = await import("/src/game/trajectory.ts");
      const g = new Game(); g.startMatch("PLAYER", 94);
      g.players = g.players.slice(0, 1); Object.assign(g.players[0], { x: 0, y: 0, locked: false });
      g.world = { ...buildWorld(MAPS[0]), grid: new BlockGrid(), decos: [], hazards: [] };
      g.modeId = "hardcore"; g.phase = "setup";
      g.viewPadding = { top: 0, bottom: 0, left: 0, right: 0 };
      const c = document.createElement("canvas"), r = new Renderer(c); r.resize(900, 600);
      const attack = computeAttack("y=0.2*x^2", 1, g.players[0], g.world.grid);
      const image = () => { r.draw(g, 0); return r.ctx.getImageData(0, 0, c.width, c.height).data; };
      const changes = (a, b) => a.reduce((count, value, i) => count + (value === b[i] ? 0 : 1), 0);
      g.preview = null; const empty = image(); g.preview = attack; const withPreview = image();
      g.phase = "resolve"; g.res = { queue: [0], idx: 0, stage: "reveal", t: 0.8, beam: null, banner: { name: "PLAYER", eq: attack.effective, color: "#ff2e63", tag: "QUADRATIC" } };
      g.players[0].attack = null; const withoutReveal = image();
      g.players[0].attack = attack; const withReveal = image();
      g.modeId = "classic"; const classic = image();
      return { setup: changes(empty, withPreview), reveal: changes(withoutReveal, withReveal), classic: changes(withReveal, classic) };
    });
    assert.equal(result.setup, 0); assert.equal(result.reveal, 0); assert.ok(result.classic > 100);
  });
  await page.close();

  for (const mode of ["classic", "roulette", "knockout", "hardcore"]) {
    await test(`${mode}: real voting, input, locking, camera, and buzzer controls`, async () => {
      const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      listen(p);
      try {
        await p.clock.install();
        await p.goto(base);
        await p.evaluate(async () => {
          const { Game } = await import("/src/game/engine.ts");
          const { audio } = await import("/src/game/audio.ts"); audio.setMuted(true);
          const start = Game.prototype.startMatch;
          Game.prototype.startMatch = function (name) {
            start.call(this, name, 31415); this.botVoteAt.fill(Infinity); window.__testGame = this;
          };
        });
        await p.getByRole("button", { name: /ENTER MATCH/ }).click();
        await p.clock.runFor(100);
        await p.getByRole("button", { name: /CARTESIAN ARENA/ }).click();
        await p.evaluate(() => { window.__testGame.voteT = 0.02; });
        await p.clock.runFor(2200);
        await p.evaluate(() => { window.__testGame.botVoteAt.fill(Infinity); });
        await p.getByRole("button", { name: new RegExp(mode.toUpperCase()) }).click();
        await p.evaluate(() => { window.__testGame.voteT = 0.02; });
        await p.clock.runFor(2200);
        await p.getByRole("button", { name: /SKIP INTRO/ }).click();
        await p.clock.runFor(100);
        await p.evaluate(() => {
          window.__testGame.players.slice(1).forEach((q) => { q.planAt = Infinity; q.skipped = false; q.willLock = false; });
        });
        assert.equal(await p.evaluate(() => window.__testGame.modeId), mode);
        const input = p.getByRole("textbox", { name: "Equation" });
        await input.fill("y=x+3"); await input.press("Enter"); await p.clock.runFor(100);
        assert.ok(await input.isDisabled());
        assert.ok(await p.getByRole("button", { name: "x^2", exact: true }).isDisabled());
        await p.getByRole("button", { name: "UNLOCK", exact: true }).click(); await p.clock.runFor(100);
        assert.ok(await input.isEnabled());
        await input.fill("y=0.15x");
        await p.getByTitle(/see the entire map/).click(); await p.clock.runFor(150);
        const fit = await p.evaluate(() => {
          const g = window.__testGame;
          return { top: g.worldToScreen(-34, 21), bottom: g.worldToScreen(34, -21), view: g.view, pad: g.viewPadding, zoom: g.cam.z };
        });
        assert.ok(fit.top.y >= fit.pad.top - 1);
        assert.ok(fit.bottom.y <= fit.view.h - fit.pad.bottom + 1);
        assert.ok(fit.top.x >= 0 && fit.bottom.x <= fit.view.w);
        await p.getByTitle(/zoom in/).click(); await p.clock.runFor(100);
        assert.ok(await p.evaluate((z) => window.__testGame.cam.z > z, fit.zoom));
        const before = await p.evaluate(() => window.__testGame.players.map(({ x, y }) => [x, y]));
        await p.keyboard.down("w"); await p.clock.runFor(500); await p.keyboard.up("w");
        assert.deepEqual(await p.evaluate(() => window.__testGame.players.map(({ x, y }) => [x, y])), before);
        await p.getByTitle(/see the entire map/).click(); await p.clock.runFor(100);
        if (mode === "classic") {
          await input.fill("y=3tanh(x+10)");
          await p.clock.runFor(200);
          const corrected = await p.locator("[data-equation-console]").innerText();
          assert.match(corrected, /3\*tanh\(x\+10\)-3/, "shape preserved and origin-corrected");
          assert.match(corrected, /ORIGIN CORRECTED/);
          assert.match(corrected, /HYPERBOLIC/, "the +10 shift must not flatten the family");

          // the knee sits at x = -10, so the negative half is where the action is
          await p.getByTitle(/project the negative half/).click();
          await p.clock.runFor(300);
          await p.screenshot({ path: "artifacts/sharp-turns-verified.png" });
          const knee = await p.evaluate(() => {
            const g = window.__testGame;
            const origin = g.players[g.humanId];
            const pts = g.preview.display;
            let best = 0, bestSlope = 0;
            for (let i = 1; i < pts.length; i++) {
              const slope = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
              if (slope > bestSlope) {
                bestSlope = slope;
                best = (pts[i].x + pts[i - 1].x) / 2 - origin.x;
              }
            }
            return { x: best, points: pts.length };
          });
          assert.ok(Math.abs(knee.x + 10) < 1.2, `the sharp turn must stay at local x=-10, got ${knee.x}`);
          assert.ok(knee.points > 3, "the knee curve is actually drawn");
          await p.getByTitle(/project the positive half/).click();
          await p.clock.runFor(200);

          await input.fill("y=sin(1000x)");
          await p.clock.runFor(600);
          const dense = await p.locator("[data-equation-console]").innerText();
          assert.ok(!/UNDEFINED/i.test(dense), `sin(1000x) must be legal, got: ${dense}`);
          assert.match(dense, /REACH \d/, "the dense graph is a real, measured beam");

          await input.fill("y=0.15x");
          await p.clock.runFor(200);
          await p.screenshot({ path: "artifacts/classic-verified.png" });
          await p.setViewportSize({ width: 390, height: 844 }); await p.clock.runFor(500);
          const size = await p.evaluate(() => ({ width: document.querySelector("canvas").width, viewport: innerWidth, dpr: Math.min(2, devicePixelRatio) }));
          assert.equal(size.width, Math.floor(size.viewport * size.dpr));
          const exit = await p.getByRole("button", { name: "EXIT", exact: true }).boundingBox();
          assert.ok(exit && exit.x + exit.width <= 391, "Exit remains reachable on a phone-width viewport");
          await p.screenshot({ path: "artifacts/mobile-verified.png" });
          await p.setViewportSize({ width: 1440, height: 900 }); await p.clock.runFor(500);
        }
        await p.evaluate(() => { window.__testGame.roundTime = 0.02; window.__testGame.players.slice(1).forEach((q) => { q.skipped = true; }); });
        await p.clock.runFor(150);
        const state = await p.evaluate(() => ({ phase: window.__testGame.phase, src: window.__testGame.players[0].src, locked: window.__testGame.players[0].locked }));
        assert.equal(state.phase, "resolve"); assert.equal(state.src, "y=0.15x"); assert.ok(state.locked);
        await p.clock.runFor(3500);
        if (mode === "hardcore") {
          await p.evaluate(() => {
            const g = window.__testGame;
            g.players.forEach((q) => { q.alive = true; q.kills = 0; q.hits = 0; });
            g.round = g.maxRounds; g.endRound();
          });
          await p.clock.runFor(100);
          assert.ok(await p.getByRole("heading", { name: "MATCH DRAW", exact: true }).isVisible());
          await p.getByRole("button", { name: "MAIN MENU", exact: true }).click();
        } else await p.getByRole("button", { name: "EXIT", exact: true }).click();
        await p.clock.runFor(100);
        assert.ok(await p.getByRole("button", { name: /ENTER MATCH/ }).isVisible());
      } finally { await p.close(); }
    });
  }
  await test("all browser flows complete without JavaScript exceptions", () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
console.log(`\n${passed} browser checks passed, ${failed} failed`);
if (failed) process.exitCode = 1;