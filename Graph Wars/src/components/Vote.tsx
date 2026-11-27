import { useEffect, useRef } from "react";
import { MAPS } from "@/game/core";
import { MODES, type Snap } from "@/game/engine";
import { drawMapThumb } from "@/game/render";

interface Props {
  snap: Snap;
  onVote: (i: number) => void;
}

function Thumb({ id, active }: { id: string; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawMapThumb(ref.current, id);
  }, [id]);
  return (
    <canvas
      ref={ref}
      width={360}
      height={220}
      className={`h-full w-full object-cover transition duration-500 ${active ? "scale-105" : "scale-100 opacity-90"}`}
    />
  );
}

export default function Vote({ snap, onVote }: Props) {
  const isMap = snap.voteKind === "map";
  const items = isMap ? MAPS.map((m) => ({ name: m.name, tag: m.tag, desc: m.desc, accent: "#2f6bff", rules: [] as string[] }))
    : MODES.map((m) => ({ name: m.name, tag: m.tag, desc: m.desc, accent: m.accent, rules: m.rules }));
  const total = snap.votes.reduce((a, b) => a + b, 0) || 1;
  const done = !!snap.voteResult;

  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-ink-900/78 backdrop-blur-[2px]">
      <div className="flex items-end justify-between gap-4 border-b border-white/10 bg-ink-900/90 px-6 py-4">
        <div>
          <div className="font-mono text-[11px] tracking-[0.32em] text-white/40">
            {isMap ? "PHASE 01 · CHOOSE THE BATTLEFIELD" : "PHASE 02 · CHOOSE THE RULES OF ENGAGEMENT"}
          </div>
          <h2 className="font-display text-4xl leading-none tracking-tight text-paper md:text-5xl">
            {isMap ? "MAP VOTE" : "MODE VOTE"}
          </h2>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="font-mono text-[10px] tracking-[0.24em] text-white/35">BALLOT CLOSES IN</div>
            <div className={`font-display text-5xl leading-none ${snap.voteT <= 5 ? "text-rose anim-blink" : "text-gold"}`}>
              {Math.ceil(snap.voteT)}
            </div>
          </div>
          <div className="relative h-14 w-14">
            <svg viewBox="0 0 40 40" className="h-full w-full -rotate-90">
              <circle cx="20" cy="20" r="17" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="4" />
              <circle
                cx="20" cy="20" r="17" fill="none" stroke="#ff2e63" strokeWidth="4" strokeLinecap="round"
                strokeDasharray={`${(snap.voteT / 15) * 106.8} 106.8`}
              />
            </svg>
          </div>
        </div>
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((it, i) => {
            const v = snap.votes[i] ?? 0;
            const mine = snap.humanVote === i;
            const won = done && snap.voteResult?.idx === i;
            return (
              <button
                key={it.name}
                onClick={() => !done && onVote(i)}
                disabled={done}
                className={`group relative flex flex-col overflow-hidden border text-left transition duration-200 clip-panel
                  ${won ? "border-gold bg-gold/12 scale-[1.02]" : mine ? "border-white/70 bg-white/8" : "border-white/12 bg-ink-800/85 hover:-translate-y-1 hover:border-white/40"}
                  ${done && !won ? "opacity-40" : ""}`}
              >
                {isMap ? (
                  <div className="relative h-32 w-full overflow-hidden border-b border-white/10 bg-paper">
                    <Thumb id={MAPS[i].id} active={mine || won} />
                    <span className="absolute left-0 top-0 bg-ink-900/85 px-2 py-1 font-mono text-[10px] tracking-[0.2em] text-gold">
                      0{i + 1}
                    </span>
                  </div>
                ) : (
                  <div className="relative flex h-32 items-center justify-center overflow-hidden border-b border-white/10"
                    style={{ background: `linear-gradient(140deg, ${it.accent}26, transparent 70%)` }}>
                    <svg viewBox="0 0 100 60" className="h-full w-full">
                      <defs>
                        <pattern id={`g${i}`} width="8" height="8" patternUnits="userSpaceOnUse">
                          <path d="M8 0H0v8" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
                        </pattern>
                      </defs>
                      <rect width="100" height="60" fill={`url(#g${i})`} />
                      <ModeGlyph mode={MODES[i].id} color={it.accent} t={i} />
                    </svg>
                    <span className="absolute left-0 top-0 bg-ink-900/85 px-2 py-1 font-mono text-[10px] tracking-[0.2em]" style={{ color: it.accent }}>
                      0{i + 1}
                    </span>
                  </div>
                )}

                <div className="flex flex-1 flex-col p-3.5">
                  <div className="font-display text-lg leading-tight tracking-wide text-paper">{it.name}</div>
                  <div className="mt-0.5 font-mono text-[9.5px] tracking-[0.18em]" style={{ color: it.accent }}>{it.tag}</div>
                  <p className="mt-2 text-[12.5px] leading-snug text-white/50">{it.desc}</p>
                  {it.rules.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {it.rules.map((r) => (
                        <li key={r} className="font-mono text-[10px] leading-tight text-white/38">▸ {r}</li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-auto pt-3">
                    <div className="mb-1 flex items-center justify-between font-mono text-[10px] tracking-[0.16em] text-white/45">
                      <span>{mine ? "◈ YOUR VOTE" : "VOTES"}</span>
                      <span className={v ? "text-paper" : ""}>{v}</span>
                    </div>
                    <div className="h-1.5 w-full bg-white/10">
                      <div
                        className="h-full transition-all duration-500"
                        style={{ width: `${(v / total) * 100}%`, background: it.accent }}
                      />
                    </div>
                  </div>
                </div>
                {won && (
                  <div className="absolute inset-0 flex items-center justify-center bg-ink-900/45">
                    <span className="anim-stamp border-4 border-gold px-4 py-1.5 font-display text-2xl tracking-widest text-gold">
                      SELECTED
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-white/10 bg-ink-900/90 px-6 py-3 font-mono text-[10.5px] tracking-[0.2em] text-white/40">
        <span>PLURALITY WINS · TIES ARE BROKEN AT RANDOM</span>
        <span className={done ? "text-gold" : ""}>
          {done
            ? `${snap.voteResult!.tie ? "TIE — RANDOMISED → " : ""}${isMap ? MAPS[snap.voteResult!.idx].name : MODES[snap.voteResult!.idx].name}`
            : snap.humanVote >= 0 ? "BALLOT CAST" : "AWAITING YOUR BALLOT"}
        </span>
      </div>
    </div>
  );
}

function ModeGlyph({ mode, color }: { mode: string; color: string; t: number }) {
  const path =
    mode === "classic" ? "M4,52 C28,52 30,10 52,10 C74,10 76,44 96,44"
    : mode === "roulette" ? "M4,50 Q26,4 50,30 T96,14"
    : mode === "knockout" ? "M4,30 L28,30 M40,14 L64,46 M72,30 L96,30 M36,46 L60,14"
    : "M4,54 C24,54 30,6 96,6";
  return (
    <g>
      <path d={path} fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="50" cy="30" r="3.4" fill="#fff" />
      <path d="M0,30 H100 M50,0 V60" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
    </g>
  );
}
