import type { Snap } from "@/game/engine";

interface Props {
  snap: Snap;
  onSpectate: (id: number) => void;
  onQuit: () => void;
  muted: boolean;
  onToggleMute: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onFollow: () => void;
}

function CamBtn({ label, onClick, title, wide }: { label: string; onClick: () => void; title: string; wide?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`${wide ? "flex-1" : "w-8"} border border-white/16 bg-white/[0.05] py-1.5 font-mono text-[12px] leading-none text-white/70 transition hover:-translate-y-px hover:border-aqua/70 hover:bg-aqua/15 hover:text-aqua active:translate-y-0`}
    >
      {label}
    </button>
  );
}

const KIND_COLOR: Record<string, string> = {
  info: "#17c3e8",
  kill: "#ff2e63",
  bad: "#ff7a1a",
  good: "#93e02f",
  round: "#ffd23f",
};

export default function Hud({ snap, onSpectate, onQuit, muted, onToggleMute, onZoomIn, onZoomOut, onFit, onFollow }: Props) {
  const inMatch = ["setup", "resolve", "gameover"].includes(snap.phase);
  if (!inMatch) return null;
  const resolving = snap.phase === "resolve";
  const you = snap.human;
  const order = [...snap.players].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    if (a.locked !== b.locked) return a.locked ? -1 : 1;
    if (a.lockOrder > 0 && b.lockOrder > 0) return a.lockOrder - b.lockOrder;
    return b.kills - a.kills || a.id - b.id;
  });

  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      {/* ── top bar ── */}
      <div className="pointer-events-auto flex items-stretch justify-between gap-1 border-b border-white/12 bg-ink-900/88 px-2 py-2 backdrop-blur-[2px] sm:gap-3 md:px-5">
        <div className="flex items-center gap-3">
          <div className="border-l-2 pl-2.5" style={{ borderColor: snap.mode.accent }}>
            <div className="max-w-20 truncate font-display text-[15px] leading-none tracking-wide text-paper md:max-w-none">{snap.mode.name}</div>
            <div className="mt-1 max-w-20 truncate font-mono text-[9px] tracking-[0.2em] text-white/35 md:max-w-none">{snap.mapName}</div>
          </div>
          <div className="hidden items-center gap-1.5 sm:flex">
            {snap.modeId === "roulette" && (
              <span className="border border-gold/50 bg-gold/12 px-2 py-1 font-mono text-[9.5px] tracking-[0.16em] text-gold">
                LINEAR + {snap.rouletteLabel}
              </span>
            )}
            {snap.modeId === "hardcore" && (
              <span className="border border-rose/50 bg-rose/12 px-2 py-1 font-mono text-[9.5px] tracking-[0.16em] text-rose">
                NO PREVIEW
              </span>
            )}
            {snap.modeId === "knockout" && (
              <span className="border border-ember/50 bg-ember/12 px-2 py-1 font-mono text-[9.5px] tracking-[0.16em] text-ember">
                SIMULTANEOUS
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center justify-center px-2">
          <div className="flex items-baseline gap-1.5 md:gap-2.5">
            <span className="font-mono text-[10px] tracking-[0.24em] text-white/40">
              ROUND {snap.round}
              /{snap.maxRounds}
            </span>
            {resolving ? (
              <span className="font-display text-2xl leading-none tracking-wide text-ember">
                {snap.modeId === "knockout" ? `${snap.beamCount} IN FLIGHT` : `SHOT ${Math.min(snap.resolveIdx + 1, snap.resolveLen)}/${snap.resolveLen}`}
              </span>
            ) : (
              <span className={`font-display text-3xl leading-none tabular-nums ${snap.roundTime <= 10 ? "text-rose anim-blink" : "text-paper"}`}>
                {Math.floor(snap.roundTime / 60)}:{String(Math.floor(snap.roundTime % 60)).padStart(2, "0")}
              </span>
            )}
          </div>
          <div className="mt-1 h-1 w-28 bg-white/12 md:w-64">
            <div
              className="h-full transition-[width] duration-200 ease-linear"
              style={{
                width: `${resolving ? 100 : (snap.roundTime / 60) * 100}%`,
                background: resolving ? snap.mode.accent : snap.roundTime <= 10 ? "#ff2e63" : "#ffd23f",
              }}
            />
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          <div className="text-right">
            <div className="font-display text-xl leading-none text-paper">
              {snap.alive}
              <span className="text-white/30">/{snap.total}</span>
            </div>
            <div className="hidden font-mono text-[9px] tracking-[0.2em] text-white/35 sm:block">STANDING</div>
          </div>
          <button
            onClick={onToggleMute}
            aria-label={muted ? "Enable sound" : "Mute sound"}
            className="border border-white/14 bg-white/[0.04] px-2.5 py-2 font-mono text-[10px] tracking-[0.16em] text-white/55 transition hover:border-gold/60 hover:text-gold"
          >
            <span className="hidden sm:inline">{muted ? "SOUND OFF" : "SOUND ON"}</span>
            <svg className="h-3 w-3 sm:hidden" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M3 7h3l4-4v14l-4-4H3z" />
              {muted ? <path d="m13 7 5 6m0-6-5 6" /> : <path d="M13 6c3 2 3 6 0 8" />}
            </svg>
          </button>
          <button
            onClick={onQuit}
            className="border border-white/14 bg-white/[0.04] px-2.5 py-2 font-mono text-[10px] tracking-[0.16em] text-white/55 transition hover:border-rose/60 hover:text-rose"
          >
            EXIT
          </button>
        </div>
      </div>

      {/* ── shot banner ── */}
      {resolving && snap.modeId !== "knockout" && snap.banner && (
        <div key={`${snap.resolveIdx}-${snap.banner.name}`} className="anim-pop pointer-events-none mt-3 flex justify-center">
          <div
            className="border-y-2 bg-ink-900/90 px-6 py-2 text-center"
            style={{ borderColor: snap.banner.tag === "UNDEFINED" ? "#ff2e63" : snap.banner.color }}
          >
            <div className="font-mono text-[10px] tracking-[0.3em] text-white/45">
              {snap.banner.tag === "UNDEFINED" ? "GRAPH FAILED" : `${snap.banner.name.toUpperCase()} FIRES · ${snap.banner.tag}`}
            </div>
            {snap.banner.tag === "UNDEFINED" ? (
              <div className="font-display text-3xl tracking-[0.16em] text-rose anim-shake">UNDEFINED</div>
            ) : (
              <div className="font-mono text-2xl tracking-wide text-paper">{snap.banner.eq}</div>
            )}
          </div>
        </div>
      )}

      {/* ── roster ── */}
      <div className="pointer-events-auto absolute left-3 top-[74px] hidden w-[212px] lg:left-5 lg:block">
        <div className="mb-1 flex items-center justify-between font-mono text-[9px] tracking-[0.24em] text-white/30">
          <span>ROSTER</span>
          {!you?.alive && <span className="text-aqua">CLICK TO FOLLOW</span>}
        </div>
        <div className="space-y-1">
          {order.map((p) => {
            const isView = snap.viewer?.id === p.id;
            return (
              <button
                key={p.id}
                onClick={() => !you?.alive && p.alive && onSpectate(p.id)}
                className={`flex w-full items-center gap-2 border-l-[3px] bg-ink-900/78 px-2 py-1.5 text-left transition
                  ${!p.alive ? "opacity-40" : "hover:bg-ink-800"} ${isView ? "ring-1 ring-inset ring-white/35" : ""}`}
                style={{ borderColor: p.color }}
              >
                <span className="relative flex h-4 w-4 shrink-0 items-center justify-center rounded-full" style={{ background: p.alive ? p.color : "#333" }}>
                  {!p.alive && <span className="font-mono text-[9px] text-white/70">✕</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate font-ui text-[12.5px] font-semibold leading-tight ${p.isLocal ? "text-gold" : "text-paper"}`}>
                    {p.name}
                    {p.isLocal && !p.alive ? " (YOU)" : ""}
                  </span>
                  <span className="block truncate font-mono text-[9px] tracking-[0.1em] text-white/35">
                    {!p.alive
                      ? p.disconnected ? "DISCONNECTED · ELIMINATED" : "ELIMINATED"
                      : p.locked
                        ? snap.modeId === "knockout" ? "ARMED" : `LOCKED #${p.lockOrder}`
                        : p.skipped
                          ? "SKIPPED"
                          : snap.phase === "setup" ? "COMPOSING…" : "READY"}
                  </span>
                </span>
                <span className="font-display text-[13px] leading-none text-white/70">{p.kills}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── KILLFEED ── */}
      <div className="absolute right-5 top-[74px] hidden w-[318px] flex-col items-end gap-1.5 lg:flex">
        {snap.kills.map((k) => (
          <div
            key={k.id}
            className="anim-slide relative w-full overflow-hidden border-y border-r border-white/10 bg-ink-900/92 py-1.5 pl-2.5 pr-2"
            style={{ boxShadow: `inset 3px 0 0 ${k.killerColor}, inset -3px 0 0 ${k.victimColor}` }}
          >
            <div className="flex items-center gap-1.5">
              <span className="truncate font-ui text-[12.5px] font-bold tracking-wide" style={{ color: k.killerColor }}>
                {k.killer}
              </span>
              <svg viewBox="0 0 24 12" className="h-2.5 w-6 shrink-0" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="1.6">
                <path d="M0 9 C6 9 6 3 12 3 S18 9 22 9" />
                <path d="M19 6.4 22.4 9 19 11.6" strokeLinecap="round" />
              </svg>
              <span className="truncate font-ui text-[12.5px] font-bold tracking-wide line-through opacity-70" style={{ color: k.victimColor }}>
                {k.victim}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate border border-white/12 bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink-900">
                {k.eq}
              </span>
              <span className="shrink-0 font-mono text-[8.5px] tracking-[0.14em] text-white/30">R{k.round}</span>
            </div>
          </div>
        ))}

        {snap.notifs.filter((n) => n.kind !== "kill").slice(0, 4).map((n) => (
          <div
            key={n.id}
            className="anim-slide w-full border-r-[3px] bg-ink-900/78 px-3 py-1"
            style={{ borderColor: KIND_COLOR[n.kind] ?? "#17c3e8" }}
          >
            <div className="font-ui text-[11.5px] font-semibold leading-tight tracking-wide text-paper">{n.text}</div>
            {n.sub && <div className="truncate font-mono text-[9px] tracking-[0.08em] text-white/38">{n.sub}</div>}
          </div>
        ))}
      </div>

      {/* ── elimination card ── */}
      {snap.killCard && (
        <div
          className="absolute left-1/2 top-[23%] w-[min(92vw,720px)] -translate-x-1/2"
          style={{ opacity: Math.min(1, snap.killCardT / 0.55) }}
        >
          <div
            className="anim-stamp relative overflow-hidden border-y-2 bg-ink-900/92 px-5 py-3 text-center"
            style={{ borderColor: snap.killCard.killerColor, boxShadow: `0 0 60px ${snap.killCard.killerColor}44` }}
          >
            <div className="absolute inset-y-0 -left-1/4 w-1/4 skew-x-[-18deg] bg-white/10 anim-sweep" />
            <div className="font-mono text-[10px] tracking-[0.52em] text-rose">
              {snap.killCard.kind === "graph" ? "ELIMINATION" : "RING OUT"}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <span className="font-display text-[clamp(1.1rem,3.4vw,2rem)] leading-none" style={{ color: snap.killCard.killerColor }}>
                {snap.killCard.killer}
              </span>
              <span className="font-mono text-lg text-white/40">──⟶</span>
              <span className="border border-white/20 bg-paper px-2.5 py-1 font-mono text-[clamp(0.85rem,2.4vw,1.15rem)] text-ink-900">
                {snap.killCard.eq}
              </span>
              <span className="font-mono text-lg text-white/40">──⟶</span>
              <span className="font-display text-[clamp(1.1rem,3.4vw,2rem)] leading-none line-through opacity-80" style={{ color: snap.killCard.victimColor }}>
                {snap.killCard.victim}
              </span>
            </div>
            <div className="mt-1 font-mono text-[9.5px] tracking-[0.3em] text-white/35">
              {snap.killCard.family} · ROUND {snap.killCard.round}
            </div>
          </div>
        </div>
      )}

      {/* ── coordinate inspector ── */}
      <div style={{ bottom: "calc(var(--console-height, 224px) + 12px)" }} className="pointer-events-auto absolute left-3 hidden w-[212px] border border-white/12 bg-ink-900/85 p-2.5 lg:block lg:left-5">
        <div className="font-mono text-[9px] tracking-[0.24em] text-white/30">
          {you?.alive ? "LOCAL COORDINATES" : `SPECTATING · ${snap.viewer?.name ?? "—"}`}
        </div>
        <div className="mt-1 flex items-end gap-2">
          <div className="font-mono text-[22px] leading-none text-gold tabular-nums">
            ({snap.cursor.lx.toFixed(2)}, {snap.cursor.ly.toFixed(2)})
          </div>
        </div>
        <div className="mt-1 font-mono text-[9.5px] tracking-[0.1em] text-white/32">
          CURSOR · WORLD {snap.cursor.wx.toFixed(1)}, {snap.cursor.wy.toFixed(1)}
        </div>
        <div className="mt-1 border-t border-white/10 pt-1 font-mono text-[9.5px] tracking-[0.1em] text-lime">
          YOU ARE AT (0, 0){snap.human?.local ? ` · Δ ${snap.human.local.x.toFixed(1)}, ${snap.human.local.y.toFixed(1)}` : ""}
        </div>
        <div className="mt-1 flex items-center justify-between font-mono text-[9px] tracking-[0.14em] text-white/28">
          <span>CLICK MAP TO PIN · {snap.markers.length}/4</span>
        </div>
        {snap.markers.length > 0 && (
          <div className="mt-1 space-y-0.5">
            {snap.markers.map((m, i) => {
              const v = snap.viewer;
              return (
                <div key={i} className="font-mono text-[10px] text-aqua">
                  ◇ ({v ? (m.x - v.x).toFixed(1) : "0"}, {v ? (m.y - v.y).toFixed(1) : "0"})
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── spectating ribbon ── */}
      {!you?.alive && snap.phase !== "gameover" && (
        <div className="absolute left-1/2 top-[74px] -translate-x-1/2 border border-rose/45 bg-rose/12 px-4 py-1.5">
          <span className="font-mono text-[10.5px] tracking-[0.28em] text-rose anim-blink">◉ SPECTATOR VIEW</span>
        </div>
      )}

      {!you?.alive && snap.alive > 0 && (
        <select
          aria-label="Spectated player"
          value={snap.viewer?.id ?? ""}
          onChange={(event) => onSpectate(Number(event.target.value))}
          className="pointer-events-auto absolute left-3 top-[110px] max-w-44 border border-white/20 bg-ink-900 p-2 font-mono text-xs lg:hidden"
        >
          {snap.players.filter((p) => p.alive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}

      {/* ── camera console ── */}
      <div style={{ bottom: "calc(var(--console-height, 224px) + 12px)" }} className="pointer-events-auto absolute right-3 w-[164px] border border-white/12 bg-ink-900/88 p-2 lg:right-5 lg:w-[196px] lg:p-2.5">
        <div className="hidden items-center justify-between font-mono text-[9px] tracking-[0.22em] text-white/30 lg:flex">
          <span>CAMERA</span>
          <span className={snap.freeCam ? "text-ember" : "text-lime"}>
            {snap.freeCam ? "MANUAL" : "AUTO"}
          </span>
        </div>
        <div className="flex gap-1 lg:mt-1.5">
          <CamBtn label="−" title="zoom out  [ − ]" onClick={onZoomOut} />
          <CamBtn label="+" title="zoom in  [ + ]" onClick={onZoomIn} />
          <CamBtn label="FIT" wide title="see the entire map  [ 0 ]" onClick={onFit} />
          <CamBtn label="◎" title="follow me  [ F ]" onClick={onFollow} />
        </div>
        <div className="mt-1.5 hidden h-1 w-full bg-white/10 lg:block">
          <div
            className="h-full bg-aqua transition-[width] duration-100"
            style={{ width: `${Math.max(4, Math.min(100, (snap.zoom / 82) * 100))}%` }}
          />
        </div>
        <div className="mt-1 hidden font-mono text-[8.5px] leading-tight tracking-[0.14em] text-white/28 lg:block">
          ZOOM {snap.zoomPct}% · SCROLL = ZOOM · DRAG = PAN
          <br />ARROWS PAN · CLICK PINS A COORDINATE
        </div>
        {snap.modeId === "knockout" && (
          <div className="mt-1.5 border-t border-white/10 pt-1.5 font-mono text-[9px] tracking-[0.14em] text-ember">
            ANCHORED · RING OUT AT THE ARENA EDGE
          </div>
        )}
      </div>
    </div>
  );
}
