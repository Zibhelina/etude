// Shared controls for the three independent canvas games.
const styles = `
.game-board { --metal:#ffe1a0; --panel:#111a25; color:#f6f2e7; background:var(--panel); font:500 13px/1.45 Inter,system-ui,sans-serif; border-radius:18px; overflow:hidden; box-shadow:0 0 0 1px #85898c47,0 10px 32px -12px #0005; container-type:inline-size }
.game-board[data-gm-mst] { --panel:#123e42; --metal:#ffe7ae }
.game-board[data-gm-gl] { --panel:#141e34; --metal:#f9d79e }
.game-board header,.game-board footer,.game-levels,.game-tools,.game-stats,.game-board button,.game-win,.game-spark { display:flex; align-items:center }
.game-board header,.game-board footer { padding:8px 16px; gap:10px; justify-content:space-between; position:relative; z-index:1 }
.game-board header { min-height:54px; border-bottom:1px solid #ffffff21 }
.game-board h3 { font:600 17px/1.3 Georgia,serif; color:inherit; margin:0; white-space:nowrap; letter-spacing:0 }
.game-board button { cursor:pointer; justify-content:center; color:inherit; font:inherit; min-width:34px; min-height:34px; padding:0; border:none; border-radius:50%; background:transparent; transition:color .2s,background .2s,transform .2s }
.game-board button:active { transform:scale(.92) }
.game-board button:hover:not(:disabled,.gm-gl-handle) { background:#fff2 }
.game-board button:disabled { opacity:.4; cursor:default }
.game-board button:focus-visible { outline:2px solid var(--metal); outline-offset:1px }
.game-board .game-levels button { font:500 13px Georgia,serif; color:#fffc }
.game-board .game-levels button[data-active=true] { background:#ffffff1c; color:var(--metal); box-shadow:inset 0 0 0 1px #ffecad70 }
.game-levels button[data-solved=true] { text-decoration:underline; text-underline-offset:4px }
.game-stats { margin-left:auto; gap:16px; font:500 12px "JetBrains Mono",monospace; color:#dfece8; font-variant-numeric:tabular-nums }
.game-stats b { color:var(--metal); font-weight:600 }
.game-stats [data-state=over] b { color:#ffac9a }
.game-stats [data-state=optimal] b,.game-stats [data-state=lit] b,.game-stats [data-state=ready] b { color:#9af4cd }
.game-tools svg { width:16px; height:16px }
.game-board footer { color:#e5eeea; min-height:48px; font-size:12px; line-height:1.4; border-top:1px solid #ffffff21 }
.game-board footer > :last-child { color:var(--metal); white-space:nowrap }
.game-board [data-action=launch],.game-board [data-action=next] { color:var(--panel); background:var(--metal); font-weight:630; border-radius:24px; min-height:36px; padding:0 16px; gap:6px; white-space:nowrap }
.game-board [data-action=launch][data-ready=true] { background:#94f2d8 }
.game-board [data-action=launch]:hover:not(:disabled),.game-board [data-action=next]:hover:not(:disabled) { background:white }
.game-field { position:relative; width:100%; height:clamp(320px,58cqw,490px); isolation:isolate }
.game-field canvas,.game-field [data-el=handles] { display:block; position:absolute; inset:0; width:100%; height:100%; touch-action:none }
[data-gm-mst] .game-field canvas,[data-gm-gl] .game-field canvas { touch-action:pan-y }
.game-field [data-el=handles] { pointer-events:none }
.game-board .gm-gl-handle { position:absolute; pointer-events:auto; cursor:ns-resize; transform:translate(-50%,-50%); width:48px; height:48px; touch-action:none }
.game-board .gm-gl-handle:active { transform:translate(-50%,-50%) }
.game-spark { gap:6px }
.game-spark canvas { width:104px; height:32px }
.game-win,.game-alert { position:absolute; z-index:2; bottom:14px; left:50%; width:max-content; max-width:94%; border-radius:12px; color:#fff; background:color-mix(in srgb,var(--panel) 95%,transparent); border:1px solid #ffffff47; padding:10px 16px; box-shadow:0 4px 24px #0003; transform:translate(-50%,10px); opacity:0; visibility:hidden; transition:transform .35s,opacity .25s; gap:16px; font-size:12px }
.game-alert { pointer-events:none; background:#652038f5 }
.game-win strong { display:block; color:var(--metal); font-weight:620 }
.game-win[data-visible=true],.game-alert[data-visible=true] { transform:translate(-50%,0); opacity:1; visibility:visible }
.game-win[data-visible=true] { transition-delay:.4s }
.game-alert[data-visible=true] + .game-win { visibility:hidden; opacity:0; transition:none }
@container (max-width:620px) {
  .game-board header { padding:4px 10px; flex-wrap:wrap; gap:0 6px }
  .game-board h3 { font-size:15px }
  .game-board button { min-width:38px; min-height:40px }
  .game-stats { order:4; width:100%; margin:0; border-top:1px solid #ffffff16; padding:4px 3px; justify-content:space-between; font-size:11px }
  .game-board footer { padding:8px 12px; font-size:11.5px; gap:6px }
  .game-board footer [data-el=angle-pill] { font-size:11px }
  .game-board .game-levels button { min-width:28px; min-height:32px }
  .game-tools { margin-left:auto }
  .game-win { gap:8px; font-size:11px }
  .game-board:has([data-visible=true]) footer { visibility:hidden }
  .game-board .game-win,.game-board .game-alert { bottom:auto; top:100%; width:100%; max-width:none; border-radius:0; padding:6px 12px; border:0; min-height:48px; justify-content:space-between }
  .game-board:has(.game-win[data-visible=true]) footer { min-height:72px }
  .game-board:has(.game-alert[data-visible=true]) footer { min-height:60px }
  .game-spark canvas { width:70px }
  .game-field { height:clamp(300px,86cqw,355px) }
  .game-board[data-gm-mst] header h3 { max-width:38%; white-space:normal }
  .game-board[data-gm-mst] footer { flex-wrap:wrap }
  .game-board [data-action=launch] { min-height:34px }
}
@container (max-width:390px) {
  .game-board h3 { font-size:14px; white-space:normal; flex:1 }
  .game-tools button { min-width:33px }
}
@media (prefers-reduced-motion:reduce) { .game-board * { transition:none!important } }
`;

export function board(container, kind, levels, pt, labels, stats, footer) {
  if (!document.getElementById("game-controls")) {
    const style = document.createElement("style");
    style.id = "game-controls";
    style.textContent = styles;
    document.head.appendChild(style);
  }
  const icon = (name, d) =>
    `<svg data-el="${name}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" ${
      name === "vol-off" ? 'style="display:none"' : ""
    }><path d="${d}"/></svg>`;
  const action = (name, content) =>
    `<button type="button" data-action="${name}" aria-label="${labels[name]}" title="${labels[name]}">${content}</button>`;
  container.innerHTML = `<div class="game-board" data-gm-${kind}>
    <header>
      <h3 data-el="title"></h3>
      <div class="game-levels" role="group" aria-label="${pt ? "Nível" : "Level"}">
        ${levels
          .map(
            (level, i) =>
              `<button type="button" data-lv="${i}" aria-label="${pt ? level.titlePt : level.titleEn}">${level.numeral}</button>`
          )
          .join("")}
      </div>
      <div class="game-stats">${stats}</div>
      <div class="game-tools">
        ${kind === "mst" ? action("undo", icon("undo", "M9 14 4 9l5-5M20 20v-7a4 4 0 0 0-4-4H4")) : ""}
        ${action("reset", icon("reset", "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"))}
        ${action(
          "mute",
          icon("vol-on", "M11 5 6 9H2v6h4l5 4zM15 9q3 3 0 6M18 6q6 6 0 12") + icon("vol-off", "M11 5 6 9H2v6h4l5 4zM22 9l-6 6m0-6 6 6")
        )}
      </div>
    </header>
    <div class="game-field" data-el="stage">
      <canvas class="gm-${kind}-canvas" data-el="main-canvas" aria-label="${labels.hint ?? labels.hintTap}"></canvas>
      ${kind === "gl" ? '<div data-el="handles"></div>' : ""}
      <div class="game-alert" data-el="${kind === "mst" ? "banner" : "toast"}" role="status"><span data-el="banner-text"></span></div>
      <div class="game-win" data-el="victory" role="status">
        <div><strong data-el="stamp-title">${labels.solvedTitle ?? ""}</strong><span data-el="${
    kind === "mst" ? "stamp-sub" : "vic-sub"
  }"></span></div>
        <button type="button" data-action="next"></button>
      </div>
    </div>
    <footer>${footer}</footer>
  </div>`;
  return container.firstElementChild;
}
