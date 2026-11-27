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

  const game = gameRef.current;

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
      const dt = Math.min(timed ? 60 : 0.1, elapsed);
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
      g.update(dt);
      if (g.phase === "menu") drawMenuBackdrop(canvas, g.time);
      else renderer.draw(g, Math.min(dt, 0.05));
      acc += dt;
      if (acc >= 0.07) { acc = 0; setSnap(g.snapshot()); }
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
    audio.unlock();
    sfx.click();
    setName(n.trim() || "YOU");
    setText("");
    gameRef.current!.startMatch(n);
  }, []);

  const toggleMute = useCallback(() => {
    audio.unlock();
    setMuted(audio.toggle());
  }, []);

  const onText = useCallback((v: string) => {
    setText(v);
    gameRef.current!.setSrc(v);
  }, []);
  const onDir = useCallback((d: 1 | -1) => gameRef.current!.setDir(d), []);
  const onLock = useCallback(() => gameRef.current!.humanLock(), []);
  const onUnlock = useCallback(() => gameRef.current!.humanUnlock(), []);
  const onSkip = useCallback(() => gameRef.current!.humanSkip(), []);
  const onVote = useCallback((i: number) => gameRef.current!.castVote(i), []);
  const onQuit = useCallback(() => {
    sfx.back();
    gameRef.current!.quitToMenu();
    setText("");
  }, []);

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

      {snap && (phase === "setup" || phase === "resolve") && (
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

      {snap && phase.startsWith("vote") && <Vote snap={snap} onVote={onVote} />}
      {snap && phase === "intro" && <IntroOverlay snap={snap} onSkip={() => game.skipIntro()} />}
      {snap && phase === "gameover" && (
        <WinnerOverlay snap={snap} onSkip={() => {}} onRematch={() => startMatch(name)} onMenu={onQuit} />
      )}
      {phase === "menu" && <Menu onPlay={startMatch} muted={muted} onToggleMute={toggleMute} />}

      {/* corner signature */}
      {phase !== "menu" && (
        <div className="pointer-events-none absolute bottom-1 right-2 z-10 font-mono text-[9px] tracking-[0.3em] text-ink-900/35 mix-blend-difference">
          GRAPH WARS
        </div>
      )}
    </div>
  );
}
