import { useEffect, useState } from "react";
import { MODES } from "@/game/engine";
import { MAPS } from "@/game/core";

interface Props {
  onPlay: (name: string) => void;
  onMultiplayer: (name: string) => void;
  muted: boolean;
  onToggleMute: () => void;
}

const EXAMPLES = [
  { eq: "y = 0.4x^2", note: "arcing shot over cover" },
  { eq: "y = -1.2x", note: "fast straight lance" },
  { eq: "y = 3sin(x)", note: "weaving multi-kill curve" },
  { eq: "y = 0.05x^3", note: "late-blooming sweep" },
];

export default function Menu({ onPlay, onMultiplayer, muted, onToggleMute }: Props) {
  const [name, setName] = useState(() => {
    try { return localStorage.getItem("graph-wars-name") || "YOU"; }
    catch { return "YOU"; }
  });
  const [tab, setTab] = useState(0);

  useEffect(() => {
    try { localStorage.setItem("graph-wars-name", name); } catch { /* storage may be unavailable in private or embedded browsers */ }
  }, [name]);

  return (
    <div className="absolute inset-0 z-20 overflow-x-hidden overflow-y-auto lg:overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_15%,rgba(47,107,255,0.20),transparent_55%),radial-gradient(ellipse_at_85%_80%,rgba(255,46,99,0.16),transparent_55%)]" />
      <div className="vignette absolute inset-0" />

      <div className="relative flex min-h-full w-full flex-col justify-between px-6 py-5 md:px-12 md:py-8 lg:h-full">
        {/* top strip */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center bg-[#ffd23f] clip-tag">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="#060d16" strokeWidth="2.4" strokeLinecap="round">
                <path d="M3 20h18M3 20V4" />
                <path d="M4 17c5-1 6-11 16-13" />
              </svg>
            </div>
            <div className="leading-none">
              <div className="font-mono text-[10px] tracking-[0.34em] text-cobalt/80">FUNCTION COMBAT LEAGUE</div>
              <div className="font-mono text-[10px] tracking-[0.34em] text-white/35">BUILD 2.4 · LOCAL ORIGIN ENGINE</div>
            </div>
          </div>
          <button
            onClick={onToggleMute}
            className="clip-btn border border-white/15 bg-ink-800/80 px-4 py-2 font-mono text-[11px] tracking-[0.2em] text-white/70 transition hover:border-gold/60 hover:text-gold"
          >
            {muted ? "SOUND OFF" : "SOUND ON"}
          </button>
        </div>

        {/* main asymmetric block */}
        <div className="grid flex-1 grid-cols-1 items-center gap-8 py-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="anim-rise">
            <div className="mb-3 inline-flex items-center gap-2 border-l-2 border-rose pl-3">
              <span className="font-mono text-[11px] tracking-[0.3em] text-rose">8 COMBATANTS · 1 SURVIVOR</span>
            </div>
            <h1 className="font-display text-[clamp(3.2rem,10vw,7.5rem)] leading-[0.82] tracking-[-0.03em] text-paper">
              GRAPH
              <br />
              <span className="text-ember">WARS</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/60">
              No guns. No projectiles. You type a <span className="text-white">mathematical function</span> and its graph
              becomes the weapon — fired straight out of your own position, which is always{" "}
              <span className="font-mono text-gold">(0,&thinsp;0)</span>. Curve it around cover, thread it through
              opponents, and watch them get erased.
            </p>

            <div className="mt-7 flex flex-wrap items-stretch gap-3">
              <div className="flex items-center gap-2 border border-white/15 bg-ink-800/85 px-3 clip-btn">
                <span className="font-mono text-[10px] tracking-[0.24em] text-white/40">CALLSIGN</span>
                <input
                  value={name}
                  maxLength={14}
                  onChange={(e) => setName(e.target.value.toUpperCase())}
                  className="w-40 bg-transparent py-3 font-display text-lg tracking-wide text-gold outline-none placeholder:text-white/25"
                  placeholder="YOU"
                />
              </div>
              <button
                onClick={() => onPlay(name)}
                className="group relative overflow-hidden bg-ember px-8 py-4 font-display text-xl tracking-wide text-ink-900 clip-btn transition-transform duration-150 hover:scale-[1.03] active:scale-95"
              >
                <span className="absolute inset-y-0 -left-1/3 w-1/3 skew-x-[-20deg] bg-white/40 anim-sweep" />
                SOLO MATCH →
              </button>
              <button
                onClick={() => onMultiplayer(name)}
                className="border border-aqua/55 bg-aqua/10 px-7 py-4 font-display text-lg tracking-wide text-aqua clip-btn transition hover:bg-aqua/20 active:scale-95"
              >
                ONLINE QUEUE ◉
              </button>
            </div>

            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 font-mono text-[10px] tracking-[0.2em] text-white/35">
              <span>· VOTE ON MAP + MODE</span>
              <span>· 60s PER ROUND</span>
              <span>· DESTRUCTIBLE COVER</span>
              <span>· HIDDEN BOT SKILL TIERS</span>
            </div>
          </div>

          {/* field manual */}
          <div className="anim-rise border border-white/12 bg-ink-800/88 clip-panel [animation-delay:120ms]">
            <div className="flex border-b border-white/10">
              {["MODES", "ARENAS", "FIRING"].map((t, i) => (
                <button
                  key={t}
                  onClick={() => setTab(i)}
                  className={`flex-1 py-3 font-mono text-[11px] tracking-[0.24em] transition ${
                    tab === i ? "bg-white/8 text-gold" : "text-white/40 hover:text-white/70"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="scrollbar-thin h-[330px] overflow-y-auto p-4">
              {tab === 0 && (
                <div className="space-y-2.5">
                  {MODES.map((m) => (
                    <div key={m.id} className="group border-l-2 bg-white/[0.03] p-3 transition hover:bg-white/[0.07]" style={{ borderColor: m.accent }}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display text-base tracking-wide" style={{ color: m.accent }}>{m.name}</span>
                        <span className="font-mono text-[9px] tracking-[0.2em] text-white/35">{m.tag}</span>
                      </div>
                      <p className="mt-1 text-[12.5px] leading-snug text-white/55">{m.desc}</p>
                      <ul className="mt-2 hidden space-y-1 group-hover:block">
                        {m.rules.map((r) => (
                          <li key={r} className="font-mono text-[10px] tracking-wide text-white/40">▸ {r}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
              {tab === 1 && (
                <div className="space-y-2.5">
                  {MAPS.map((m) => (
                    <div key={m.id} className="border-l-2 border-cobalt bg-white/[0.03] p-3">
                      <div className="flex items-baseline justify-between">
                        <span className="font-display text-base tracking-wide text-paper">{m.name}</span>
                        <span className="font-mono text-[9px] tracking-[0.2em] text-white/30">{m.tag}</span>
                      </div>
                      <p className="mt-1 text-[12.5px] leading-snug text-white/55">{m.desc}</p>
                    </div>
                  ))}
                </div>
              )}
              {tab === 2 && (
                <div className="space-y-3">
                  <div className="border border-white/10 bg-ink-900/60 p-3">
                    <div className="font-mono text-[10px] tracking-[0.22em] text-aqua">LOCAL ORIGIN · ANCHORED</div>
                    <p className="mt-1 text-[12.5px] leading-snug text-white/55">
                      Your body never moves. It is always <span className="font-mono text-gold">(0,0)</span>. Hover to read
                      any coordinate relative to you, click to pin a marker, then build an equation that curves through it.
                    </p>
                  </div>
                  <div className="border border-white/10 bg-ink-900/60 p-3">
                    <div className="font-mono text-[10px] tracking-[0.22em] text-aqua">CAMERA</div>
                    <p className="mt-1 text-[12.5px] leading-snug text-white/55">
                      Scroll to zoom, drag to pan, <span className="font-mono text-white/80">0</span> frames the entire
                      68 × 42 plane, <span className="font-mono text-white/80">F</span> snaps back to your origin.
                      Arrows pan, <span className="font-mono text-white/80">+/−</span> step the zoom.
                    </p>
                  </div>
                  <div className="border border-white/10 bg-ink-900/60 p-3">
                    <div className="font-mono text-[10px] tracking-[0.22em] text-aqua">THE BUZZER</div>
                    <p className="mt-1 text-[12.5px] leading-snug text-white/55">
                      Lock in to claim a queue position — first locked fires first. If 0:00 lands with anything in the
                      box, it launches exactly as written, from the back of the queue.
                    </p>
                  </div>
                  <div className="border border-white/10 bg-ink-900/60 p-3">
                    <div className="font-mono text-[10px] tracking-[0.22em] text-aqua">SHIFTS ARE STRIPPED</div>
                    <p className="mt-1 text-[12.5px] leading-snug text-white/55">
                      <span className="font-mono text-white/80">y = x + 3</span> becomes{" "}
                      <span className="font-mono text-lime">y = x</span>. Translations can never move a graph off your
                      body — every attack leaves from where you stand.
                    </p>
                  </div>
                  <div className="border border-white/10 bg-ink-900/60 p-3">
                    <div className="font-mono text-[10px] tracking-[0.22em] text-aqua">SIDE TOGGLE</div>
                    <p className="mt-1 text-[12.5px] leading-snug text-white/55">
                      Each function has two halves. The toggle between the input and the lock button chooses which side of
                      your origin the graph projects from.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    {EXAMPLES.map((e) => (
                      <div key={e.eq} className="flex items-center gap-3 border border-white/8 bg-white/[0.03] px-3 py-2">
                        <span className="font-mono text-[12px] text-gold">{e.eq}</span>
                        <span className="font-mono text-[10px] tracking-wide text-white/35">{e.note}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.22em] text-white/25">
          <span>HIT DETECTION IS GEOMETRIC — A GRAPH MUST GENUINELY CROSS A BODY</span>
          <span className="hidden md:inline">GRAPHS PUNCH THROUGH PLAYERS · COVER STOPS THEM</span>
        </div>
      </div>
    </div>
  );
}
