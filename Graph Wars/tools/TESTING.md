# Graph Wars Regression Checks

The engine regression suite still covers the unchanged single-player mode. A separate Worker smoke test checks the multiplayer waiting/countdown queue; it does not certify combat synchronization under real-world latency.

## Run

```sh
npx tsc --noEmit
npx esbuild tools/regression.ts --bundle --platform=node --format=esm --outfile=/tmp/graph-wars-regression.mjs
node /tmp/graph-wars-regression.mjs
npx playwright install --with-deps chromium
node tools/browser-regression.mjs
npm run worker:dev
# In another terminal, from this directory:
node tools/multiplayer-smoke.mjs
npm run build
```

The browser suite starts and closes its own Vite server on port 5183. Screenshots
are written to `artifacts/classic-verified.png` and `artifacts/mobile-verified.png`.

## Coverage

- 95 engine checks, including 32 full matches spanning all four maps and modes, plus an online roster/vote/disconnect check.
- 96 seeded spawn layouts, checking spacing, cover clearance, and hazard avoidance.
- Exact collision contact, partial travelled segments, near misses, destructible
  cover, and shots arriving after another shot has already destroyed an obstacle.
- Anchored functions, full-map range, invalid syntax, undefined origins, and
  Roulette family enforcement at both submission and launch.
- Classic lock order, relocking, dead-player turn removal, and actual shot counts.
- Simultaneous Knockout launch, one hit per opponent per beam, tangent-aligned
  knockback, and collision-safe displacement.
- All-mode timeout auto-submission, explicit skips, empty rounds, fixed players,
  real preparation timers, fair round-limit results, and clean rematches.
- 11 browser checks, including 22,848 cell/zoom pixel comparisons against the
  collision grid, immediate destruction redraws, Hardcore preview suppression,
  desktop/phone-width resizing, a draw screen, and the real input/camera controls.
- Browser JavaScript exception monitoring during every UI flow.

## Equation Semantics

Graphs are **origin-corrected**, not shift-stripped. A top-level additive
constant is folded away (`y = x + 3` -> `y = x`), but any offset inside the
function is kept because it changes the shape of the curve, and a single output
shift is applied so the graph still leaves the player's `(0,0)`:

| Typed | Fires | Why |
| --- | --- | --- |
| `y = x + 3` | `y = x` | the `+3` is a bare output offset |
| `y = sin(x) + 2` | `y = sin(x)` | bare output offset |
| `y = 3tanh(x+10)` | `y = 3*tanh(x+10)-3` | the knee at `x = -10` is the whole point |
| `y = (x-2)^2` | `y = (x-2)^2-4` | the vertex stays at `x = 2` |
| `y = sin(x+1)` | `y = sin(x+1)-0.8414709848` | phase is preserved |

Dense functions such as `sin(1000x)` are legal. The sampler traces accurately
near the player and then stops refining at the battlefield's own resolution,
so a very high frequency becomes the dense zigzag it really is instead of
returning Undefined. Extremely dense graphs are truncated by a point budget
rather than rejected. Beam travel time tracks spatial reach, so a long
oscillating graph arrives in the same time as a plain line covering that ground.
Rendering draws a thinned path while collision sweeps the full dense path.

## Bot Repertoire

Higher tiers compose **multi-term curves** — a stack such as
`3tanh(x)-5tanh(x-25)` solved so the graph crosses chosen opponents. Extra
terms beyond the number of targets act as flourishes at points the solver
picks freely.

- **Low** — single term, 2 significant digits, basic polynomials and roots.
- **Medium** — 3 significant digits, adds `sin`, `cos`, `acos`, `atan`, `tanh`,
  `sinh`, the logistic `k/(1+e^(-a(x+c)))` and the Lorentzian
  `k/(1+(a(x+c))^2)`. Occasionally stacks.
- **High** — 4 significant digits, adds `ln`, the damped sine
  `sin(kx)/(1+e^(-a(x+c)))`, and routinely stacks terms and solves for two
  opponents at once.

Coefficients below the top tier are written with few significant digits
(`0.00001`, `1000`, `3.3`), never `3.2940184`. Aiming at two opponents costs
accuracy and the cost grows with how far apart they are; those shots also
commit at the very end of the round rather than early. Functions with a
limited domain, such as `acos`, are scaled to the distance of the shot.

## Corrected Rules

Graphs pass through players and stop at solid cover or their connected domain/map
boundary. An eliminated player cannot fire a later queued turn. Destruction never
leaves a collision-only block behind. Players cannot voluntarily move; Knockout
impacts are the only displacement. No sudden-death circle erases stationary
players. At the displayed round limit, survivors are ranked by eliminations then
hits, with an exact tie recorded as a draw.

**Knockout Mode** now eliminates by ring-out: a graph shoves you 2.5x harder than
before and leaving the arena ends your match. Cover absorbs the shove. There is
no three-life stability counter. **Roulette** rolls a fresh extra family each
round and never repeats the same family twice running.

These are repeatable regression checks, not a guarantee that every possible
equation, browser, or device has been exhaustively tested.