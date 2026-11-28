# Graph Wars

The game project is in [`Graph Wars/`](Graph%20Wars/). Multiplayer can be tried locally without a Cloudflare account:

1. Install Node.js (22 or newer).
2. Download and extract this repository's ZIP.
3. In a terminal, enter the `Graph Wars` folder and run `npm install`.
4. Run `npm run multiplayer` and keep the terminal open.
5. Open <http://localhost:5173> in two browser tabs. Click **ONLINE QUEUE** in both; when the second player joins, the 30-second countdown starts.
6. Press Ctrl+C in the terminal to stop the local Worker and website.

This starts both the local matchmaking Worker and the website together. It is for testing on the same computer/network; it does not publish the site to the internet.

To publish a public link with Cloudflare, run `npx wrangler login` once and then `npm run worker:deploy` from `Graph Wars`. That command builds the game and deploys the site and matchmaking service together; Wrangler prints the public URL. To export a single bundled HTML file, run `npm run build:html`; it writes `dist/Graph-Wars.html`. Full details are in [`Graph Wars/MULTIPLAYER.md`](Graph%20Wars/MULTIPLAYER.md).
