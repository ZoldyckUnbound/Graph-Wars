import { useCallback, useEffect, useRef, useState } from "react";
import { Game, type Snap } from "@/game/engine";
import { Renderer, drawMenuBackdrop } from "@/game/render";
import { audio, sfx } from "@/game/audio";
import Menu from "@/components/Menu";
import Vote from "@/components/Vote";
import Hud from "@/components/Hud";
import EquationBar from "@/components/EquationBar";
import { IntroOverlay, WinnerOverlay } from "@/components/Screens";

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  if (!gameRef.current) gameRef.current = new Game();
  const rendererRef = useRef<Renderer | null>(null);

  const [snap, setSnap] = useState<Snap | null>(null);
  const [text, setText] = useState("");
  const [muted, setMuted] = useState(false);
  const [name, setName] = useState("YOU");
  const [online, setOnline] = useState<{ phase: string; message: string; countdownEndsAt?: number; players?: number } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const onlineSlotRef = useRef(-1);
  const onlineMatchRef = useRef(false);
  const onlineStartedAtRef = useRef<number | null>(null);
  const serverClockOffsetRef = useRef(0);
  const onlineTickRef = useRef(0);
  const onlineCatchingUpRef = useRef(false);
  const pendingActionsRef = useRef<Array<{ at: number; actor: number; action: { type: string; value?: string | number; dir?: 1 | -1 } }>>([]);
  const finishedSentRef = useRef(false);

  const game = gameRef.current;

  const sendOnlineAction = useCallback((action: { type: string; value?: string | number; dir?: 1 | -1 }) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify({ type: "action", action }));
    return true;
  }, []);

  const joinOnline = useCallback((playerName: string) => {
    socketRef.current?.close();
    gameRef.current!.quitToMenu();
    finishedSentRef.current = false;
    onlineSlotRef.current = -1;
    onlineMatchRef.current = false;
    onlineStartedAtRef.current = null;
    onlineTickRef.current = 0;
    onlineCatchingUpRef.current = false;
    pendingActionsRef.current = [];
    setOnline({ phase: "connecting", message: "Connecting to the multiplayer room…" });
    setName(playerName.trim().toUpperCase() || "PLAYER");
    const configured = (import.meta as ImportMeta & { env: { VITE_MULTIPLAYER_URL?: string } }).env.VITE_MULTIPLAYER_URL;
    if (!configured && location.protocol !== "https:" && location.protocol !== "http:") {
      setOnline({ phase: "offline", message: "For multiplayer from a standalone HTML file, rebuild with VITE_MULTIPLAYER_URL set to your deployed wss:// Worker URL. Solo play is available without it." });
      return;
    }
    const socketUrl = configured || `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/room`;
    let socket: WebSocket;
    try {
      const url = new URL(socketUrl);
      url.searchParams.set("name", playerName.trim() || "PLAYER");
      socket = new WebSocket(url);
    } catch {
      setOnline({ phase: "offline", message: "Could not connect. Deploy the Cloudflare multiplayer Worker first." });
      return;
    }
    socketRef.current = socket;
    socket.onmessage = (event) => {
      let data: { type: string; phase?: string; message?: string; players?: Array<{ id: number; name: string }>; seed?: number; localSlot?: number; spectator?: boolean; startedAt?: number; serverNow?: number; actor?: number; at?: number; action?: { type: string; value?: string | number; dir?: 1 | -1 }; actionLog?: Array<{ at: number; actor: number; action: { type: string; value?: string | number; dir?: 1 | -1 } }>; countdownEndsAt?: number };
      try { data = JSON.parse(String(event.data)); } catch { return; }
      if (data.type === "status") {
        setOnline(() => {
          const phase = onlineCatchingUpRef.current && (data.phase === "playing" || data.phase === "spectating") ? "syncing" : (data.phase ?? "waiting");
          return { phase, message: phase === "syncing" ? "Catching up to the live match…" : (data.message ?? "Connected."), countdownEndsAt: data.countdownEndsAt, players: typeof data.players === "number" ? data.players : undefined };
        });
      } else if (data.type === "match-start" && data.players && typeof data.seed === "number") {
        const localSlot = data.spectator ? -1 : (data.localSlot ?? -1);
        onlineSlotRef.current = localSlot;
        onlineMatchRef.current = true;
        onlineStartedAtRef.current = data.startedAt ?? Date.now();
        serverClockOffsetRef.current = (data.serverNow ?? Date.now()) - Date.now();
        onlineTickRef.current = 0;
        const startLag = Math.max(0, (data.serverNow ?? Date.now()) - onlineStartedAtRef.current);
        onlineCatchingUpRef.current = startLag > 750;
        finishedSentRef.current = false;
        const g = gameRef.current!;
        g.startOnlineMatch(data.players, localSlot, data.seed);
        pendingActionsRef.current = [...(data.actionLog ?? [])].sort((a, b) => a.at - b.at);
        const phase = localSlot < 0 ? "spectating" : "playing";
        setOnline({ phase: onlineCatchingUpRef.current ? "syncing" : phase, message: onlineCatchingUpRef.current ? "Catching up to the live match…" : (phase === "spectating" ? "Match in progress — spectating until the next match." : "Online match started.") });
      } else if (data.type === "action" && typeof data.actor === "number" && data.action) {
        const event = { at: data.at ?? 0, actor: data.actor, action: data.action };
        const pending = pendingActionsRef.current;
        let index = pending.findIndex((item) => item.at > event.at);
        if (index < 0) index = pending.length;
        pending.splice(index, 0, event);
      } else if (data.type === "match-finished") {
        setOnline({ phase: "finished", message: "Match finished. Queue for another match from the main menu." });
      }
    };
    socket.onerror = () => setOnline((current) => current?.phase === "connecting" ? { phase: "offline", message: "Multiplayer connection failed. Check the Worker deployment and room URL." } : current);
    socket.onclose = () => {
      if (socketRef.current !== socket) return;
      setOnline((current) => current ? { phase: "disconnected", message: "Disconnected from the multiplayer room." } : current);
    };
  }, []);

  const leaveOnline = useCallback(() => {
    const socket = socketRef.current;
    socketRef.current = null;
    onlineSlotRef.current = -1;
    onlineMatchRef.current = false;
    onlineStartedAtRef.current = null;
    onlineTickRef.current = 0;
    onlineCatchingUpRef.current = false;
    pendingActionsRef.current = [];
    setOnline(null);
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft(online?.countdownEndsAt ? Math.max(0, Math.ceil((online.countdownEndsAt - Date.now()) / 1000)) : 0);
    }, 250);
    return () => window.clearInterval(timer);
  }, [online?.countdownEndsAt]);

  useEffect(() => () => socketRef.current?.close(), []);

  /* ---------------- main loop ---------------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new Renderer(canvas);
    rendererRef.current = renderer;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let w = 0, h = 0;

    const loop = (now: number) => {
      const g = gameRef.current!;
      const elapsed = Math.max(0, (now - last) / 1000);
      const timed = g.phase === "setup" || g.phase === "votemap" || g.phase === "votemode";
      const onlineClocked = onlineMatchRef.current && onlineStartedAtRef.current !== null;
      const dt = Math.min(timed || onlineClocked ? 60 : 0.1, elapsed);
      last = now;
      const cw = wrapRef.current?.clientWidth ?? canvas.clientWidth;
      const ch = wrapRef.current?.clientHeight ?? canvas.clientHeight;
      if ((cw !== w || ch !== h) && cw > 0 && ch > 0) { w = cw; h = ch; renderer.resize(cw, ch); }
      g.view = { w: cw, h: ch };
      const consoleHeight = document.querySelector<HTMLElement>("[data-equation-console]")?.offsetHeight ?? 0;
      wrapRef.current?.style.setProperty("--console-height", `${consoleHeight}px`);
      const inMatch = g.phase === "setup" || g.phase === "resolve";
      g.viewPadding = inMatch
        ? { top: 76, bottom: Math.min(ch * 0.65, consoleHeight + 12), left: cw >= 1100 ? 238 : 16, right: cw >= 1100 ? 348 : 16 }
        : { top: 0, bottom: 0, left: 0, right: 0 };
      if (g.mapFitted && inMatch) { g.cam.tx = 0; g.cam.ty = 0; g.cam.tz = g.fitZoom(); }
      if (onlineClocked) {
        const serverNow = Date.now() + serverClockOffsetRef.current;
        const targetTick = Math.max(0, Math.floor((serverNow - onlineStartedAtRef.current!) / 25));
        if (!onlineCatchingUpRef.current && targetTick - onlineTickRef.current > 80) {
          onlineCatchingUpRef.current = true;
          setOnline({ phase: "syncing", message: "Catching up to the live match…" });
        }
        let steps = 0;
        while (onlineTickRef.current < targetTick && steps < 120) {
          const nextTime = (onlineTickRef.current + 1) * 25;
          const pending = pendingActionsRef.current;
          while (pending.length && pending[0].at <= nextTime) {
            const action = pending.shift()!;
            g.applyOnlineAction(action.actor, action.action);
          }
          g.update(0.025);
          onlineTickRef.current++;
          steps++;
        }
        if (onlineCatchingUpRef.current && onlineTickRef.current >= targetTick) {
          onlineCatchingUpRef.current = false;
          const phase = onlineSlotRef.current < 0 ? "spectating" : "playing";
          setOnline({ phase, message: phase === "spectating" ? "Live match — spectating until the next match." : "Online match started." });
          setSnap(g.snapshot());
        }
      } else {
        g.update(dt);
      }
      if (onlineCatchingUpRef.current) {
        // Reconstruct a late spectator's local simulation off-screen; reveal it only at live time.
      } else if (g.phase === "menu") drawMenuBackdrop(canvas, g.time);
      else renderer.draw(g, Math.min(dt, 0.05));
      acc += dt;
      if (!onlineCatchingUpRef.current && acc >= 0.07) { acc = 0; setSnap(g.snapshot()); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ---------------- keyboard ---------------- */
  useEffect(() => {
    const isField = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
    };
    const down = (e: KeyboardEvent) => {
      const g = gameRef.current!;
      const k = e.key.toLowerCase();
      if (isField(e)) {
        if (k === "escape") (e.target as HTMLElement).blur();
        return;
      }
      g.keys[k] = true;
      if (k === " " && g.phase === "intro") { e.preventDefault(); g.skipIntro(); }
      if (k === " " && g.phase === "menu") { e.preventDefault(); }
      if (!g.world) return;
      // camera: + / - zoom, 0 fits the whole plane, F snaps back to you, arrows pan
      if (k === "+" || k === "=") { e.preventDefault(); g.zoomStep(1.3); }
      else if (k === "-" || k === "_") { e.preventDefault(); g.zoomStep(0.77); }
      else if (k === "0") { e.preventDefault(); g.fitMap(); }
      else if (k === "f") { e.preventDefault(); g.followMe(); }
      else if (k === "arrowleft") { e.preventDefault(); g.panBy(52, 0); }
      else if (k === "arrowright") { e.preventDefault(); g.panBy(-52, 0); }
      else if (k === "arrowup") { e.preventDefault(); g.panBy(0, 52); }
      else if (k === "arrowdown") { e.preventDefault(); g.panBy(0, -52); }
    };
    const up = (e: KeyboardEvent) => { gameRef.current!.keys[e.key.toLowerCase()] = false; };
    const blur = () => { gameRef.current!.keys = {}; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, []);

  /* ---------------- keep the input in sync with the round ---------------- */
  const roundKey = snap ? `${snap.round}:${snap.phase}` : "";
  useEffect(() => {
    if (snap?.phase === "setup") {
      if (game.humanSrc !== text) setText(game.humanSrc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundKey]);

  useEffect(() => {
    if (snap?.phase !== "gameover" || onlineSlotRef.current < 0 || finishedSentRef.current) return;
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      finishedSentRef.current = true;
      socket.send(JSON.stringify({ type: "match-finished" }));
    }
  }, [snap?.phase]);

  /* ---------------- pointer: drag pans, click pins, wheel zooms ---------------- */
  const drag = useRef<{ x: number; y: number; startX: number; startY: number; id: number; moved: boolean } | null>(null);

  const onDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || drag.current) return;
    audio.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, id: e.pointerId, moved: false };
  }, []);

  const onMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const g = gameRef.current!;
    g.setMouse(e.clientX - r.left, e.clientY - r.top, true);
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) d.moved = true;
      if (d.moved && g.world) g.panBy(dx, dy);
      d.x = e.clientX; d.y = e.clientY;
    }
  }, []);

  const onUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    const g = gameRef.current!;
    const r = canvasRef.current!.getBoundingClientRect();
    g.setMouse(e.clientX - r.left, e.clientY - r.top, true);
    const wasDrag = drag.current?.moved ?? false;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (wasDrag) return;
    if (g.phase === "intro") { g.skipIntro(); return; }
    if (g.phase === "setup" || g.phase === "resolve") g.addMarker();
  }, []);

  const onLeave = useCallback(() => {
    if (drag.current) return;
    gameRef.current!.setMouse(0, 0, false);
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      const g = gameRef.current!;
      if (!g.world || g.phase === "menu") return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      g.zoomBy(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, []);

  /* ---------------- actions ---------------- */
  const startMatch = useCallback((n: string) => {
    leaveOnline();
    audio.unlock();
    sfx.click();
    setName(n.trim() || "YOU");
    setText("");
    gameRef.current!.startMatch(n);
  }, [leaveOnline]);

  const toggleMute = useCallback(() => {
    audio.unlock();
    setMuted(audio.toggle());
  }, []);

  const onText = useCallback((v: string) => {
    setText(v);
    gameRef.current!.setSrc(v);
    if (onlineSlotRef.current >= 0) sendOnlineAction({ type: "draft", value: v.slice(0, 1024) });
  }, [sendOnlineAction]);
  const onDir = useCallback((d: 1 | -1) => {
    gameRef.current!.setDir(d);
    if (onlineSlotRef.current >= 0) sendOnlineAction({ type: "direction", dir: d });
  }, [sendOnlineAction]);
  const onLock = useCallback(() => {
    const g = gameRef.current!;
    if (onlineSlotRef.current >= 0 && g.humanSrc.trim()) {
      if (sendOnlineAction({ type: "lock", value: g.humanSrc, dir: g.humanDir })) return;
    }
    g.humanLock();
  }, [sendOnlineAction]);
  const onUnlock = useCallback(() => {
    if (onlineSlotRef.current >= 0 && sendOnlineAction({ type: "unlock" })) return;
    gameRef.current!.humanUnlock();
  }, [sendOnlineAction]);
  const onSkip = useCallback(() => {
    if (onlineSlotRef.current >= 0 && sendOnlineAction({ type: "skip" })) return;
    gameRef.current!.humanSkip();
  }, [sendOnlineAction]);
  const onVote = useCallback((i: number) => {
    if (onlineSlotRef.current >= 0 && sendOnlineAction({ type: "vote", value: i })) return;
    gameRef.current!.castVote(i);
  }, [sendOnlineAction]);
  const onQuit = useCallback(() => {
    sfx.back();
    leaveOnline();
    gameRef.current!.quitToMenu();
    setText("");
  }, [leaveOnline]);

  const phase = snap?.phase ?? "menu";

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-ink-900">
      <canvas
        aria-label="Graph Wars battlefield"
        ref={canvasRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onLeave}
        onPointerCancel={() => { drag.current = null; onLeave(); }}
        className="absolute inset-0 block h-full w-full touch-none cursor-crosshair"
      />

      {snap && phase !== "menu" && (
        <Hud
          snap={snap}
          onSpectate={(id) => game.setSpectate(id)}
          onQuit={onQuit}
          muted={muted}
          onToggleMute={toggleMute}
          onZoomIn={() => game.zoomStep(1.3)}
          onZoomOut={() => game.zoomStep(0.77)}
          onFit={() => game.fitMap()}
          onFollow={() => game.followMe()}
        />
      )}

      {snap && game.humanId >= 0 && (phase === "setup" || phase === "resolve") && (
        <EquationBar
          snap={snap}
          text={text}
          onText={onText}
          onDir={onDir}
          onLock={onLock}
          onUnlock={onUnlock}
          onSkip={onSkip}
          onType={() => sfx.type()}
        />
      )}

      {snap && game.humanId >= 0 && phase.startsWith("vote") && <Vote snap={snap} onVote={onVote} />}
      {snap && phase === "intro" && <IntroOverlay snap={snap} onSkip={() => game.skipIntro()} />}
      {snap && phase === "gameover" && (
        <WinnerOverlay snap={snap} onSkip={() => {}} onRematch={() => startMatch(name)} onMenu={onQuit} />
      )}
      {phase === "menu" && <Menu onPlay={startMatch} onMultiplayer={joinOnline} muted={muted} onToggleMute={toggleMute} />}

      {online && !["playing", "spectating", "finished"].includes(online.phase) && (
        <div className="pointer-events-auto absolute bottom-5 left-1/2 z-40 w-[min(92vw,520px)] -translate-x-1/2 border border-aqua/35 bg-ink-900/95 p-4 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-mono text-[10px] tracking-[0.3em] text-aqua">ONLINE MATCHMAKING · {online.phase.toUpperCase()}</div>
              <p className="mt-1 font-ui text-sm text-paper">{online.message}</p>
              {online.phase === "countdown" && <div className="mt-2 font-display text-3xl leading-none text-gold">MATCH STARTS IN {secondsLeft}s</div>}
              {typeof online.players === "number" && <div className="mt-1 font-mono text-[10px] tracking-widest text-white/35">LOBBY {online.players}/8 · MORE PLAYERS CAN JOIN BEFORE THE TIMER ENDS</div>}
            </div>
            <button onClick={leaveOnline} className="border border-white/20 px-3 py-1.5 font-mono text-[10px] tracking-widest text-white/55 hover:border-rose/60 hover:text-rose">CANCEL</button>
          </div>
        </div>
      )}
      {online?.phase === "syncing" && (
        <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-ink-900/90 px-5 text-center backdrop-blur-sm">
          <div className="border border-aqua/35 bg-ink-800/95 px-8 py-7 shadow-2xl">
            <div className="font-mono text-[10px] tracking-[0.35em] text-aqua">LIVE MATCH SYNC</div>
            <div className="mt-3 font-display text-3xl text-paper">CATCHING UP…</div>
            <p className="mt-2 max-w-sm font-mono text-xs leading-relaxed text-white/55">Rebuilding the current match state. The replay is hidden; you’ll appear at the live moment when it finishes.</p>
          </div>
        </div>
      )}
      {online && ["playing", "spectating"].includes(online.phase) && (
        <div className="pointer-events-none absolute right-3 top-[62px] z-20 border border-aqua/35 bg-ink-900/85 px-3 py-1.5">
          <span className="font-mono text-[9px] tracking-[0.2em] text-aqua">◉ ONLINE · {online.phase === "spectating" ? "SPECTATING" : "CONNECTED"}</span>
        </div>
      )}
      {online?.phase === "finished" && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 z-40 -translate-x-1/2 border border-gold/40 bg-ink-900/95 px-4 py-3 text-center">
          <span className="font-mono text-xs text-gold">{online.message}</span>
          <button onClick={leaveOnline} className="ml-4 border border-white/20 px-3 py-1 font-mono text-[10px] text-white/60">CLOSE</button>
        </div>
      )}

      {/* corner signature */}
      {phase !== "menu" && (
        <div className="pointer-events-none absolute bottom-1 right-2 z-10 font-mono text-[9px] tracking-[0.3em] text-ink-900/35 mix-blend-difference">
          GRAPH WARS
        </div>
      )}
    </div>
  );
}
