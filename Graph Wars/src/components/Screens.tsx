import type { Snap } from "@/game/engine";
import { MAPS } from "@/game/core";

interface Props {
  snap: Snap;
  onSkip: () => void;
  onRematch: () => void;
  onMenu: () => void;
}

export function IntroOverlay({ snap, onSkip }: { snap: Snap; onSkip: () => void }) {
  const t = snap.introT;
  const map = MAPS.find((m) => m.id === snap.mapId)!;
  return (
    <div className="pointer-events-auto absolute inset-0 z-30 overflow-hidden">
      <div className="absolute inset-0 bg-ink-900/45" />
      {t < 2.4 && (
        <div key="map" className="anim-pop absolute inset-x-0 top-1/2 -translate-y-1/2 text-center">
          <div className="font-mono text-[11px] tracking-[0.5em] text-aqua">{map.tag}</div>
          <h2 className="mt-2 font-display text-[clamp(2.6rem,9vw,7rem)] leading-[0.86] tracking-[-0.02em] text-paper text-outline">
            {map.name}
          </h2>
          <div className="mx-auto mt-4 h-[3px] w-40 bg-ember" />
          <p className="mt-3 font-mono text-[11px] tracking-[0.22em] text-white/45">{map.desc.toUpperCase()}</p>
        </div>
      )}
      {t >= 2.4 && t < 4.8 && (
        <div key="mode" className="anim-pop absolute inset-x-0 top-1/2 -translate-y-1/2 text-center">
          <div className="font-mono text-[11px] tracking-[0.5em]" style={{ color: snap.mode.accent }}>RULES OF ENGAGEMENT</div>
          <h2 className="mt-2 font-display text-[clamp(2.6rem,9vw,7rem)] leading-[0.86] tracking-[-0.02em] text-outline" style={{ color: snap.mode.accent }}>
            {snap.mode.name}
          </h2>
          <div className="mx-auto mt-5 flex max-w-2xl flex-wrap justify-center gap-2">
            {snap.mode.rules.map((r, i) => (
              <span key={r} className="anim-rise border border-white/15 bg-ink-900/80 px-3 py-1.5 font-mono text-[10.5px] tracking-[0.14em] text-white/65"
                style={{ animationDelay: `${i * 90}ms` }}>
                {r.toUpperCase()}
              </span>
            ))}
          </div>
        </div>
      )}
      {t >= 4.8 && (
        <div key="roster" className="anim-pop absolute inset-x-0 top-1/2 -translate-y-1/2 px-6 text-center">
          <div className="font-mono text-[11px] tracking-[0.5em] text-gold">{snap.total} COMBATANTS · ONE SURVIVOR</div>
          <div className="mx-auto mt-4 flex max-w-3xl flex-wrap justify-center gap-2">
            {snap.players.map((p, i) => (
              <span
                key={p.id}
                className="anim-rise flex items-center gap-2 border bg-ink-900/85 px-3 py-1.5"
                style={{ borderColor: p.isLocal ? p.color : "rgba(255,255,255,0.14)", animationDelay: `${i * 55}ms` }}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
                <span className={`font-ui text-[13px] font-semibold tracking-wide ${p.isLocal ? "text-gold" : "text-paper"}`}>{p.name}</span>
                <span className="font-mono text-[9px] tracking-[0.14em] text-white/28">HIDDEN SKILL</span>
              </span>
            ))}
          </div>
          <h2 className="mt-6 font-display text-[clamp(2rem,6vw,4rem)] leading-none tracking-tight text-paper text-outline">MATCH START</h2>
        </div>
      )}
      <button
        onClick={onSkip}
        className="absolute bottom-24 right-6 border border-white/20 bg-ink-900/80 px-4 py-2 font-mono text-[10.5px] tracking-[0.24em] text-white/55 transition hover:border-gold/60 hover:text-gold"
      >
        SKIP INTRO ▶
      </button>
    </div>
  );
}

export function WinnerOverlay({ snap, onRematch, onMenu }: Props) {
  const w = snap.players.find((p) => p.id === snap.winner);
  const standings = [...snap.players].sort((a, b) => {
    if (a.id === snap.winner) return -1;
    if (b.id === snap.winner) return 1;
    return (b.alive ? 1 : 0) - (a.alive ? 1 : 0)
      || b.kills - a.kills || b.hits - a.hits || a.id - b.id;
  });
  const localRank = standings.findIndex((p) => p.isLocal) + 1;
  const localWon = w?.isLocal;
  if (!w) return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-ink-900/80 px-5 backdrop-blur-sm">
      <section className="w-full max-w-xl border border-white/15 bg-ink-800 p-7 clip-panel">
        <p className="font-mono text-xs tracking-[0.25em] text-aqua">{snap.mode.name} / {snap.mapName}</p>
        <h2 className="mt-4 font-display text-5xl text-gold">MATCH DRAW</h2>
        <p className="mt-3 font-mono text-xs text-white/60">{snap.resultReason}</p>
        <div className="mt-6 divide-y divide-white/10">
          {standings.map((p) => (
            <div key={p.id} className="flex justify-between gap-3 py-2 font-mono text-xs">
              <span style={{ color: p.color }}>{p.name}</span>
              <span className="text-white/55">{p.kills} ELIMINATIONS / {p.hits} HITS</span>
            </div>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <button onClick={onRematch} className="bg-gold px-5 py-3 font-display text-ink-900 clip-btn">REMATCH</button>
          <button onClick={onMenu} className="border border-white/20 px-5 py-3 font-mono text-xs">MAIN MENU</button>
        </div>
      </section>
    </div>
  );

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink-900/72 px-4 backdrop-blur-[3px]">
      <div className="anim-pop w-full max-w-4xl border border-white/14 bg-ink-800/95 clip-panel">
        <div className="relative overflow-hidden border-b border-white/10 px-6 py-6" style={{ background: `linear-gradient(120deg, ${w.color}33, transparent 62%)` }}>
          <div className="absolute inset-y-0 -left-1/4 w-1/4 skew-x-[-18deg] bg-white/10 anim-sweep" />
          <div className="font-mono text-[11px] tracking-[0.5em] text-white/45">
            {snap.mapName} · {snap.mode.name} · {snap.round} ROUND{snap.round === 1 ? "" : "S"}
          </div>
          <div className="mt-2 flex items-end gap-4">
            <h2 className="font-display text-[clamp(2.4rem,8vw,5.4rem)] leading-[0.84] tracking-[-0.02em]" style={{ color: w.color }}>
              {w.name}
            </h2>
            <span className="mb-2 font-display text-2xl tracking-wide text-paper">WINS</span>
          </div>
          <p className="mt-3 font-mono text-[10px] tracking-wide text-white/50">{snap.resultReason}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Stat label="ELIMINATIONS" value={w.kills} color="#ff2e63" />
            <Stat label="GRAPHS LANDED" value={w.hits} color="#ffd23f" />
            <Stat label="SHOTS FIRED" value={w.shots} color="#17c3e8" />
            <Stat
              label="HITS PER SHOT"
              value={w.shots ? (w.hits / w.shots).toFixed(1) : "0"}
              color="#93e02f"
            />
          </div>
          <div className="mt-4 font-mono text-[11px] tracking-[0.2em]" style={{ color: localWon ? "#ffd23f" : localRank ? "#ff7a1a" : "#17c3e8" }}>
            {localWon ? "◈ VICTORY — YOUR CURVES WERE UNAVOIDABLE" : localRank ? `YOU FINISHED #${localRank} OF ${snap.total}` : "SPECTATOR · MATCH COMPLETE"}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-[1fr_220px]">
          <div>
            <div className="mb-2 font-mono text-[10px] tracking-[0.28em] text-white/32">FINAL STANDINGS</div>
            <div className="space-y-1">
              {standings.map((p, i) => (
                <div
                  key={p.id}
                  className="anim-rise flex items-center gap-3 border-l-[3px] bg-white/[0.035] px-3 py-1.5"
                  style={{ borderColor: p.color, animationDelay: `${i * 45}ms` }}
                >
                  <span className="w-5 font-display text-[15px] text-white/45">{i + 1}</span>
                  <span className={`flex-1 truncate font-ui text-[13.5px] font-semibold ${p.isLocal ? "text-gold" : "text-paper"}`}>
                    {p.name}
                  </span>
                  <span className="font-mono text-[10px] tracking-[0.14em] text-white/35">
                    {p.alive ? "STANDING" : "ELIMINATED"}
                  </span>
                  <span className="w-16 text-right font-mono text-[11px] text-white/65">
                    {p.kills}K / {p.hits}H
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col justify-between gap-3">
            <div className="border border-white/10 bg-ink-900/60 p-3">
              <div className="font-mono text-[9.5px] tracking-[0.22em] text-aqua">MATCH NOTES</div>
              <ul className="mt-2 space-y-1.5 font-mono text-[10px] leading-tight tracking-wide text-white/40">
                <li>▸ BOT SKILL IS ALWAYS HIDDEN</li>
                <li>▸ GRAPHS PASSED THROUGH BODIES</li>
                <li>▸ COVER ABSORBED A CHUNK PER HIT</li>
                <li>▸ EVERY ORIGIN WAS LOCAL</li>
              </ul>
            </div>
            <button
              onClick={onRematch}
              className="group relative overflow-hidden bg-gold px-5 py-3.5 font-display text-lg tracking-wide text-ink-900 clip-btn transition hover:brightness-110 active:scale-95"
            >
              <span className="absolute inset-y-0 -left-1/3 w-1/3 skew-x-[-20deg] bg-white/50 anim-sweep" />
              REMATCH → NEW VOTE
            </button>
            <button
              onClick={onMenu}
              className="border border-white/18 bg-white/[0.04] px-5 py-3 font-mono text-[11px] tracking-[0.24em] text-white/60 transition hover:border-white/50 hover:text-white"
            >
              MAIN MENU
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string | number; color: string }) {
  return (
    <div className="border-l-2 pl-2.5" style={{ borderColor: color }}>
      <div className="font-display text-2xl leading-none" style={{ color }}>{value}</div>
      <div className="mt-1 font-mono text-[9px] tracking-[0.2em] text-white/35">{label}</div>
    </div>
  );
}
