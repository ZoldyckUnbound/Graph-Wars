const MAX_PLAYERS = 8;
const COUNTDOWN_MS = 30_000;
const cleanName = (value) => String(value || "PLAYER").replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, 14).toUpperCase() || "PLAYER";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/room") {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket upgrade required", { status: 426 });
      const id = env.ROOM.idFromName("global-matchmaking-room");
      return env.ROOM.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

export class MatchRoom {
  constructor(state) {
    this.state = state;
    this.sockets = new Map();
    this.lobby = [];
    this.waiting = [];
    this.spectators = [];
    this.phase = "idle";
    this.countdownEndsAt = 0;
    this.match = null;
    this.finishedParticipants = new Set();
    this.sequence = 0;
    // Open WebSockets are kept in memory by the Durable Object. A restarted
    // instance cannot safely resurrect old queue entries without their sockets.
    this.ready = Promise.resolve();
  }

  async fetch(request) {
    await this.ready;
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const player = { socketId: crypto.randomUUID(), name: cleanName(new URL(request.url).searchParams.get("name")), gameId: -1 };
    server.accept();
    this.sockets.set(server, player);
    server.addEventListener("message", (event) => this.onMessage(server, event.data));
    server.addEventListener("close", () => this.onClose(server));
    server.addEventListener("error", () => this.onClose(server));
    this.onJoin(server, player);
    return new Response(null, { status: 101, webSocket: client });
  }

  onJoin(socket, player) {
    if (this.phase === "playing") {
      player.gameId = -1;
      this.spectators.push(player);
      this.send(socket, { type: "status", phase: "spectating", message: "Match in progress — you are spectating. You will enter the next match." });
      this.send(socket, { type: "match-start", ...this.match, serverNow: Date.now(), spectator: true, localSlot: -1, actionLog: this.match.actionLog || [] });
      this.broadcastStatus();
      return;
    }

    if (this.lobby.length < MAX_PLAYERS) {
      player.gameId = this.lobby.length;
      this.lobby.push(player);
      if (this.lobby.length >= 2 && this.phase !== "countdown") this.beginCountdown();
    } else {
      this.waiting.push(player);
      this.send(socket, { type: "status", phase: "queued", message: "The match lobby is full. You are queued for the next match." });
    }
    this.broadcastStatus();
  }

  beginCountdown() {
    this.phase = "countdown";
    this.countdownEndsAt = Date.now() + COUNTDOWN_MS;
    this.state.storage.setAlarm(this.countdownEndsAt);
    this.broadcastStatus();
  }

  async alarm() {
    await this.ready;
    if (this.phase !== "countdown" || this.countdownEndsAt > Date.now()) return;
    this.phase = "playing";
    this.lobby.forEach((p, i) => { p.gameId = i; });
    this.match = {
      seed: crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff,
      players: this.lobby.map(({ gameId, name }) => ({ id: gameId, name })),
      matchId: ++this.sequence,
      startedAt: Date.now(),
      actionLog: [],
    };
    for (const [socket, player] of this.sockets) {
      const inMatch = this.lobby.includes(player);
      if (inMatch) {
        this.send(socket, { type: "match-start", ...this.match, serverNow: Date.now(), spectator: false, localSlot: player.gameId });
      } else if (this.spectators.includes(player)) {
        this.send(socket, { type: "match-start", ...this.match, serverNow: Date.now(), spectator: true, localSlot: -1, actionLog: this.match.actionLog });
      } else {
        this.send(socket, { type: "status", phase: "queued", message: "The match is full. You are queued for the next match." });
      }
    }
    this.persist();
    this.broadcastStatus();
  }

  onMessage(socket, raw) {
    const player = this.sockets.get(socket);
    if (!player) return;
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message.type === "action" && this.phase === "playing" && player.gameId >= 0 && this.lobby.includes(player)) {
      const action = message.action;
      if (!action || !["vote", "draft", "direction", "lock", "unlock", "skip"].includes(action.type)) return;
      if (action.type === "vote" && !Number.isInteger(action.value)) return;
      if ((action.type === "draft" || action.type === "lock") && (typeof action.value !== "string" || action.value.length > 1024)) return;
      if ((action.type === "direction" || action.type === "lock") && ![1, -1].includes(action.dir)) return;
      const event = { type: "action", actor: player.gameId, action, at: Date.now() - this.match.startedAt };
      this.match.actionLog.push(event);
      this.broadcast(event);
    } else if (message.type === "match-finished" && this.phase === "playing" && player.gameId >= 0) {
      this.finishMatch();
    }
  }

  onClose(socket) {
    const player = this.sockets.get(socket);
    if (!player) return;
    this.sockets.delete(socket);
    if (this.lobby.includes(player) && this.phase === "playing") {
      const event = { type: "action", actor: player.gameId, action: { type: "disconnect" }, at: Date.now() - this.match.startedAt };
      this.match.actionLog.push(event);
      this.broadcast(event);
      if (!this.lobby.some((member) => this.socketsHas(member))) this.finishMatch();
    } else {
      this.lobby = this.lobby.filter((p) => p !== player);
      this.waiting = this.waiting.filter((p) => p !== player);
      this.spectators = this.spectators.filter((p) => p !== player);
      while (this.phase === "countdown" && this.lobby.length < MAX_PLAYERS && this.waiting.length) {
        this.lobby.push(this.waiting.shift());
      }
      this.lobby.forEach((member, index) => { member.gameId = index; });
      if (this.phase === "countdown" && this.lobby.length < 2) {
        this.phase = "waiting";
        this.countdownEndsAt = 0;
        this.state.storage.deleteAlarm();
      }
      this.broadcastStatus();
    }
    this.persist();
  }

  finishMatch() {
    if (this.phase !== "playing") return;
    this.phase = "waiting";
    this.lobby.forEach((player) => this.finishedParticipants.add(player));
    this.lobby = [...this.spectators, ...this.waiting].slice(0, MAX_PLAYERS);
    this.waiting = [...this.spectators, ...this.waiting].slice(MAX_PLAYERS);
    this.spectators = [];
    this.match = null;
    this.lobby.forEach((p, i) => { p.gameId = i; });
    this.broadcast({ type: "match-finished" });
    if (this.lobby.length >= 2) this.beginCountdown();
    this.broadcastStatus();
    this.persist();
  }

  socketsHas(player) {
    for (const member of this.sockets.values()) if (member === player) return true;
    return false;
  }

  statusFor(player) {
    if (this.finishedParticipants.has(player)) return { type: "status", phase: "finished", message: "Your match is over. Join Online Queue again for the next one." };
    if (this.waiting.includes(player)) return { type: "status", phase: "queued", message: "Queued behind a full lobby." };
    if (this.phase === "playing") return player.gameId < 0
      ? { type: "status", phase: "spectating", message: "Spectating current match; next match begins after it ends." }
      : { type: "status", phase: "playing", message: "Match in progress." };
    return { type: "status", phase: this.phase === "countdown" ? "countdown" : "waiting", countdownEndsAt: this.countdownEndsAt, players: this.lobby.length, message: this.lobby.length === 1 ? "Waiting for another player…" : "Waiting for players…" };
  }

  broadcastStatus() {
    for (const [socket, player] of this.sockets) {
      this.send(socket, this.statusFor(player));
    }
  }
  broadcast(payload) { for (const socket of this.sockets.keys()) this.send(socket, payload); }
  send(socket, payload) { try { socket.send(JSON.stringify(payload)); } catch { this.onClose(socket); } }

  async persist() {
    // Runtime state intentionally stays attached to live WebSockets only.
  }
}
