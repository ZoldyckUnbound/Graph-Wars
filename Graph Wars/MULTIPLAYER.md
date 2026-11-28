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

## Important notes

- This is a small shared-room implementation intended for friends and prototypes, not a ranked/anti-cheat service. Game simulation currently runs in each browser and relays player actions; network jitter or a tab being suspended can make a client simulation drift. The room server is authoritative for queue/countdown/roster, but not for combat outcomes.
- The room is global for this Worker deployment. To isolate games/regions or run multiple independent queues, extend the endpoint with room codes and derive a Durable Object ID from the code.
- For production, configure a custom domain/route and rate limits, and consider adding reconnect grace/room recovery before public launch.
