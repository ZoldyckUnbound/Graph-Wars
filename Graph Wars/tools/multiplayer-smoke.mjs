const endpoint = process.env.MULTIPLAYER_URL || "ws://127.0.0.1:8787/api/room";

function connect(name) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${endpoint}?name=${encodeURIComponent(name)}`);
    const messages = [];
    socket.addEventListener("message", (event) => {
      try { messages.push(JSON.parse(event.data)); } catch { /* ignore malformed test output */ }
    });
    socket.addEventListener("open", () => resolve({ socket, messages }));
    socket.addEventListener("error", reject);
  });
}

async function waitFor(messages, predicate, description) {
  const until = Date.now() + 4000;
  while (Date.now() < until) {
    const found = messages.find(predicate);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}: ${JSON.stringify(messages)}`);
}

const clients = [];
try {
  const first = await connect("QUEUE ONE");
  clients.push(first);
  await waitFor(first.messages, (m) => m.type === "status" && m.phase === "waiting" && m.players === 1, "first player to wait");
  const second = await connect("QUEUE TWO");
  clients.push(second);
  const countdown = await waitFor(first.messages, (m) => m.type === "status" && m.phase === "countdown" && m.players === 2, "second player to start countdown");
  if (countdown.countdownEndsAt - Date.now() > 30_500 || countdown.countdownEndsAt - Date.now() < 28_000) {
    throw new Error("Countdown was not approximately 30 seconds");
  }

  for (let i = 3; i <= 8; i++) {
    const player = await connect(`QUEUE ${i}`);
    clients.push(player);
    await waitFor(player.messages, (m) => m.type === "status" && m.phase === "countdown" && m.players === i, `player ${i} to join the countdown lobby`);
  }
  const queued = await connect("QUEUE NINE");
  clients.push(queued);
  await waitFor(queued.messages, (m) => m.type === "status" && m.phase === "queued", "ninth player to queue behind the full lobby");

  first.socket.close();
  await waitFor(queued.messages, (m) => m.type === "status" && m.phase === "countdown" && m.players === 8, "queued player to fill a lobby vacancy");

  for (let i = 2; i < clients.length; i++) clients[i].socket.close();
  await waitFor(second.messages, (m) => m.type === "status" && m.phase === "waiting" && m.players === 1, "countdown to cancel when the lobby returns to one player");
  console.log("Multiplayer queue smoke test passed: the second player starts a 30-second countdown, eight fit, player nine queues, a vacancy promotes them, and the countdown cancels at one player.");
} finally {
  for (const client of clients) client.socket.close();
}
