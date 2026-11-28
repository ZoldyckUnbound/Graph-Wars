# Graph Wars multiplayer setup

Single-player remains available and does not need Cloudflare. Online matchmaking uses a Cloudflare Worker and one Durable Object room; no Cloudflare API token is needed in the app or source code.

## Publish a public link on Cloudflare

The Worker serves both the built game and the matchmaking WebSocket, so the easiest public setup is one Cloudflare Worker deployment:

1. Install dependencies from this directory: `npm install`.
2. Authenticate Wrangler in your own terminal: `npx wrangler login`.
3. Run `npm run worker:deploy`. This builds the frontend, uploads it as static assets, and deploys the Worker plus Durable Object.
4. Wrangler prints a `https://graph-wars-multiplayer.<your-subdomain>.workers.dev` address. Open that URL; it is the public game link. The Online Queue uses `/api/room` on the same host automatically.

If you previously deployed an older version and its root page says “Graph Wars multiplayer service,” update to this code and run `npm run worker:deploy` again. That old Worker only exposed the API placeholder at `/`; the updated one serves the actual game there.

For a one-command local test, run `npm install` followed by `npm run multiplayer`; this starts the Worker and website together. Open `http://localhost:5173` in two tabs. Alternatively, run `npm run worker:dev` and `npm run dev` in separate terminals. The Vite dev server proxies `/api/room` WebSockets to the local Worker.

You can also host only the frontend on EdgeOne Pages, but keep the Worker deployed on Cloudflare. Set the EdgeOne build variable `VITE_MULTIPLAYER_URL` to `wss://graph-wars-multiplayer.<your-subdomain>.workers.dev/api/room`, then build from this directory with `npm run build` and publish `dist`.

The Worker uses a single global queue: one player waits; player two starts the 30-second lobby timer; up to eight are included; players who arrive after the lobby fills wait for the next match. Empty seats are generated as bots at match start. Arrivals during a running match are spectators and are promoted into the next lobby after the match finishes. Closing a participant's connection broadcasts a disconnect elimination. The browser relays votes and turn submissions between match participants; the existing offline game continues to run unchanged.

## Usage and free-tier monitoring

This project uses Cloudflare Workers, a SQLite-backed Durable Object, and Workers Static Assets. Workers Free currently includes up to 100,000 Worker requests per day; Durable Objects have their own free limits (including 100,000 requests per day and 13,000 GB-seconds per day). Static asset requests are free. For Durable Object WebSockets, incoming messages are discounted 20:1 for compute billing (100 incoming messages count as five requests for billing). Limits and plan details can change, so check Cloudflare's [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) pages.

To inspect usage, open Cloudflare Dashboard → **Workers & Pages** → `graph-wars-multiplayer` → **Metrics** for Worker requests/errors. For the room's Durable Object, open **Durable Objects** → its namespace → **Metrics**. On a Paid account, also check the **Billable Usage** section. Free-plan quota exhaustion typically makes further operations fail until the daily reset; a Paid plan has different billing rules.

## Standalone HTML file

`npm run build:html` creates a bundled `dist/Graph-Wars.html` file (JavaScript and CSS are inlined). You can open it in a browser or a JavaScript-capable HTML viewer for solo play. To use Online Queue from the file, set `VITE_MULTIPLAYER_URL` to the deployed Worker WebSocket URL before building, for example on macOS/Linux: `VITE_MULTIPLAYER_URL=wss://graph-wars-multiplayer.<your-subdomain>.workers.dev/api/room npm run build:html`; in PowerShell: `$env:VITE_MULTIPLAYER_URL='wss://graph-wars-multiplayer.<your-subdomain>.workers.dev/api/room'; npm run build:html`. Some embedded HTML viewers block local storage, JavaScript, or WebSockets; in that case open the file in a regular browser. Without that build variable, local `file://` mode is solo-only.

## Important notes

- This is a small shared-room implementation intended for friends and prototypes, not a ranked/anti-cheat service. Game simulation currently runs in each browser and relays player actions; network jitter or a tab being suspended can make a client simulation drift. The room server is authoritative for queue/countdown/roster, but not for combat outcomes.
- The room is global for this Worker deployment. To isolate games/regions or run multiple independent queues, extend the endpoint with room codes and derive a Durable Object ID from the code.
- For production, configure a custom domain/route and rate limits, and consider adding reconnect grace/room recovery before public launch.
