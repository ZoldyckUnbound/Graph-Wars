import { useEffect, useRef } from "react";
import { FAMILY_LABEL, ROULETTE_FAMILIES, type FamilyId } from "@/game/math";
import type { Snap } from "@/game/engine";

interface Props {
  snap: Snap;
  text: string;
  onText: (v: string) => void;
  onDir: (d: 1 | -1) => void;
  onLock: () => void;
  onUnlock: () => void;
  onSkip: () => void;
  onType: () => void;
}

const SNIPPETS = ["x^2", "x^3", "sin(", "cos(", "tan(", "sqrt(", "abs(", "ln(", "e^", "atan(", "sinh(", "tanh(", "1/x", "/x", "^4", "pi"];

export default function EquationBar({ snap, text, onText, onDir, onLock, onUnlock, onSkip, onType }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const h = snap.human;
  const playing = snap.phase === "setup" && h?.alive;
  const axis = snap.humanAxis;
  const dirLabel = axis === "x" ? ["x ≤ 0", "x ≥ 0"] : ["y ≤ 0", "y ≥ 0"];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (snap.phase !== "setup" || !h?.alive || h.skipped) return;
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); if (!h.locked) onLock(); }
      if (e.key === "Tab" && e.target instanceof HTMLInputElement && !h.locked) { e.preventDefault(); onDir(snap.humanDir === 1 ? -1 : 1); }
      if (e.key === "Escape" && h?.locked) { e.preventDefault(); onUnlock(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [snap.phase, snap.humanDir, h?.alive, h?.locked, h?.skipped, onLock, onUnlock, onDir]);

  const insert = (s: string) => {
    if (h?.locked || h?.skipped) return;
    const el = inputRef.current;
    if (!el) { onText(text + s); return; }
    const a = el.selectionStart ?? text.length;
    const b = el.selectionEnd ?? text.length;
    const next = text.slice(0, a) + s + text.slice(b);
    onText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + s.length, a + s.length);
    });
  };

  return (
    <div data-equation-console className="pointer-events-none absolute inset-x-0 bottom-0 z-20 max-h-[65vh] overflow-y-auto px-3 pb-3 md:px-6 md:pb-5">
      <div className="pointer-events-auto mx-auto max-w-[1180px] border border-white/14 bg-ink-900/94 shadow-[0_-16px_50px_rgba(0,0,0,0.55)] clip-panel">
        {/* context strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-white/10 px-4 py-2">
          <span className="font-mono text-[10px] tracking-[0.26em] text-white/35">
            ROUND {snap.round} / {snap.maxRounds}
          </span>
          {snap.modeId === "roulette" && snap.rouletteFamily && (
            <span className="font-mono text-[10px] tracking-[0.2em] text-gold">
              LEGAL: LINEAR + {snap.rouletteLabel}
            </span>
          )}
          {snap.modeId === "hardcore" && (
            <span className="font-mono text-[10px] tracking-[0.2em] text-rose">PREVIEW DISABLED — HARDCORE</span>
          )}
          {snap.modeId === "knockout" ? (
            <span className="hidden font-mono text-[10px] tracking-[0.2em] text-ember md:inline">
              ANCHORED BODY · GRAPHS TRAVEL IN REAL TIME · KNOCKBACK REPOSITIONS YOU
            </span>
          ) : (
            <span className={`hidden font-mono text-[10px] tracking-[0.2em] md:inline ${snap.roundTime <= 10 && !h?.locked ? "text-rose anim-blink" : "text-white/38"}`}>
              {h?.locked
                ? `COMMITTED · QUEUE #${h.lockOrder}`
                : "AT 0:00 YOUR EQUATION FIRES AS-IS — LOCK IN TO CLAIM QUEUE POSITION"}
            </span>
          )}
          <span className="ml-auto font-mono text-[10px] tracking-[0.2em] text-white/30">
            ORIGIN <span className="text-lime">(0, 0)</span><span className="hidden sm:inline"> = YOUR BODY</span>
          </span>
        </div>

        {snap.modeId === "roulette" && snap.rouletteFamily && (
          <div className="hidden flex-wrap gap-1.5 border-b border-white/10 bg-white/[0.02] px-4 py-2 md:flex">
            {(["linear", ...ROULETTE_FAMILIES] as FamilyId[]).map((f) => {
              const ok = f === "linear" || f === snap.rouletteFamily;
              const isYours = snap.humanFamily === f;
              return (
                <span
                  key={f}
                  className={`border px-2 py-0.5 font-mono text-[9.5px] tracking-[0.14em] transition ${
                    ok ? "border-lime/50 bg-lime/12 text-lime" : "border-white/8 text-white/22 line-through"
                  } ${isYours ? "ring-1 ring-gold" : ""}`}
                >
                  {FAMILY_LABEL[f]}
                </span>
              );
            })}
          </div>
        )}

        {playing ? (
          <>
            {snap.round <= 2 && (
              <div className="mx-4 mt-3 hidden items-start gap-2 border-l-2 border-aqua bg-aqua/8 px-3 py-2 md:flex">
                <span className="font-mono text-[9.5px] tracking-[0.22em] text-aqua">COACH</span>
                <span className="text-[12px] leading-snug text-white/62">
                  {snap.round === 1
                    ? "Hover for local coordinates. Click to pin; scroll to zoom; drag to pan. Solid blocks stop graphs. Faded shapes are decoration. Players cannot walk."
                    : "Lock in fast to fire first — unlocking drops you to the back of the queue. If the buzzer hits 0:00 with text in the box, it fires exactly as written. Graphs punch through bodies and only stop when they bite a chunk out of cover."}
                </span>
              </div>
            )}

            {/* snippet palette */}
            <div className="scrollbar-thin flex items-center gap-1 overflow-x-auto px-4 pt-2.5 pb-0.5">
              <span className="mr-1 shrink-0 font-mono text-[9.5px] tracking-[0.22em] text-white/28">INSERT</span>
              {SNIPPETS.map((s) => (
                <button
                  key={s}
                  onClick={() => insert(s)}
                  disabled={h?.locked || h?.skipped}
                  className="shrink-0 border border-white/12 bg-white/[0.04] px-2 py-1 font-mono text-[11px] text-white/70 transition hover:-translate-y-px hover:border-aqua/60 hover:bg-aqua/12 hover:text-aqua disabled:opacity-30"
                >
                  {s}
                </button>
              ))}
            </div>

            {/* INPUT · DIRECTION TOGGLE · LOCK IN */}
            <div className={`grid grid-cols-2 gap-3 p-3 md:flex md:items-stretch md:p-4 ${snap.lockShake > 0 ? "anim-shake" : ""}`}>
              <div className="relative col-span-2 flex min-w-0 flex-1 items-stretch border border-white/18 bg-ink-800 focus-within:border-gold">
                <span className="flex items-center border-r border-white/12 bg-white/[0.04] px-3 font-mono text-[11px] tracking-[0.2em] text-white/40">
                  {axis === "x" ? "f(x)" : "f(y)"}
                </span>
                <input
                  ref={inputRef}
                  value={text}
                  aria-label="Equation"
                  maxLength={1024}
                  disabled={h?.locked || h?.skipped}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => { onText(e.target.value); onType(); }}
                  placeholder="y = 0.4x^2"
                  className="min-w-0 w-full bg-transparent px-4 py-3.5 font-mono text-[17px] text-paper outline-none placeholder:text-white/20 disabled:opacity-60"
                />
                {text && !h?.locked && !h?.skipped && (
                  <button
                    onClick={() => { onText(""); inputRef.current?.focus(); }}
                    className="flex items-center px-3 font-mono text-[13px] text-white/30 transition hover:text-rose"
                    title="clear"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* direction toggle — sits between the input and the lock button */}
              <div className="flex shrink-0 items-center gap-1 md:gap-2">
                <div className="hidden flex-col justify-center md:flex">
                  <span className="font-mono text-[9px] tracking-[0.2em] text-white/30">GRAPH SIDE</span>
                  <span className="font-mono text-[9px] tracking-[0.2em] text-white/20">[TAB]</span>
                </div>
                <div className="flex border border-white/18 bg-ink-800">
                  <button
                    onClick={() => onDir(-1)}
                    disabled={h?.locked || h?.skipped}
                    title="project the negative half of the graph"
                    className={`flex items-center gap-1 px-1.5 py-3 font-mono text-[11px] transition md:gap-1.5 md:px-3 md:text-[12px] ${
                      snap.humanDir === -1 ? "bg-rose text-ink-900" : "text-white/45 hover:bg-white/8 hover:text-white"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                      <path d="M14 5l-7 7 7 7" />
                    </svg>
                    {dirLabel[0]}
                  </button>
                  <div className="w-px bg-white/15" />
                  <button
                    onClick={() => onDir(1)}
                    disabled={h?.locked || h?.skipped}
                    title="project the positive half of the graph"
                    className={`flex items-center gap-1 px-1.5 py-3 font-mono text-[11px] transition md:gap-1.5 md:px-3 md:text-[12px] ${
                      snap.humanDir === 1 ? "bg-lime text-ink-900" : "text-white/45 hover:bg-white/8 hover:text-white"
                    }`}
                  >
                    {dirLabel[1]}
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                      <path d="M10 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="flex shrink-0 justify-end gap-2">
                {h?.locked ? (
                  <>
                    <div className="flex flex-col justify-center border border-lime/50 bg-lime/12 px-2 md:px-4">
                      <span className="font-display text-lg leading-none text-lime">LOCKED</span>
                      <span className="hidden font-mono text-[10px] tracking-[0.16em] text-white/50 md:block">
                        {snap.modeId === "knockout" ? "FIRES WITH EVERYONE" : `QUEUE POSITION #${h.lockOrder}`}
                      </span>
                    </div>
                    <button
                      onClick={onUnlock}
                      className="border border-white/18 bg-white/[0.05] px-2 font-mono text-[10px] tracking-[0.12em] text-white/60 transition hover:border-rose/70 hover:text-rose md:px-4 md:text-[11px]"
                      title="you will re-join at the back of the queue"
                    >
                      UNLOCK
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={onSkip}
                      disabled={h?.skipped}
                      className="border border-white/18 bg-white/[0.04] px-2 font-mono text-[10px] tracking-[0.12em] text-white/50 transition hover:border-white/45 hover:text-white disabled:opacity-35 md:px-4 md:text-[11px]"
                    >
                      {h?.skipped ? "SKIPPED" : "SKIP"}
                    </button>
                    <button
                      onClick={onLock}
                      disabled={h?.skipped}
                      className="group relative min-h-12 min-w-[98px] overflow-hidden bg-gold px-3 font-display text-base tracking-wide text-ink-900 clip-btn transition hover:brightness-110 active:scale-[0.97] disabled:opacity-35 md:min-w-[150px] md:px-6 md:text-xl"
                    >
                      <span className="absolute inset-y-0 -left-1/3 w-1/3 skew-x-[-20deg] bg-white/50 anim-sweep" />
                      LOCK IN
                      <span className="ml-2 hidden font-mono text-[11px] tracking-normal opacity-60 md:inline">↵</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* readout */}
            <div className="flex min-h-[34px] flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 bg-black/25 px-4 py-2 font-mono text-[11px]">
              {snap.humanError ? (
                <span className="tracking-[0.12em] text-rose">⚠ {snap.humanError}</span>
              ) : snap.humanEffective ? (
                <>
                  <span className="tracking-[0.12em] text-white/35">EFFECTIVE</span>
                  <span className="text-lime">{snap.humanEffective}</span>
                  {snap.humanCorrected && (
                    <span className="border border-aqua/40 bg-aqua/10 px-1.5 py-px text-[9.5px] tracking-[0.16em] text-aqua">
                      ORIGIN CORRECTED — SHAPE PRESERVED
                    </span>
                  )}
                  {snap.humanFamily && (
                    <span className={`text-[10px] tracking-[0.16em] ${snap.familyOk ? "text-white/45" : "text-rose"}`}>
                      FAMILY · {FAMILY_LABEL[snap.humanFamily]}
                    </span>
                  )}
                  <span className="ml-auto text-white/35">
                    {snap.modeId === "hardcore"
                      ? "REACH HIDDEN"
                      : snap.previewReach > 0 ? `REACH ${snap.previewReach.toFixed(1)} UNITS` : "NO GRAPH LEAVES YOUR ORIGIN"}
                  </span>
                </>
              ) : (
                <span className="tracking-[0.14em] text-white/25">
                  TYPE A FUNCTION — YOUR POSITION IS THE ORIGIN, SO GRAPHS ALWAYS LEAVE FROM YOU
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-4 px-5 py-5">
            {!h?.alive ? (
              <>
                <span className="font-display text-2xl tracking-wide text-rose">ELIMINATED</span>
                <span className="font-mono text-[11px] tracking-[0.18em] text-white/45">
                  SPECTATING · CLICK A NAME IN THE ROSTER TO FOLLOW THEM
                </span>
              </>
            ) : (
              <>
                <span className="font-display text-2xl tracking-wide text-paper">
                  {snap.phase === "resolve" ? "GRAPHS IN FLIGHT" : "STANDBY"}
                </span>
                <span className="font-mono text-[11px] tracking-[0.18em] text-white/45">
                  {snap.modeId === "knockout" ? "ATTACKS TRAVEL AT FIXED SPEED — KNOCKBACK IS THE ONLY MOTION" : "WATCHING SUBMITTED FUNCTIONS REVEAL"}
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
