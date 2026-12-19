/** Styles are scoped to Manager → Relay and use the same host palette as the dock. */
export const WORKFLOW_CSS = `
.dsr-wf, .dsr-wf-switch {
  --wf-ink: color-mix(in srgb, var(--dsr-accent) 76%, var(--dsr-text));
  --wf-tint: color-mix(in srgb, var(--dsr-accent) 8%, var(--dsr-bg));
  --wf-focus: color-mix(in srgb, var(--dsr-accent) 48%, var(--dsr-line));
  --wf-button: var(--dsw-alias-button-primary-fill, var(--dsr-text));
  --wf-next: color-mix(in srgb, var(--dsr-secondary) 80%, var(--dsr-bg));
  --wf-condition: color-mix(in srgb, var(--dsr-green) 72%, var(--dsr-text));
  --wf-loop: color-mix(in srgb, #9568e9 70%, var(--dsr-text));
  --wf-selected: var(--dsr-accent);
  font: var(--dsw-font-xxs-12); color: var(--dsr-text);
}
.dsr-wf { container: relay-flow / inline-size; min-width: 0; padding: 16px clamp(10px, 2vw, 28px) 32px; }
.dsr-mrelay { container: relay-simple / inline-size; }
.dsr-mrelay .dsr-wf-switch { align-self: flex-start; }
.dsr-wf-switch {
  display: inline-flex; flex: none; flex-wrap: wrap; gap: 2px; padding: 3px;
  border: 1px solid var(--dsr-line-soft); background: var(--dsr-soft); border-radius: 11px; max-width: 100%;
}
.dsr-wf button, .dsr-wf-switch button {
  cursor: pointer; color: inherit; background: transparent; font: inherit;
  border: 0; padding: 0; margin: 0; min-width: 0; appearance: none; text-transform: none;
}
.dsr-wf :is(button, input, select, textarea, summary, [tabindex]):focus-visible, .dsr-wf-switch button:focus-visible {
  outline: 2px solid var(--dsr-focus, var(--dsr-accent)); outline-offset: 2px;
}
.dsr-wf button:disabled { opacity: .44; cursor: not-allowed; }
.dsr-wf .dsr-icon, .dsr-wf-switch .dsr-icon { flex: none; }
.dsr-wf .dsr-wf-btn, .dsr-wf-switch button {
  display: inline-flex; gap: 5px; align-items: center; justify-content: center;
  border: 1px solid var(--dsr-line); border-radius: 8px; padding: 6px 10px; min-height: 30px;
  background: var(--dsr-bg); color: var(--dsr-secondary); font-weight: 500; line-height: 16px; overflow-wrap: anywhere;
}
body[data-ds-dark-theme] .dsr-wf { color-scheme: dark; }
.dsr-wf-switch button { border-color: transparent; background: transparent; padding: 5px 12px; min-height: 28px; }
.dsr-wf .dsr-wf-btn.plain { border-color: transparent; background: transparent; }
.dsr-wf .dsr-wf-btn.is-icon { padding: 6px; width: 30px; }
.dsr-wf .dsr-wf-btn:not(:disabled):hover, .dsr-wf-switch button:hover {
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-text);
}
.dsr-wf-switch button[aria-pressed=true] {
  background: var(--dsr-bg); color: var(--wf-ink); border-color: var(--dsr-line-soft);
  box-shadow: 0 1px 3px #10182713; font-weight: 600;
}
.dsr-wf .dsr-wf-btn.primary { background: var(--wf-button); color: var(--dsr-bg); }
.dsr-wf .dsr-wf-btn.primary:not(:disabled):hover { color: var(--dsr-bg); background: var(--dsw-alias-button-primary-hover, var(--wf-button)); }
.dsr-wf .dsr-wf-btn.danger:not(:disabled):hover, .dsr-wf .dsr-wf-confirm .danger { color: var(--dsr-red); }
.dsr-wf .dsr-wf-btn.danger:not(:disabled):hover { background: color-mix(in srgb, var(--dsr-red) 8%, transparent); }
.dsr-wf .end { margin-inline-start: auto; }
.dsr-wf :is(input:not([type=checkbox]), textarea, select) {
  min-width: 0; max-width: 100%; width: 100%; margin: 0; border-radius: 7px;
  border: 1px solid var(--dsr-line); background: var(--dsw-alias-bg-base, var(--dsr-bg));
  color: var(--dsr-text); padding: 6px 8px; font: inherit; line-height: 18px;
  text-overflow: ellipsis;
}
.dsr-wf select:not(:disabled), .dsr-wf summary { cursor: pointer; }
.dsr-wf input[type=checkbox] { margin: 0; accent-color: var(--dsr-accent); }
.dsr-wf textarea { resize: vertical; min-height: 56px; }
.dsr-wf :is(input, textarea, select):disabled { opacity: 1; background: var(--dsr-soft); }
.dsr-wf :is(input:not([type=checkbox]), textarea, select):focus-visible { outline-width: 1px; outline-offset: 0; }
.dsr-wf :is(p, ol, ul) { margin: 0; }
.dsr-wf :is(ul, ol) { padding-left: 18px; line-height: 1.65; max-height: 132px; overflow-y: auto; }
.dsr-wf fieldset { border: 0; min-width: 0; padding: 0; margin: 0; }
.dsr-wf strong { color: var(--dsr-text); font-weight: 600; }
.dsr-wf-row, .dsr-wf-bar, .dsr-wf-titlebar, .dsr-wf-library, .dsr-wf-tools, .dsr-wf-metrics, .dsr-wf-confirm {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0;
}
.dsr-wf-bar { justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.dsr-wf-library { justify-content: flex-end; flex-wrap: nowrap; }
.dsr-wf .dsr-wf-library select { width: auto; max-width: 220px; }
.dsr-wf-editor { border: 1px solid var(--dsr-line); background: var(--dsr-bg); border-radius: 14px; overflow: clip; }
.dsr-wf-titlebar { padding: 12px 16px; color: var(--dsr-secondary); gap: 9px; border-bottom: 1px solid var(--dsr-line); }
.dsr-wf-titlebar input:not([type=checkbox]) {
  width: 12em; flex: 0 1 12em; border-color: transparent; padding: 4px 6px;
  margin-left: -6px; font-size: 15px; font-weight: 600; background: transparent;
}
.dsr-wf-titlebar input:not(:read-only):hover { border-color: var(--dsr-line); }
.dsr-wf-titlebar > span { font-size: 11px; }
.dsr-wf-metrics { font-size: 11px; font-variant-numeric: tabular-nums; }
.dsr-wf-metrics > span, .dsr-wf-entry, .dsr-wf-live {
  padding: 3px 7px; background: var(--dsr-soft); border-radius: 6px; color: var(--dsr-secondary); line-height: 15px;
}
.dsr-wf-entry, .dsr-wf-live { padding: 2px 6px; font-size: 11px; color: var(--wf-ink); background: var(--wf-tint); }
.dsr-wf-live { color: var(--wf-condition); background: color-mix(in srgb, var(--dsr-green) 10%, transparent); }
.dsr-wf-preview, .dsr-wf-run, .dsr-wf-confirm, .dsr-wf-editor > p {
  padding: 10px 16px; background: var(--wf-tint); border-bottom: 1px solid var(--dsr-line); overflow-wrap: anywhere;
}
.dsr-wf-run, .dsr-wf-preview { display: grid; gap: 7px; grid-template-columns: minmax(0,1fr); color: var(--dsr-secondary); }
.dsr-wf-preview .dsr-wf-row p { flex: 1 1 260px; }
.dsr-wf-preview button:not(.dsr-wf-btn) { font-size: 11px; }
.dsr-wf-preview .dsr-wf-trace { display: flex; flex-wrap: wrap; gap: 6px; max-height: 98px; overflow: auto; }
.dsr-wf-trace button { display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: var(--dsr-bg); border-radius: 6px; }
.dsr-wf-trace button:hover { color: var(--wf-ink); }
.dsr-wf-trace span, .dsr-wf-index { color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-wf-errors, .dsr-wf .dsr-wf-errors { color: var(--dsr-red); }
.dsr-wf-warnings { color: var(--dsr-amber); }
.dsr-wf-notice { color: var(--wf-ink); }
.dsr-wf-confirm .dsr-wf-btn:first-of-type { margin-inline-start: auto; }
.dsr-wf-run .dsr-wf-details summary { color: var(--dsr-secondary); }
.dsr-wf-details summary:hover { color: var(--wf-ink); }
.dsr-wf-details[open] summary { margin-bottom: 7px; }
.dsr-wf-body { display: grid; grid-template-columns: minmax(0, 1fr) clamp(300px, 27cqi, 366px); }
.dsr-wf-main { min-width: 0; display: flex; flex-direction: column; }
.dsr-wf-tools { padding: 9px 12px; border-bottom: 1px solid var(--dsr-line-soft); gap: 5px; }
.dsr-wf-area {
  flex: 1 0 auto; position: relative; display: flex; flex-direction: column; justify-content: center;
  background-color: color-mix(in srgb, var(--dsr-soft) 70%, var(--dsr-bg));
  background-image: radial-gradient(circle, color-mix(in srgb, var(--dsr-secondary) 16%, transparent) 1px, transparent 1px);
  background-size: 19px 19px;
}
.dsr-wf-canvas { flex: 1 0 auto; overflow: auto; min-height: 250px; max-height: clamp(350px, 50vh, 520px); display: flex; overscroll-behavior: contain; padding: 4px 0; }
.dsr-wf-pad { position: relative; margin: auto; flex: none; overflow: clip; }
.dsr-wf-plane { position: absolute; transform-origin: 0 0; }
.dsr-wf-lines { position: absolute; overflow: visible; pointer-events: none; }
.dsr-wf-hit { pointer-events: stroke; cursor: pointer; }
.dsr-wf .dsr-wf-path {
  position: absolute; transform: translate(-50%, -50%); border: 1px solid currentColor;
  border-radius: 9px; background: var(--dsr-bg); padding: 2px 9px; font-size: 11px; white-space: nowrap;
}
.dsr-wf .is-loop { color: var(--wf-loop); }
.dsr-wf .is-condition { color: var(--wf-condition); }
.dsr-wf .dsr-wf-path:is(:hover,[aria-pressed=true]) { color: var(--wf-ink); background: var(--wf-tint); }
.dsr-wf .dsr-wf-card {
  position: absolute; text-align: left; display: flex; flex-direction: column; justify-content: center;
  gap: 5px; padding: 11px 13px; background: var(--dsr-bg); border: 1px solid color-mix(in srgb, var(--dsr-secondary) 24%, var(--dsr-bg));
  border-radius: 13px; box-shadow: 0 4px 11px #0f172a08, 0 1px 3px #0f172a07; cursor: grab; user-select: none; touch-action: none;
}
.dsr-wf .dsr-wf-card:hover { border-color: var(--wf-focus); }
.dsr-wf .dsr-wf-card[aria-pressed=true] {
  z-index: 1; border-color: var(--dsr-accent); box-shadow: 0 0 0 3px var(--wf-focus), 0 5px 18px #0f172a0a;
}
.dsr-wf .dsr-wf-card.is-moving { z-index: 2; cursor: grabbing; }
.dsr-wf .dsr-wf-card[data-locked=true] { cursor: pointer; touch-action: auto; }
.dsr-wf .dsr-wf-card.is-live { border-color: var(--dsr-green); }
.dsr-wf-cardhead { display: flex; width: 100%; align-items: center; gap: 7px; color: var(--dsr-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.dsr-wf-cardhead > svg { margin-left: auto; color: var(--dsr-muted); }
.dsr-wf-glyph { display: grid; width: 24px; height: 24px; border-radius: 7px; place-items: center; background: var(--wf-tint); color: var(--wf-ink); }
.dsr-wf-card[data-index='1'] .dsr-wf-glyph { background: color-mix(in srgb, var(--dsr-green) 10%, transparent); color: var(--wf-condition); }
.dsr-wf-card[data-index='2'] .dsr-wf-glyph { background: color-mix(in srgb, var(--wf-loop) 10%, transparent); color: var(--wf-loop); }
.dsr-wf-card strong, .dsr-wf-summary, .dsr-wf-route span, .dsr-wf-out span, .dsr-wf-node-list button {
  min-width: 0; max-width: 100%; white-space: nowrap; text-overflow: ellipsis; overflow: hidden;
}
.dsr-wf-card strong { font-size: 14px; line-height: 20px; }
.dsr-wf-summary { color: var(--dsr-secondary); font-size: 11px; }
.dsr-wf-summary.is-empty { color: var(--dsr-amber); }
.dsr-wf-canvasbar { display: flex; gap: 4px; align-items: center; padding: 4px 12px 10px; }
.dsr-wf-zoom {
  display: flex; gap: 2px; margin-left: auto; background: var(--dsr-bg);
  border: 1px solid var(--dsr-line); border-radius: 8px; box-shadow: 0 2px 6px #0f172a08;
}
.dsr-wf-zoom .dsr-wf-btn { padding: 3px 7px; border: 0; min-height: 26px; font-size: 11px; width: auto; }
.dsr-wf-zoom .dsr-wf-btn:first-child { font-size: 16px; }
.dsr-wf-canvas-hint { font-size: 11px; color: var(--dsr-secondary); pointer-events: none; }
.dsr-wf-routes { padding: 12px 16px; border-top: 1px solid var(--dsr-line); overflow-y: auto; max-height: 230px; }
.dsr-wf-route-head { display: flex; gap: 8px; align-items: baseline; margin-bottom: 7px; }
.dsr-wf-route-head span { font-size: 11px; color: var(--dsr-secondary); }
.dsr-wf-node-list { display: none; }
.dsr-wf .dsr-wf-route, .dsr-wf .dsr-wf-out {
  display: grid; align-items: center; width: 100%; text-align: left; grid-template-columns: 26px minmax(0,1fr) 24px minmax(0,1.2fr) minmax(52px,26%) 16px;
  gap: 7px; color: var(--dsr-secondary); border-radius: 7px; padding: 8px; font-size: 12px;
}
.dsr-wf .dsr-wf-out { grid-template-columns: auto minmax(0,1fr) 16px; background: var(--dsr-soft); }
.dsr-wf .dsr-wf-route span:nth-last-child(2) { justify-self: end; font-size: 11px; }
.dsr-wf .dsr-wf-route:hover, .dsr-wf .dsr-wf-out:hover { background: var(--dsr-soft); }
.dsr-wf .dsr-wf-route[aria-pressed=true] { color: var(--wf-ink); background: var(--wf-tint); }
.dsr-wf-inspector {
  display: flex; flex-direction: column; min-width: 0; gap: 12px;
  padding: 14px 16px; border-left: 1px solid var(--dsr-line);
}
.dsr-wf-inspector fieldset, .dsr-wf-field, .dsr-wf-stack { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.dsr-wf-inspector fieldset { gap: 12px; }
.dsr-wf-inspector .dsr-wf-row strong { font-size: 13px; }
.dsr-wf-field > span, .dsr-wf-key, .dsr-wf-summary, .dsr-wf-hint, .dsr-wf-details { color: var(--dsr-secondary); }
.dsr-wf-field > span, .dsr-wf-key { font-weight: 500; }
.dsr-wf-hint { font-size: 11px; line-height: 1.55; }
.dsr-wf-seat { display: flex; align-items: center; gap: 8px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-wf-pair { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); }
@container relay-flow (max-width: 850px) {
  .dsr-wf-body { grid-template-columns: minmax(0,1fr); }
  .dsr-wf-inspector { border-left: 0; border-top: 1px solid var(--dsr-line); }
  .dsr-wf-titlebar { gap: 7px; }
  .dsr-wf-node-list { display: flex; gap: 4px; overflow-x: auto; padding: 3px 2px 10px; }
  .dsr-wf-node-list button { flex: none; padding: 4px 8px; background: var(--dsr-soft); border-radius: 6px; }
  .dsr-wf-node-list button[aria-pressed=true] { color: var(--wf-ink); background: var(--wf-tint); }
  .dsr-wf-library { justify-content: flex-start; }
  .dsr-wf-routes { max-height: 176px; }
}
@container relay-flow (max-width: 530px) {
  .dsr-wf-main, .dsr-wf-inspector { min-width: 0; }
  .dsr-wf-titlebar, .dsr-wf-tools, .dsr-wf-routes, .dsr-wf-inspector { padding: 10px; }
  .dsr-wf-titlebar .end { margin-inline-start: 0; }
  .dsr-wf-titlebar input:not([type=checkbox]) { flex-grow: 1; }
  .dsr-wf-titlebar .dsr-wf-metrics { width: 100%; }
  .dsr-wf-titlebar .dsr-wf-metrics span { padding: 2px 4px; }
  .dsr-wf-library { flex-wrap: wrap; }
  .dsr-wf .dsr-wf-library select { max-width: 100%; }
  .dsr-wf-library select:first-child:not(:only-of-type):not([aria-label="新建工作流"]) { width: 100%; }
  .dsr-wf-canvas-hint { display: none; }
  .dsr-wf-canvas { min-height: 196px; max-height: 262px; }
  .dsr-wf .dsr-wf-route { grid-template-columns: 16px minmax(0, 1fr) 16px minmax(0, 1fr) 23% 12px; gap: 4px; padding: 7px 2px; }
  .dsr-wf-tools .dsr-wf-btn { padding: 4px 5px; }
  .dsr-wf-tools .dsr-wf-btn.end { margin-inline-start: 0; }
}
@container relay-simple (max-width: 500px) {
  .dsr-mrelay__head { flex-direction: column; align-items: stretch; }
  .dsr-mrelay__logrow { flex-wrap: wrap; }
  .dsr-mrelay__logtext { flex: 1; }
}
`;
