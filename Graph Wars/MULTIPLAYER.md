# Graph Wars multiplayer setup

Single-player remains available and does not need Cloudflare. Online matchmaking uses a Cloudflare Worker and one Durable Object room; no Cloudflare API token is needed in the app or source code.

## Deploy the room service

1. Install dependencies from this directory: `npm install`.
2. Authenticate Wrangler in your own terminal: `npx wrangler login`.
3. Deploy the Worker and its Durable Object: `npm run worker:deploy`.
4. Wrangler prints a `https://graph-wars-multiplayer.<your-subdomain>.workers.dev` address. Use its `wss://` equivalent with `/api/room` as the multiplayer endpoint.

For a one-command local test, run `npm install` followed by `npm run multiplayer`; this starts the Worker and website together. Open `http://localhost:5173` in two tabs. Alternatively, run `npm run worker:dev` and `npm run dev` in separate terminals. The Vite dev server proxies `/api/room` WebSockets to the local Worker. To use a deployed Worker from a local build instead, set `VITE_MULTIPLAYER_URL=wss://graph-wars-multiplayer.<your-subdomain>.workers.dev/api/room` before building. In Cloudflare Pages (or wherever the frontend is built), set the same `VITE_MULTIPLAYER_URL` to the Worker address and rebuild/redeploy. If the frontend and Worker share an origin behind a `/api/room` route, leave the variable unset.

The Worker uses a single global queue: one player waits; player two starts the 30-second lobby timer; up to eight are included; players who arrive after the lobby fills wait for the next match. Empty seats are generated as bots at match start. Arrivals during a running match are spectators and are promoted into the next lobby after the match finishes. Closing a participant's connection broadcasts a disconnect elimination. The browser relays votes and turn submissions between match participants; the existing offline game continues to run unchanged.

## Important notes

- This is a small shared-room implementation intended for friends and prototypes, not a ranked/anti-cheat service. Game simulation currently runs in each browser and relays player actions; network jitter or a tab being suspended can make a client simulation drift. The room server is authoritative for queue/countdown/roster, but not for combat outcomes.
- The room is global for this Worker deployment. To isolate games/regions or run multiple independent queues, extend the endpoint with room codes and derive a Durable Object ID from the code.
- For production, configure a custom domain/route and rate limits, and consider adding reconnect grace/room recovery before public launch.
