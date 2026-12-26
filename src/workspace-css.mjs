export const WORKSPACE_CSS = `
/* =====================================================================
   Session chrome: top tabs, right dock, split board, archive
   ===================================================================== */

/* The strip takes its own room from the host columns, and only that room: the
   left inset is the Sidebar's measured width, so the strip starts where the
   conversation does instead of covering the Sidebar's top corner.
   --dsr-center-top is measured from the live column, so a host that already
   sits below a header is not pushed down twice. */
body.dsr-has-tabs [class*="centerCol"],
body.dsr-has-tabs [class*="rightbarCol"] {
  padding-top: var(--dsr-center-pad, var(--dsr-tabbar-h, 38px));
}

/* Session marks are two glyphs, never two lines. */
.dsr-tabbar__mark, .dsr-tabbar__pickmark, .dsr-ws-row__mark, .dsr-ws-archive-row__mark {
  white-space: nowrap;
  letter-spacing: -.04em;
  line-height: 1;
}

/* Scoped controls only: a split pane owns real host inputs and toolbars. */
:is(.dsr-tabbar, .dsr-ws-dock, .dsr-palette__panel, .dsr-relay, .dsr-settings) { box-sizing: border-box; }
:is(.dsr-tabbar, .dsr-ws-dock, .dsr-palette__panel, .dsr-relay, .dsr-settings) :is(button, [role="tab"], select):focus-visible {
  outline: 2px solid var(--dsr-focus); outline-offset: -2px;
}
:is(.dsr-tabbar, .dsr-ws-dock, .dsr-palette__panel, .dsr-settings) :is(button, input, select) { box-sizing: border-box; }

/* ---- top tab bar ---------------------------------------------------- */

.dsr-tabbar {
  position: fixed;
  top: var(--dsh-frame-top-clearance, 0px);
  left: var(--dsr-sidebar-w, 0px);
  right: 0;
  z-index: 62;
  height: var(--dsr-tabbar-h, 38px);
  display: flex;
  align-items: stretch;
  gap: 6px;
  padding: 0 8px 0 10px;
  color: var(--dsr-text);
  container: dsr-bar / inline-size;
  background: var(--dsr-inset);
  border-bottom: 1px solid var(--dsr-line);
  -webkit-app-region: drag;
  user-select: none;
}
.dsr-tabbar button, .dsr-tabbar input, .dsr-tabbar [role="tab"] { -webkit-app-region: no-drag; }
.dsr-tabbar__brand {
  flex: none;
  width: 28px;
  height: 28px;
  align-self: center;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--dsr-line-soft);
  border-radius: 8px;
  background: transparent;
  color: var(--dsr-accent);
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
}
.dsr-tabbar__brand:hover { background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); transform: translateY(-1px); }
.dsr-tabbar__list { flex: 1; min-width: 0; display: flex; align-items: center; gap: 2px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; position: relative; }
.dsr-tabbar__list::-webkit-scrollbar { display: none; }
.dsr-tabbar__empty { align-self: center; padding: 0 10px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-tabbar__mode {
  flex: none; align-self: center; height: 26px; display: inline-flex; align-items: center; gap: 5px; padding: 0 8px;
  border: 1px solid var(--dsr-line-soft); border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 3%, transparent);
  color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); white-space: nowrap; cursor: pointer;
  transition: color 130ms ease, background-color 130ms ease, border-color 130ms ease;
}
.dsr-tabbar__mode:hover { color: var(--dsr-text); border-color: var(--dsr-line); background: color-mix(in srgb, var(--dsr-text) 6%, transparent); }
.dsr-tabbar__mode.is-active { color: var(--dsr-green); border-color: color-mix(in srgb, var(--dsr-green) 26%, transparent); background: color-mix(in srgb, var(--dsr-green) 9%, transparent); }
.dsr-tabbar__mode.is-pinned { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 26%, transparent); background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); }
.dsr-tabbar__mode:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; }
.dsr-tabbar__tab {
  position: relative;
  flex: 0 1 208px;
  min-width: 96px;
  max-width: 226px;
  container: dsr-session-tab / inline-size;
  height: 30px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px 0 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--dsr-secondary);
  cursor: pointer;
  outline: none;
  transition: background-color 130ms ease, color 130ms ease, border-color 130ms ease;
}
.dsr-tabbar__tab::after {
  content: "";
  position: absolute;
  right: -1px;
  top: 10px;
  bottom: 9px;
  width: 1px;
  background: var(--dsr-line-soft);
}
.dsr-tabbar__tab:hover { background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-text); }
.dsr-tabbar__tab.is-active {
  background: var(--dsr-bg);
  border-color: var(--dsr-selected-edge);
  color: var(--dsr-text);
  box-shadow: inset 0 -2px var(--dsr-accent), 0 1px 2px var(--dsr-line-soft);
}
.dsr-tabbar__tab.is-active::after { display: none; }
.dsr-tabbar__tab.is-split .dsr-tabbar__label { color: var(--dsr-text); }
.dsr-tabbar__tab.is-over { box-shadow: inset 2px 0 0 var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-tabbar__tab.is-dragging { opacity: 0.45; }
.dsr-tabbar__tab:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; }
.dsr-tabbar__dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-tabbar__dot[data-tone="running"], .dsr-tabbar__dot[data-tone="unread"] { background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); }
.dsr-tabbar__dot[data-tone="tool"] { background: var(--dsr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-tabbar__dot[data-tone="approval"], .dsr-tabbar__dot[data-tone="question"] { background: var(--dsr-amber); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-amber) 13%, transparent); }
.dsr-tabbar__dot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-tabbar__live { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); }
.dsr-tabbar__mark {
  flex: none;
  width: 24px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent);
  color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11);
  letter-spacing: -0.02em;
}
.dsr-tabbar__tab.is-active .dsr-tabbar__mark { background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-tabbar__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-tabbar__badge { flex: none; color: var(--dsr-accent); font: var(--dsw-font-s-strong-14); line-height: 1; }
.dsr-tabbar__splitmark { flex: none; display: grid; place-items: center; color: var(--dsr-accent); opacity: 0.8; }
.dsr-tabbar__close {
  flex: none;
  width: 21px;
  height: 21px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsr-muted);
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease, background-color 120ms ease, color 120ms ease;
}
.dsr-tabbar__tab:focus-within .dsr-tabbar__close, .dsr-tabbar__tab:hover .dsr-tabbar__close, .dsr-tabbar__tab.is-active .dsr-tabbar__close { opacity: 1; }
.dsr-tabbar__close:hover { background: color-mix(in srgb, var(--dsr-red) 12%, transparent); color: var(--dsr-red); }
.dsr-tabbar__add {
  flex: none;
  align-self: center;
  width: 24px;
  height: 24px;
  margin-left: 3px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px dashed var(--dsr-line);
  border-radius: 7px;
  background: transparent;
  color: var(--dsr-muted);
  cursor: pointer;
  transition: color 130ms ease, border-color 130ms ease, background-color 130ms ease;
}
.dsr-tabbar__add:hover, .dsr-tabbar__add.is-open { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 40%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-tabbar__right { flex: none; display: flex; align-items: center; gap: 4px; padding-left: 4px; }
.dsr-tabbar__working { display: flex; align-items: center; gap: 5px; height: 24px; padding: 0 7px; border-radius: 6px; background: var(--dsr-soft); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-tabbar__pulse { width: 5px; height: 5px; border-radius: 50%; background: var(--dsr-green); animation: dsr-pulse 1.4s ease-out infinite; }
.dsr-tabbar__tool {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  min-width: 28px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dsr-secondary);
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease, border-color 130ms ease;
}
.dsr-tabbar__tool:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-text); }
.dsr-tabbar__tool.is-active { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 8%, transparent); }
.dsr-tabbar__count { font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }

/* tab picker */
.dsr-tabbar__picker {
  position: absolute;
  top: calc(100% + 6px);
  left: 4px;
  z-index: 70;
  box-sizing: border-box;
  width: min(340px, calc(100% - 8px));
  max-height: min(440px, calc(100dvh - var(--dsh-frame-top-clearance, 0px) - 56px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 14px;
  background: var(--dsr-bg);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-pop 140ms cubic-bezier(.2,.8,.2,1);
}
.dsr-tabbar__pickhead { display: flex; align-items: center; gap: 7px; padding: 9px 11px; border-bottom: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); }
.dsr-tabbar__picksearch { flex: 1; min-width: 0; height: 24px; padding: 0; border: 0; background: transparent; color: var(--dsr-text); font: var(--dsw-font-xxs-12); outline: none; }
.dsr-tabbar__picksearch::placeholder { color: var(--dsr-muted); }
.dsr-tabbar__picklist { flex: 1; min-height: 0; overflow: auto; padding: 5px; }
.dsr-tabbar__pickempty { margin: 0; padding: 22px 14px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-align: center; }
.dsr-tabbar__pickrow { width: 100%; display: flex; align-items: center; gap: 8px; padding: 7px 8px; border: 0; border-radius: 9px; background: transparent; color: var(--dsr-text); text-align: left; cursor: pointer; }
.dsr-tabbar__pickrow:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-tabbar__pickmark { flex: none; width: 23px; height: 23px; display: grid; place-items: center; border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-tabbar__pickcopy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-tabbar__picktitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-tabbar__pickmeta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-tabbar__pickdot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-tabbar__pickdot[data-tone="running"], .dsr-tabbar__pickdot[data-tone="unread"] { background: var(--dsr-green); }
.dsr-tabbar__pickdot[data-tone="tool"] { background: var(--dsr-accent); }
.dsr-tabbar__pickdot[data-tone="approval"], .dsr-tabbar__pickdot[data-tone="question"] { background: var(--dsr-amber); }
.dsr-tabbar__pickdot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-tabbar__pickfoot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 11px; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-tabbar__picklink { padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11); cursor: pointer; }
.dsr-tabbar__picklink:hover { text-decoration: underline; }

/* Pinned-session button: the conversation area's top-left corner, just under the
   tab strip and to the right of the host Sidebar, so it follows you into a
   full-screen conversation without sitting on top of anything you read. */
.dsr-pinfab-wrap {
  position: fixed;
  left: calc(var(--dsr-center-left, var(--dsr-sidebar-w, 0px)) + 14px);
  top: calc(var(--dsh-frame-top-clearance, 0px) + var(--dsr-tabbar-h, 0px) + 14px);
  z-index: 63;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.dsr-pinfab {
  position: relative;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--dsr-line) 90%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--dsr-bg) 88%, transparent);
  color: var(--dsr-secondary);
  backdrop-filter: blur(18px) saturate(1.1);
  -webkit-backdrop-filter: blur(18px) saturate(1.1);
  box-shadow: 0 12px 28px rgba(0, 0, 0, .18), inset 0 1px 0 rgba(255, 255, 255, .06);
  cursor: pointer;
  transition: transform 150ms cubic-bezier(.2, .8, .3, 1), color 150ms ease, border-color 150ms ease;
}
.dsr-pinfab:hover { transform: translateY(-2px); color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); }
/* Pinned right now: the button itself says so, filled and accent-tinted. */
.dsr-pinfab.is-pinned { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 46%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 12%, var(--dsr-bg)); }
.dsr-pinfab.is-pinned:hover { background: color-mix(in srgb, var(--dsr-accent) 18%, var(--dsr-bg)); }
.dsr-pinfab__glyph { display: grid; place-items: center; }
.dsr-pinfab__badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: var(--dsr-accent);
  color: var(--dsw-alias-label-primary-inverted);
  font: var(--dsw-font-xxxs-strong-11);
  font-variant-numeric: tabular-nums;
  box-shadow: 0 2px 6px rgba(0, 0, 0, .22);
}
.dsr-pinfab__pulse { position: absolute; left: -3px; bottom: -3px; width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--dsr-bg); }
.dsr-pinfab__pulse[data-tone="run"] { background: var(--dsr-green); animation: dsr-pulse 1.5s ease-out infinite; }
.dsr-pinfab__pulse[data-tone="review"] { background: var(--dsr-review); }

/* ---- right dock ----------------------------------------------------- */

.dsr-ws-dock {
  position: fixed;
  top: calc(var(--dsh-frame-top-clearance, 0px) + var(--dsr-tabbar-h, 0px) + 6px);
  right: 10px;
  bottom: 12px;
  z-index: 60;
  width: var(--dsr-dock-w, 352px);
  max-width: calc(100vw - 20px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  container: dsr-dock / inline-size;
  border-radius: 14px;
  background: var(--dsr-bg);
  color: var(--dsr-text);
  box-shadow: var(--dsw-shadow-lv2);
  animation: dsr-dock-in 190ms cubic-bezier(.2,.8,.2,1);
}
body:not(.dsr-has-tabs) .dsr-ws-dock { top: calc(var(--dsh-frame-top-clearance, 0px) + 6px); }
.dsr-ws-dock__resize { position: absolute; left: 0; top: 12px; bottom: 12px; width: 7px; z-index: 2; cursor: col-resize; }
.dsr-ws-dock__resize::after { content: ""; position: absolute; left: 2px; top: 40%; bottom: 40%; width: 3px; border-radius: 2px; background: var(--dsr-line); opacity: 0; transition: opacity 140ms ease; }
.dsr-ws-dock:hover .dsr-ws-dock__resize::after { opacity: 1; }
.dsr-ws-dock__head { display: flex; align-items: center; gap: 9px; padding: 12px 10px 9px 14px; background: var(--dsr-inset); }
.dsr-ws-dock__mark { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid var(--dsr-selected-edge); background: var(--dsr-selected); border-radius: 9px; color: var(--dsr-accent); }
.dsr-ws-dock__copy { flex: 1; min-width: 0; }
.dsr-ws-dock__title { margin: 0; font: var(--dsw-font-s-strong-14); letter-spacing: -.01em; }
.dsr-ws-dock__sub { margin: 2px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-ws-dock__acts { flex: none; display: flex; align-items: center; gap: 2px; }
.dsr-ws-dock__tabs {
  flex: none; display: flex; gap: 2px; padding: 0 8px;
  background: var(--dsr-inset); border-bottom: 1px solid var(--dsr-line);
  overflow-x: auto; scrollbar-width: none;
}
.dsr-ws-dock__tabs::-webkit-scrollbar { display: none; }
.dsr-ws-dock__tab > span:first-child { white-space: nowrap; }
.dsr-ws-dock__tab {
  display: flex; flex: 1 0 auto; justify-content: center; align-items: center; gap: 6px; height: 30px; padding: 0 9px; white-space: nowrap;
  border: 0; border-bottom: 2px solid transparent; background: transparent;
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); cursor: pointer;
}
.dsr-ws-dock__tab:hover { color: var(--dsr-text); background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-dock__tab.is-active { color: var(--dsr-text); border-bottom-color: var(--dsr-accent); }
.dsr-ws-dock__tabcount { min-width: 16px; height: 15px; padding: 0 4px; display: grid; place-items: center; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-ws-dock__body { flex: 1; min-height: 0; overflow: auto; padding: 10px 8px 16px; scrollbar-width: thin; scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; overscroll-behavior: contain; }
.dsr-ws-dock__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; background: var(--dsr-inset); padding: 8px 14px; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-dock__foottext { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dsr-ws-sectionhead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 4px 4px 7px; }
.dsr-ws-sectionhead__title { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; }
.dsr-ws-sectionhead__hint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dsr-ws-row {
  display: flex;
  align-items: center;
  position: relative;
  gap: 6px;
  padding: 5px 4px 5px 8px;
  border: 1px solid transparent;
  border-radius: 10px;
  transition: background-color 130ms ease, border-color 130ms ease;
}
.dsr-ws-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-row.is-current { background: var(--dsr-selected); border-color: var(--dsr-selected-edge); }
.dsr-ws-row.is-current .dsr-ws-row__title { font-weight: 600; }
.dsr-ws-row:focus-within { border-color: var(--dsr-focus); }
.dsr-ws-row.is-dragging { opacity: .45; }
.dsr-ws-row.is-over { box-shadow: inset 0 2px 0 var(--dsr-accent); }
.dsr-ws-row__handle { flex: none; width: 12px; display: grid; place-items: center; color: var(--dsr-muted); opacity: 0; cursor: grab; }
.dsr-ws-row:hover .dsr-ws-row__handle { opacity: .7; }
.dsr-ws-row__mark { flex: none; width: 28px; height: 28px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-row__mark[data-tone="running"], .dsr-ws-row__mark[data-tone="tool"] { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-row__mark[data-tone="approval"], .dsr-ws-row__mark[data-tone="question"] { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 10%, transparent); }
.dsr-ws-row__mark[data-tone="stalled"] { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 10%, transparent); }
.dsr-ws-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 4px 0; border-radius: 4px; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; }
.dsr-ws-row__line { display: flex; align-items: center; gap: 5px; min-width: 0; }
.dsr-ws-row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-text); font: var(--dsw-font-xs-13); }
.dsr-ws-row__tag { flex: none; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-row__tag.is-split { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-row__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-row__acts { flex: none; display: flex; align-items: center; gap: 2px; opacity: .72; transition: opacity 120ms ease; }
.dsr-ws-row:focus-within .dsr-ws-row__acts, .dsr-ws-row:hover .dsr-ws-row__acts, .dsr-ws-row.is-current .dsr-ws-row__acts { opacity: 1; }
@media (hover: none) {
 .dsr-ws-row__acts { opacity: 1; } .dsr-ws-row__handle { display: none; }
}

.dsr-ws-icon {
  width: 24px; height: 24px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 6px; background: transparent; color: var(--dsr-muted); cursor: pointer;
  transition: color 130ms ease, background-color 130ms ease;
}
.dsr-ws-icon:hover { background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-text); }
.dsr-ws-icon.is-active { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-icon.is-danger:hover { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 10%, transparent); }
.dsr-ws-icon.is-lg { width: 28px; height: 28px; }
.dsr-ws-icon:disabled { opacity: .35; cursor: default; }

.dsr-ws-primary, .dsr-ws-ghost {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 28px; padding: 0 11px; border-radius: 7px; font: var(--dsw-font-xxxs-strong-11);
  cursor: pointer; transition: background-color 130ms ease, color 130ms ease, border-color 130ms ease, transform 130ms ease;
}
.dsr-ws-primary { border: 1px solid var(--dsr-accent); background: var(--dsr-accent); color: var(--dsw-alias-label-primary-inverted); }
.dsr-ws-primary:hover { filter: brightness(1.06); transform: translateY(-1px); }
.dsr-ws-primary.is-danger { border-color: var(--dsr-red); background: var(--dsr-red); color: #fff; }
.dsr-ws-ghost { border: 1px solid var(--dsr-line); background: transparent; color: var(--dsr-secondary); }
.dsr-ws-ghost:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-text); }
.dsr-ws-ghost.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 35%, var(--dsr-line)); color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-ws-ghost:disabled { opacity: .4; cursor: default; transform: none; }
.dsr-ws-ghost.is-icon { width: 28px; height: 28px; padding: 0; }
.dsr-ws-modebar { display: flex; align-items: center; gap: 8px; margin: 2px 0 6px; }
.dsr-ws-modebtn {
  min-width: 0; height: 28px; display: inline-flex; align-items: center; gap: 6px; padding: 0 9px;
  border: 1px solid color-mix(in srgb, var(--dsr-green) 26%, transparent); border-radius: 8px;
  background: color-mix(in srgb, var(--dsr-green) 9%, transparent); color: var(--dsr-green);
  font: var(--dsw-font-xxxs-strong-11); cursor: pointer;
}
.dsr-ws-modebtn.is-pinned { border-color: color-mix(in srgb, var(--dsr-accent) 26%, transparent); background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); color: var(--dsr-accent); }
.dsr-ws-modebtn:hover { background: color-mix(in srgb, currentColor 15%, transparent); }
.dsr-ws-modebtn__hint { margin-left: 2px; padding-left: 6px; border-left: 1px solid color-mix(in srgb, currentColor 22%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-modebtn:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; }
.dsr-ws-link { padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-ws-link:hover { text-decoration: underline; }
.dsr-ws-link.is-danger { color: var(--dsr-red); }

.dsr-ws-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 34px 18px 28px; text-align: center; }
.dsr-ws-empty__glyph { width: 40px; height: 40px; display: grid; place-items: center; border: 1px dashed var(--dsr-line); border-radius: 50%; color: var(--dsr-muted); }
.dsr-ws-empty__title { margin: 2px 0 0; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-ws-empty__text { margin: 0; max-width: 260px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 17px; }

/* Layout presets: a small board glyph per card, the name under it, and one
   field that captures the board as it stands. Two columns so five built-ins and
   a few saved ones stay visible without scrolling the split page away. */
.dsr-ws-presets { padding: 0 4px 10px; display: flex; flex-direction: column; gap: 8px; }
/* The gallery stays put while the pane rows scroll under it: arranging the
   board and choosing its shape are the two things this page is for. */
.dsr-ws-dock__body:has(.dsr-ws-presets) > .dsr-ws-presets { flex: none; }
.dsr-ws-dock__body:has(.dsr-ws-presets) > .dsr-ws-splitctl { flex: none; }
.dsr-ws-presets__head { display: flex; align-items: center; gap: 6px; min-height: 18px; }
.dsr-ws-presets__title { margin-right: auto; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); letter-spacing: .02em; }
.dsr-ws-presets__clear, .dsr-ws-presets__more {
  display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px;
  border: 0; border-radius: 5px; background: transparent; color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-11); cursor: pointer;
}
.dsr-ws-presets__clear:hover, .dsr-ws-presets__more:hover { background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-text); }
.dsr-ws-presets__morecount {
  min-width: 14px; height: 14px; display: inline-grid; place-items: center; padding: 0 4px;
  border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 8%, transparent);
  font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums;
}
.dsr-ws-presets__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.dsr-ws-preset { position: relative; }
.dsr-ws-preset__apply {
  width: 100%; display: flex; flex-direction: column; align-items: stretch; gap: 5px;
  padding: 6px 7px 5px; border: 1px solid var(--dsr-line-soft); border-radius: 9px;
  background: color-mix(in srgb, var(--dsr-text) 2%, transparent); color: var(--dsr-secondary);
  cursor: pointer; transition: border-color 130ms ease, background-color 130ms ease, color 130ms ease;
}
.dsr-ws-preset__apply:hover { border-color: color-mix(in srgb, var(--dsr-accent) 32%, var(--dsr-line-soft)); color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); }
.dsr-ws-preset.is-active .dsr-ws-preset__apply { border-color: color-mix(in srgb, var(--dsr-accent) 46%, transparent); background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); color: var(--dsr-text); }
.dsr-ws-preset__glyph { position: relative; display: block; height: 30px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 4%, transparent); }
/* The tiny board offers itself as something a layout can be dropped on. */
.dsr-ws-preset.is-over .dsr-ws-preset__apply { border-color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-ws-preset__cell { position: absolute; border-radius: 3px; background: color-mix(in srgb, var(--dsr-text) 16%, transparent); }
.dsr-ws-preset__cell.is-over { background: color-mix(in srgb, var(--dsr-accent) 22%, transparent); }
.dsr-ws-preset.is-active .dsr-ws-preset__cell { background: color-mix(in srgb, var(--dsr-accent) 34%, transparent); }
.dsr-ws-preset__name { display: flex; align-items: center; justify-content: center; gap: 3px; min-width: 0; font: var(--dsw-font-xxxs-11); }
.dsr-ws-preset__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-ws-preset__mark {
  flex: none; width: 12px; height: 12px; display: grid; place-items: center; border-radius: 50%;
  background: var(--dsr-accent); color: #fff;
}
.dsr-ws-preset.is-active .dsr-ws-preset__label { font-weight: 600; color: var(--dsr-text); }
.dsr-ws-preset__drop {
  position: absolute; top: 3px; right: 3px; width: 15px; height: 15px; display: grid; place-items: center;
  padding: 0; border: 0; border-radius: 4px; background: color-mix(in srgb, var(--dsr-bg) 80%, transparent);
  color: var(--dsr-muted); cursor: pointer; opacity: 0; transition: opacity 120ms ease, color 120ms ease;
}
.dsr-ws-preset:hover .dsr-ws-preset__drop, .dsr-ws-preset__drop:focus-visible { opacity: 1; }
.dsr-ws-preset__drop:hover { color: var(--dsr-red); }
.dsr-ws-presets__save { display: flex; align-items: center; gap: 6px; }
.dsr-ws-presets__input {
  flex: 1; min-width: 0; height: 26px; padding: 0 8px; border: 1px solid var(--dsr-line-soft); border-radius: 7px;
  background: transparent; color: var(--dsr-text); font: var(--dsw-font-xxxs-11);
}
.dsr-ws-presets__input::placeholder { color: var(--dsr-muted); }
.dsr-ws-presets__input:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; border-color: transparent; }
.dsr-ws-splitctl { padding: 0 4px 8px; display: flex; flex-direction: column; gap: 7px; }
.dsr-ws-splitctl__row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-ws-splitctl__label { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-seg { display: inline-flex; padding: 2px; border: 1px solid var(--dsr-line-soft); border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 3%, transparent); }
.dsr-ws-seg__item { height: 21px; padding: 0 8px; border: 0; border-radius: 5px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-ws-seg__item:hover { color: var(--dsr-text); }
.dsr-ws-seg__item.is-active { background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 1px 2px rgba(0,0,0,.08); }
/* A dock page that threw keeps the strip and offers the way back instead of
   blanking the panel. */
.dsr-ws-pagefail { display: flex; flex-direction: column; gap: 6px; padding: 12px 8px; }
.dsr-ws-pagefail__title { margin: 0; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-ws-pagefail__text { margin: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 17px; word-break: break-word; }
.dsr-ws-pagefail .dsr-ws-link { align-self: flex-start; }

.dsr-ws-pane-row { display: flex; align-items: center; gap: 7px; padding: 6px 5px 6px 2px; border: 1px solid transparent; border-radius: 9px; }
.dsr-ws-pane-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-pane-row.is-focus { border-color: color-mix(in srgb, var(--dsr-accent) 24%, transparent); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); }
.dsr-ws-pane-row__index { flex: none; width: 18px; height: 18px; display: grid; place-items: center; border-radius: 5px; background: var(--dsr-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-pane-row__dot { flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-ws-pane-row__dot[data-tone="running"], .dsr-ws-pane-row__dot[data-tone="unread"] { background: var(--dsr-green); }
.dsr-ws-pane-row__dot[data-tone="tool"] { background: var(--dsr-accent); }
.dsr-ws-pane-row__dot[data-tone="approval"], .dsr-ws-pane-row__dot[data-tone="question"] { background: var(--dsr-amber); }
.dsr-ws-pane-row__dot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-ws-pane-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; }
.dsr-ws-pane-row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-ws-pane-row__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-splitfoot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 4px 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }

/* archive policy */
.dsr-ws-policy { margin: 0 4px 10px; padding: 11px; border: 1px solid var(--dsr-line-soft); border-radius: 12px; background: color-mix(in srgb, var(--dsr-text) 2.5%, transparent); }
.dsr-ws-policy.is-compact { margin: 0 0 10px; }
.dsr-ws-policy.is-off { opacity: .82; }
.dsr-ws-policy__head { display: flex; align-items: center; gap: 8px; }
.dsr-ws-policy__mark { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); color: var(--dsr-accent); }
.dsr-ws-policy__copy { flex: 1; min-width: 0; }
.dsr-ws-policy__title { display: flex; align-items: center; gap: 5px; color: var(--dsr-text); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-policy__sub { display: block; margin-top: 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-ws-policy__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
.dsr-ws-policy__row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 9px; }
.dsr-ws-policy__due { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 9px; padding-top: 9px; border-top: 1px dashed var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-policy__due > span { display: inline-flex; align-items: center; gap: 3px; font-variant-numeric: tabular-nums; }
.dsr-ws-policy__due .is-warn { color: var(--dsr-amber); }
.dsr-ws-policy__due .is-danger { color: var(--dsr-red); }
.dsr-ws-policy__protect { display: inline-flex; align-items: center; gap: 3px; height: 18px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-amber) 12%, transparent); color: var(--dsr-amber); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-ws-policy__last { margin-left: auto; }
.dsr-ws-policy__running { display: flex; align-items: center; gap: 6px; margin-top: 8px; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); }
.dsr-ws-policy__spinner { width: 9px; height: 9px; border: 1.5px solid color-mix(in srgb, var(--dsr-accent) 26%, transparent); border-top-color: var(--dsr-accent); border-radius: 50%; animation: dsr-spin .8s linear infinite; }
.dsr-ws-scan { flex: none; display: inline-grid; place-items: center; min-width: 26px; height: 24px; padding: 0 7px; border: 1px solid var(--dsr-line); border-radius: 6px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); cursor: pointer; transition: color 130ms ease, border-color 130ms ease, background-color 130ms ease; }
.dsr-ws-scan:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-ws-scan.is-busy { opacity: .6; cursor: default; }
.dsr-ws-scan.is-busy .dsr-icon { animation: dsr-spin .9s linear infinite; }
.dsr-ws-scan.is-armed { border-color: var(--dsr-red); background: var(--dsr-red); color: #fff; }

.dsr-ws-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsr-ws-field__label { display: flex; align-items: center; gap: 4px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-ws-field__label .dsr-icon { color: var(--dsr-muted); }
.dsr-ws-field__box { display: flex; align-items: center; gap: 5px; height: 27px; padding: 0 8px; border: 1px solid var(--dsr-line); border-radius: 6px; background: var(--dsr-bg); }
.dsr-ws-field__box:focus-within { border-color: color-mix(in srgb, var(--dsr-accent) 46%, var(--dsr-line)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-field__input { flex: 1; width: 100%; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--dsr-text); font: var(--dsw-font-xxs-12); font-variant-numeric: tabular-nums; outline: none; }
.dsr-ws-field__suffix { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-field__hint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 14px; }

.dsr-ws-switch { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; user-select: none; }
.dsr-ws-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.dsr-ws-switch__track { position: relative; width: 28px; height: 16px; border-radius: 9px; background: color-mix(in srgb, var(--dsr-text) 14%, transparent); transition: background-color 160ms ease; }
.dsr-ws-switch__thumb { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--dsr-bg); box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform 160ms cubic-bezier(.2,.8,.2,1); }
.dsr-ws-switch.is-on .dsr-ws-switch__track { background: var(--dsr-accent); }
.dsr-ws-switch.is-on .dsr-ws-switch__thumb { transform: translateX(12px); }
.dsr-ws-switch__label { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); white-space: nowrap; }
.dsr-ws-switch.is-disabled { opacity: .5; cursor: default; }

.dsr-ws-archive-row { display: flex; align-items: center; gap: 8px; padding: 7px 5px; border-radius: 9px; }
.dsr-ws-archive-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-archive-row.is-protected { background: color-mix(in srgb, var(--dsr-amber) 5%, transparent); }
.dsr-ws-archive-row__mark { flex: none; width: 25px; height: 25px; display: grid; place-items: center; border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-archive-row__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-ws-archive-row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-ws-archive-row__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-archive-row__acts { flex: none; display: flex; gap: 1px; }
.dsr-ws-archive-row__left { flex: none; display: inline-flex; align-items: center; gap: 2px; height: 18px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-ws-archive-row__left.is-due { background: color-mix(in srgb, var(--dsr-red) 12%, transparent); color: var(--dsr-red); }

/* Split view chrome lives in split-css.mjs. */

@keyframes dsr-pop-in { from { opacity: 0; transform: translateY(10px) scale(.975); } to { opacity: 1; transform: none; } }
@keyframes dsr-veil-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes dsr-card-in { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity: 1; transform: none; } }

/* Pane picker inside the dock's split tab. */
.dsr-ws-pane-wrap { display: flex; flex-direction: column; }
.dsr-ws-pane-row.is-picking { border-color: color-mix(in srgb, var(--dsr-accent) 26%, transparent); }
.dsr-ws-pane-pick { display: flex; flex-direction: column; gap: 1px; margin: 2px 0 6px 22px; padding: 6px; border: 1px solid var(--dsr-line-soft); border-radius: 9px; background: color-mix(in srgb, var(--dsr-text) 2%, transparent); }
.dsr-ws-pane-pick__label { padding: 2px 4px 4px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-pane-pick__empty { margin: 0; padding: 8px 4px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-pane-pick__row { display: flex; align-items: center; gap: 7px; padding: 5px 6px; border: 0; border-radius: 7px; background: transparent; color: var(--dsr-text); text-align: left; cursor: pointer; }
.dsr-ws-pane-pick__row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-pane-pick__row.is-board { color: var(--dsr-accent); }
.dsr-ws-pane-pick__mark { flex: none; width: 21px; height: 21px; display: grid; place-items: center; border-radius: 6px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); white-space: nowrap; letter-spacing: -.04em; }
.dsr-ws-pane-pick__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }

/* ---- settings ------------------------------------------------------- */

.dsr-ws-settings { display: flex; flex-direction: column; gap: 12px; }
.dsr-ws-group__title { display: flex; align-items: center; gap: 5px; padding-bottom: 2px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .02em; }
.dsr-ws-group__title .dsr-icon { color: var(--dsr-muted); }
.dsr-ws-group__count { margin-left: auto; min-width: 16px; height: 15px; padding: 0 4px; display: grid; place-items: center; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-ws-settingrow { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-top: 1px solid var(--dsr-line-soft); }
.dsr-ws-settingrow__icon { flex: none; width: 24px; height: 24px; display: grid; place-items: center; border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-secondary); }
.dsr-ws-settingrow__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-ws-settingrow__ctl { flex: none; display: flex; align-items: center; gap: 6px; }
.dsr-ws-settingrow strong { font: var(--dsw-font-xxxs-strong-11); color: var(--dsr-text); }
.dsr-ws-settingrow__copy span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-ws-range { flex: none; width: 132px; accent-color: var(--dsr-accent); }
.dsr-ws-select {
  height: 26px; max-width: 150px; padding: 0 22px 0 8px; border: 1px solid var(--dsr-line-soft); border-radius: 7px;
  background-color: color-mix(in srgb, var(--dsr-bg) 88%, transparent); color: var(--dsr-text);
  font: var(--dsw-font-xxxs-strong-11); accent-color: var(--dsr-accent); cursor: pointer;
}
.dsr-ws-select:hover { border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); }
.dsr-ws-select:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; }
.dsr-ws-archivelist { display: flex; flex-direction: column; }
.dsr-ws-hint { margin: 0; padding: 8px 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-ws-keys { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 4px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-keys__group { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.dsr-ws-keys > .dsr-ws-hint { flex-basis: 100%; margin: 0; }
.dsr-ws-keys kbd { min-width: 17px; height: 17px; padding: 0 4px; display: inline-grid; place-items: center; border: 1px solid var(--dsr-line-soft); border-bottom-width: 2px; border-radius: 4px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }

/* ---- tree diff ------------------------------------------------------ */

.dsr-diff { margin: 0 0 0 18px; }
.dsr-diff__strip { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dsr-diff__totals { border: 0; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 4%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-diff__plus { color: var(--dsr-green); font-variant-numeric: tabular-nums; }
.dsr-diff__minus { color: var(--dsr-red); font-variant-numeric: tabular-nums; }
.dsr-diff__chip { display: inline-flex; align-items: center; gap: 3px; height: 18px; max-width: 150px; padding: 0 6px; border: 1px solid var(--dsr-line-soft); border-radius: 5px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__chip:hover { border-color: color-mix(in srgb, var(--dsr-accent) 28%, var(--dsr-line)); color: var(--dsr-accent); }
.dsr-diff__chipname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-diff__count { color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-diff__more { padding: 0 2px; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__more:hover { text-decoration: underline; }
.dsr-diff__files { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; min-width: 0; }
.dsr-diff__toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.dsr-diff__search { display: flex; align-items: center; flex: 1 1 160px; min-width: 0; gap: 6px; padding: 4px 8px; border: 1px solid var(--dsr-line); border-radius: 4px; background: var(--dsr-bg); color: var(--dsr-secondary); }
.dsr-diff__search:focus-within { border-color: var(--dsr-focus); }
.dsr-diff__search input { width: 100%; min-width: 0; min-height: 24px; border: 0; outline: none; background: transparent; color: var(--dsr-text); caret-color: var(--dsr-accent); font: var(--dsw-font-xxs-12); }
.dsr-diff__search input::placeholder { color: var(--dsr-secondary); }
.dsr-diff__resultcount { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-diff__fold, .dsr-diff__loadmore { min-height: 28px; padding: 4px 8px; border: 0; border-radius: 4px; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__fold:hover, .dsr-diff__loadmore:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-diff__loadmore { border: 1px dashed var(--dsr-line); }
.dsr-diff__file { border: 1px solid var(--dsr-line-soft); border-radius: 7px; overflow: hidden; background: var(--dsr-bg); }
.dsr-diff__filehead { width: 100%; display: flex; align-items: center; gap: 6px; padding: 5px 7px; border: 0; background: color-mix(in srgb, var(--dsr-text) 2%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; text-align: left; }
.dsr-diff__filehead:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-diff__filepath { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); }
.dsr-diff__filemeta { flex: none; color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-diff__kind { flex: none; padding: 0 4px; border-radius: 3px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-diff__code { max-height: 260px; overflow: auto; border-top: 1px solid var(--dsr-line-soft); background: var(--dsr-bg); }
.dsr-diff__line { display: grid; grid-template-columns: 34px 34px 13px minmax(0, 1fr); align-items: baseline; min-height: 17px; font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 11px; line-height: 17px; color: var(--dsr-secondary); }
.dsr-diff__line.is-add { background: color-mix(in srgb, var(--dsr-green) 9%, transparent); }
.dsr-diff__line.is-del { background: color-mix(in srgb, var(--dsr-red) 8%, transparent); }
.dsr-diff__line.is-gap { color: var(--dsr-muted); background: color-mix(in srgb, var(--dsr-text) 3%, transparent); }
.dsr-diff__ln { padding-right: 6px; text-align: right; color: var(--dsr-muted); font-variant-numeric: tabular-nums; user-select: none; opacity: .75; }
.dsr-diff__sign { text-align: center; color: var(--dsr-muted); user-select: none; }
.dsr-diff__line.is-add .dsr-diff__sign { color: var(--dsr-green); }
.dsr-diff__line.is-del .dsr-diff__sign { color: var(--dsr-red); }
.dsr-diff__text { padding-right: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dsr-diff__empty { padding: 8px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-diff__note { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }

/* ---- per-session activity panel ------------------------------------- */
.dsr-sp { box-sizing: border-box; color: var(--dsw-alias-label-primary, var(--dsr-text)); font: var(--dsw-font-xxs-12); }
.dsr-sp *, .dsr-sp *::before, .dsr-sp *::after { box-sizing: border-box; }
.dsr-sp.is-inline {
  margin: 2px 0 8px 12px; padding: 3px 2px 4px 9px; max-height: 340px; overflow: auto;
  border-left: 2px solid color-mix(in srgb, var(--dsr-line) 85%, transparent);
  background: color-mix(in srgb, var(--dsr-text) 2.5%, transparent); border-radius: 0 9px 9px 0;
}
.dsr-sp.is-drawer { height: 100%; overflow: auto; padding: 2px 8px 20px; background: var(--dsr-bg); scrollbar-width: thin; }
.dsr-sp__top {
  position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 6px; min-height: 34px;
  margin: 0 -2px 2px; padding: 0 2px; background: var(--dsr-bg);
}
.dsr-sp__sessiontitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-sp__close, .dsr-sp__head {
  border: 0; background: transparent; color: var(--dsr-muted); cursor: pointer;
}
.dsr-sp__close { flex: none; width: 24px; height: 24px; display: grid; place-items: center; padding: 0; border-radius: 6px; }
.dsr-sp__close:hover { background: color-mix(in srgb, var(--dsr-text) 8%, transparent); color: var(--dsr-text); }
.dsr-sp__section + .dsr-sp__section { margin-top: 2px; }
.dsr-sp__head {
  width: 100%; min-height: 30px; display: flex; align-items: center; gap: 6px; padding: 2px 3px; border-radius: 6px;
  text-align: left; color: var(--dsw-alias-label-secondary, var(--dsr-secondary)); font: var(--dsw-font-xs-13, var(--dsw-font-xxs-12));
}
.dsr-sp__head:hover { background: color-mix(in srgb, var(--dsr-text) 4.5%, transparent); color: var(--dsr-text); }
.dsr-sp__head:focus-visible, .dsr-sp__close:focus-visible, .dsr-sp__sub:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; }
.dsr-sp__head .dsr-icon { flex: none; color: var(--dsr-muted); }
.dsr-sp__title { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-sp__count { flex: none; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-sp__body { display: flex; flex-direction: column; gap: 1px; padding: 1px 2px 6px 15px; }
.dsr-sp__empty { margin: 1px 0 3px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 18px; }
.dsr-sp__row { min-width: 0; min-height: 28px; display: flex; align-items: center; gap: 7px; color: var(--dsr-text); }
.dsr-sp__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-sp__dot { flex: none; width: 6px; height: 6px; margin: 0 4px; border-radius: 50%; background: var(--dsr-accent); }
.dsr-sp__dot[data-status="done"] { background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); }
.dsr-sp__dot[data-status="failed"] { background: var(--dsr-red); }
.dsr-sp__dot[data-status="waiting"] { background: var(--dsr-amber); }
.dsr-sp__check {
  flex: none; width: 16px; height: 16px; display: grid; place-items: center; border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--dsr-muted) 48%, transparent); color: var(--dsr-muted);
  background: color-mix(in srgb, var(--dsr-muted) 12%, transparent);
}
.dsr-sp__todo.is-done .dsr-sp__text { color: var(--dsr-muted); }
.dsr-sp__step {
  flex: none; width: 16px; height: 16px; display: grid; place-items: center; border-radius: 5px;
  background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums;
}
.dsr-sp__todo.is-doing .dsr-sp__step { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-sp__todo.is-doing .dsr-sp__text { color: var(--dsr-text); }
.dsr-sp__todo.is-todo .dsr-sp__text { color: var(--dsr-secondary); }
.dsr-sp__doing { flex: none; margin-left: auto; padding: 0 5px; border-radius: 5px; color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); font: var(--dsw-font-xxxs-strong-11); line-height: 16px; }
.dsr-sp__sub {
  width: 100%; padding: 2px 3px; border: 0; border-radius: 6px; background: transparent; text-align: left; cursor: pointer;
}
.dsr-sp__sub:hover { background: color-mix(in srgb, var(--dsr-text) 5%, transparent); }
.dsr-sp__subicon {
  flex: none; width: 19px; height: 19px; display: grid; place-items: center; border-radius: 6px;
  color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 11%, transparent);
}
.dsr-sp__sub .dsr-sp__text { flex: 1; }
.dsr-sp__status { flex: none; width: 16px; height: 16px; display: grid; place-items: center; color: var(--dsr-muted); }
.dsr-sp__status[data-status="done"] { color: var(--dsr-secondary); }
.dsr-sp__status[data-status="failed"] { color: var(--dsr-red); }
.dsr-sp__pulse { width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-accent); animation: dsr-sp-pulse 1.2s ease-in-out infinite; }
.dsr-sp__group + .dsr-sp__group { margin-top: 5px; }
.dsr-sp__groupname { margin: 2px 0 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); letter-spacing: .02em; }
.dsr-sp__file { min-height: 28px; align-items: flex-start; gap: 7px; padding: 3px 0; }
.dsr-sp__file > .dsr-icon { flex: none; margin-top: 2px; color: var(--dsr-muted); }
.dsr-sp__filecopy { min-width: 0; display: flex; flex-direction: column; gap: 0; }
.dsr-sp__subtext { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-panelwrap { min-width: 0; }
.dsr-split-pane__panelbtn {
  position: absolute; top: 8px; right: 8px; z-index: 9; width: 26px; height: 26px; display: grid; place-items: center; padding: 0;
  border: 1px solid var(--dsr-line-soft); border-radius: 7px; cursor: pointer; opacity: .68;
  color: var(--dsr-muted); background: color-mix(in srgb, var(--dsr-bg) 86%, transparent);
  backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); transition: opacity 130ms ease, color 130ms ease, border-color 130ms ease;
}
.dsr-split-pane__panelbtn:hover, .dsr-split-pane__panelbtn.is-active { opacity: 1; color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 32%, var(--dsr-line)); }
.dsr-split-pane__panelbtn:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; opacity: 1; }
.dsr-split-pane__drawer {
  position: absolute; top: 0; right: 0; bottom: 0; z-index: 8; width: min(330px, 88%);
  border-left: 1px solid var(--dsr-line); box-shadow: -12px 0 30px color-mix(in srgb, #000 13%, transparent);
  background: var(--dsr-bg);
}
@keyframes dsr-sp-pulse { 50% { opacity: .35; } }

/* ---- motion --------------------------------------------------------- */

@keyframes dsr-dock-in { from { opacity: 0; transform: translateX(10px) scale(.99); } to { opacity: 1; transform: none; } }
@keyframes dsr-pop { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes dsr-spin { to { transform: rotate(360deg); } }

/* ---- responsive ----------------------------------------------------- */

@media (max-width: 1080px) {
  .dsr-tabbar__tab { flex-basis: 168px; }
  .dsr-tabbar__working { display: none; }
}
@media (max-width: 860px) {
  .dsr-tabbar { padding-right: 10px; }
  .dsr-tabbar__tab { flex-basis: 132px; min-width: 92px; }
  .dsr-tabbar__mark { display: none; }
  .dsr-tabbar__mode { padding: 0 6px; gap: 3px; }
  .dsr-tabbar__empty { max-width: 45vw; }
  .dsr-ws-dock { width: min(var(--dsr-dock-w, 352px), calc(100vw - 20px)); }
  .dsr-ws-policy__grid { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .dsr-tabbar__label { font-size: 11px; }
  .dsr-tabbar__tab { flex-basis: 112px; }
  .dsr-ws-dock { right: 6px; bottom: 6px; border-radius: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-tabbar__live, .dsr-tabbar__pulse, .dsr-ws-policy__spinner, .dsr-sp__pulse, .dsr-pi *, .dsr-git * { animation: none !important; }
  .dsr-ws-dock, .dsr-tabbar__picker { animation: none !important; }
  .dsr-tabbar__tab, .dsr-ws-row, .dsr-split-pane, .dsr-ws-switch__thumb { transition: none !important; }
}


/* Size to the workspace, not the monitor. Keep each command reachable. */
@container dsr-session-tab (max-width: 128px) {
  .dsr-tabbar__mark { display: none; }
}
@container dsr-bar (max-width: 540px) {
  .dsr-tabbar__working, .dsr-tabbar__right .dsr-tabbar__review, .dsr-tabbar__count { display: none; }
  .dsr-tabbar__right { gap: 1px; padding-left: 0; }
  .dsr-tabbar__tool { justify-content: center; padding: 0; min-width: 26px; }
}
@container dsr-bar (max-width: 300px) {
  .dsr-tabbar__right { gap: 0; }
  .dsr-tabbar__splitmark, .dsr-tabbar__badge { display: none; }
  .dsr-tabbar__tool { min-width: 24px; }
  .dsr-tabbar__tab { padding: 0 3px 0 6px; gap: 4px; flex-basis: 98px; min-width: min(98px, 100%); }
}
@media (max-width: 470px) {
  .dsr-tabbar { padding-inline: 4px; gap: 2px; }
}
@container dsr-bar (max-width: 230px) {
  .dsr-tabbar__brand, .dsr-tabbar__tool { min-width: 22px; width: 22px; }
  .dsr-tabbar__tab { padding: 0 3px; gap: 3px; }
  .dsr-tabbar__tab .dsr-tabbar__close { width: 18px; }
  .dsr-tabbar__tab .dsr-tabbar__label { text-overflow: clip; }
}
/* ---- tab bar: rings, review badge ------------------------------------ */

/* The light on a tab is the same language the dock speaks: green while the
   session works, red once a tool call runs past ten minutes, an amber outline
   for a finished round nobody has opened yet. */
.dsr-tabbar__tab[data-ring="review"] { box-shadow: inset 0 0 0 1.5px var(--dsr-review); border-color: transparent; }
.dsr-tabbar__tab[data-ring="review"].is-active { box-shadow: inset 0 -2px var(--dsr-accent), inset 0 0 0 1px var(--dsr-review); }
.dsr-tabbar__tab[data-ring="stalled"] .dsr-tabbar__label { color: color-mix(in srgb, var(--dsr-red) 72%, var(--dsr-text)); }
.dsr-tabbar__tab.is-active .dsr-tabbar__label { font-weight: 600; }
.dsr-tabbar__live[data-ring="stalled"] { background: var(--dsr-red); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-red) 12%, transparent); }
.dsr-tabbar__review { display: flex; align-items: center; gap: 5px; height: 24px; padding: 0 7px; border-radius: 6px; background: color-mix(in srgb, var(--dsr-review) 22%, transparent); color: color-mix(in srgb, var(--dsr-review) 46%, var(--dsr-text)); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-tabbar__reviewdot { width: 5px; height: 5px; border-radius: 50%; background: var(--dsr-review); }

/* ---- session relay: editor, rows, journal ---------------------------- */

.dsr-relay-overlay { position: fixed; inset: 0; z-index: 92; display: grid; place-items: center; padding: 24px; }
.dsr-relay-overlay__veil { position: absolute; inset: 0; background: color-mix(in srgb, #05070b 34%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); animation: dsr-veil-in 150ms ease-out; }
.dsr-relay {
  position: relative;
  width: min(640px, calc(100vw - 36px));
  max-height: min(88vh, 820px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 20px;
  background: color-mix(in srgb, var(--dsr-bg) 96%, transparent);
  backdrop-filter: blur(26px) saturate(1.14);
  -webkit-backdrop-filter: blur(26px) saturate(1.14);
  box-shadow: 0 30px 84px rgba(0, 0, 0, .36);
  animation: dsr-pop-in 180ms cubic-bezier(.16, .9, .24, 1);
}
.dsr-relay__head { flex: none; display: flex; align-items: flex-start; gap: 10px; padding: 15px 15px 12px; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-relay__glyph { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 10px; background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-relay__headcopy { flex: 1; min-width: 0; }
.dsr-relay__title { margin: 0; font: var(--dsw-font-s-strong-14); letter-spacing: -.01em; }
.dsr-relay__sub { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-relay__body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 12px; padding: 14px 15px 16px; }
.dsr-relay__row { display: flex; flex-direction: column; gap: 6px; }
.dsr-relay__row:first-child { flex-direction: row; align-items: center; gap: 10px; }
.dsr-relay__label { color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; }
.dsr-relay__select {
  height: 30px;
  min-width: 0;
  padding: 0 8px;
  border: 1px solid var(--dsr-line);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsr-text) 2.4%, transparent);
  color: var(--dsr-text);
  font: var(--dsw-font-xxs-12);
  cursor: pointer;
}
.dsr-relay__select:hover { border-color: color-mix(in srgb, var(--dsr-accent) 32%, var(--dsr-line)); }
.dsr-relay__row:first-child .dsr-relay__select { flex: 1; }
.dsr-relay__targets { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-relay__targets .dsr-relay__select { flex: 1 1 180px; }
.dsr-relay__check { display: flex; align-items: flex-start; gap: 9px; padding: 10px 11px; border: 1px dashed var(--dsr-line); border-radius: 11px; background: color-mix(in srgb, var(--dsr-accent) 4%, transparent); cursor: pointer; }
.dsr-relay__check input { margin: 2px 0 0; accent-color: var(--dsr-accent); }
.dsr-relay__checkcopy { display: flex; flex-direction: column; gap: 2px; }
.dsr-relay__checkcopy strong { font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); color: var(--dsr-text); }
.dsr-relay__checkcopy span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-relay__field { display: flex; flex-direction: column; gap: 6px; }
.dsr-relay__textarea {
  width: 100%;
  padding: 9px 10px;
  border: 1px solid var(--dsr-line);
  border-radius: 10px;
  background: color-mix(in srgb, var(--dsr-text) 2.4%, transparent);
  color: var(--dsr-text);
  font: var(--dsw-font-xxs-12);
  line-height: 19px;
  resize: vertical;
  outline: none;
}
.dsr-relay__textarea:focus { border-color: color-mix(in srgb, var(--dsr-accent) 48%, var(--dsr-line)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-relay__hint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-relay__models { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-relay__models .dsr-relay__select { flex: 1 1 140px; }
.dsr-relay__row:last-of-type { flex-direction: row; align-items: center; gap: 18px; }
.dsr-relay__preview { display: flex; align-items: center; gap: 7px; margin: 0; padding: 8px 10px; border-radius: 9px; background: color-mix(in srgb, var(--dsr-text) 3%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-relay__preview svg { color: var(--dsr-accent); }
.dsr-relay__foot { flex: none; display: flex; align-items: center; gap: 10px; padding: 11px 15px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-relay__grow { flex: 1; }

.dsr-relayrow { display: flex; flex-direction: column; gap: 5px; padding: 9px 10px; border: 1px solid var(--dsr-line-soft); border-radius: 11px; background: color-mix(in srgb, var(--dsr-text) 1.8%, transparent); }
.dsr-relayrow.is-off { opacity: .62; }
.dsr-relayrow[data-phase="error"] { border-color: color-mix(in srgb, var(--dsr-red) 40%, var(--dsr-line)); }
.dsr-relayrow[data-phase="drafting"], .dsr-relayrow[data-phase="delivering"] { border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); }
.dsr-relayrow__head { display: flex; align-items: center; gap: 7px; }
.dsr-relayrow__badge { flex: none; width: 20px; height: 20px; display: grid; place-items: center; border-radius: 6px; background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-relayrow__path { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; font: var(--dsw-font-xxxs-strong-11); }
.dsr-relayrow__path svg { flex: none; color: var(--dsr-muted); }
.dsr-relayrow__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-text); }
.dsr-relayrow__meta { margin: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-relayrow__error { margin: 0; color: var(--dsr-red); font: var(--dsw-font-xxxs-11); line-height: 15px; overflow-wrap: anywhere; }
.dsr-relayrow__acts { display: flex; align-items: center; gap: 12px; padding-top: 2px; }
.dsr-ws-relaylog { display: flex; flex-direction: column; gap: 4px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-ws-relaylog__row { display: flex; align-items: baseline; gap: 7px; font: var(--dsw-font-xxxs-11); color: var(--dsr-muted); }
.dsr-ws-relaylog__row[data-error="true"] { color: var(--dsr-red); }
.dsr-ws-relaylog__at { flex: none; width: 52px; color: var(--dsr-muted); }
.dsr-mrelay { display: flex; flex-direction: column; gap: 14px; max-width: 920px; padding: 20px 28px 40px; }
.dsr-mrelay__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.dsr-mrelay__copy { min-width: 0; }
.dsr-mrelay__title { margin: 0; color: var(--dsr-text); font: var(--dsw-font-s-strong-13); }
.dsr-mrelay__sub { margin: 3px 0 0; max-width: 78ch; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); line-height: 18px; }
.dsr-mrelay__list { display: flex; flex-direction: column; gap: 8px; }
.dsr-mrelay__empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px; border: 1px dashed var(--dsr-line); border-radius: 14px; color: var(--dsr-muted); text-align: center; }
.dsr-mrelay__empty .dsr-icon { color: color-mix(in srgb, var(--dsr-accent) 70%, var(--dsr-muted)); }
.dsr-mrelay__empty p { margin: 0; max-width: 42ch; font: var(--dsw-font-xxs-12); line-height: 18px; }
.dsr-mrelay__tips { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); gap: 10px; }
.dsr-mrelay__tip { display: flex; flex-direction: column; gap: 3px; padding: 11px 13px; border: 1px solid var(--dsr-line-soft); border-radius: 12px; background: color-mix(in srgb, var(--dsr-text) 1.8%, transparent); }
.dsr-mrelay__tip strong { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .02em; }
.dsr-mrelay__tip span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 17px; }
.dsr-mrelay__log { display: flex; flex-direction: column; gap: 5px; padding-top: 12px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-mrelay__logtitle { margin: 0 0 3px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; }
.dsr-mrelay__logrow { display: flex; align-items: baseline; gap: 8px; font: var(--dsw-font-xxxs-11); }
.dsr-mrelay__logrow.is-error { color: var(--dsr-red); }
.dsr-mrelay__logtime { flex: none; width: 56px; color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-mrelay__logtext { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-mrelay__logerr { color: var(--dsr-red); }
.dsr-ws-relaylog__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 760px) {
  .dsr-relay { width: calc(100vw - 20px); max-height: 92vh; }
  .dsr-pinfab-wrap { left: calc(var(--dsr-center-left, var(--dsr-sidebar-w, 0px)) + 10px); top: calc(var(--dsh-frame-top-clearance, 0px) + var(--dsr-tabbar-h, 0px) + 10px); }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-palette__panel, .dsr-palette__veil, .dsr-relay, .dsr-relay-overlay__veil { animation: none !important; }
  .dsr-pinfab__pulse, .dsr-tabbar__live { animation: none !important; }
  .dsr-palette__row, .dsr-pinfab { transition: none !important; }
}

@media (max-width: 760px) {
  .dsr-mrelay { padding: 16px 14px 28px; }
  .dsr-mrelay__head { flex-direction: column; align-items: stretch; }
}

/* Dock controls keep comfortable targets and an independent state rail. */
.dsr-ws-icon { width: 28px; height: 28px; border-radius: 8px; }
.dsr-ws-icon.is-lg { width: 32px; height: 32px; }
.dsr-ws-row::before {
  content: ""; position: absolute; left: 0; top: 50%; width: 3px; height: 22px;
  transform: translateY(-50%); border-radius: 0 2px 2px 0; background: transparent;
  transition: background-color 160ms ease;
}
.dsr-ws-row[data-ring="run"]::before { background: var(--dsr-green); }
.dsr-ws-row[data-ring="stalled"]::before { background: var(--dsr-red); }
.dsr-ws-row[data-ring="review"]::before { background: var(--dsr-review); }
.dsr-ws-row[data-ring="wait"]::before { background: var(--dsr-amber); }
.dsr-ws-dock__tab { height: 34px; gap: 4px; padding: 0 4px; border-radius: 6px 6px 0 0; font-size: 12px; }
.dsr-relayrow__acts { gap: 6px; }
.dsr-pinfab { width: 46px; height: 46px; border-radius: 16px; }
@media (max-width: 760px) {
  .dsr-ws-icon, .dsr-ws-icon.is-lg { width: 32px; height: 32px; }
}

/* ---- dock: one list, two blocks -----------------------------------------
   Live and pinned sessions share a page, so the page opens with the controls
   that make a long list readable (a filter and four state chips) and then two
   blocks under one scroll: whoever is live on top, the rest of the pin order
   below the rule. The rule is a group header as well as a divider, so it can be
   clicked away when the reader only cares about what is running. */
.dsr-ws-dock { width: min(var(--dsr-dock-w, 352px), calc(100vw - 20px)); }

.dsr-ws-dock__filter { display: flex; align-items: center; gap: 6px; padding: 0 2px 8px; }
.dsr-ws-search {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; height: 30px; padding: 0 7px;
  border: 1px solid var(--dsr-line-soft); border-radius: 8px;
  background: var(--dsr-inset); color: var(--dsr-muted);
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}
.dsr-ws-search:hover { color: var(--dsr-secondary); }
.dsr-ws-search:focus-within {
  border-color: var(--dsr-focus); box-shadow: var(--dsr-focus-halo);
  background: color-mix(in srgb, var(--dsr-bg) 80%, transparent);
  color: var(--dsr-secondary);
}
.dsr-ws-search input {
  flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: transparent;
  color: var(--dsr-text); font: var(--dsw-font-xxs-12); caret-color: var(--dsr-accent);
}
.dsr-ws-search input::placeholder { color: var(--dsr-muted); }
.dsr-ws-search__clear {
  flex: none; width: 20px; height: 20px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 8%, transparent);
  color: var(--dsr-secondary); cursor: pointer;
}
.dsr-ws-search__clear:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 14%, transparent); }

.dsr-ws-scopes { flex: none; display: flex; align-items: center; gap: 2px; }
.dsr-ws-scope {
  height: 26px; padding: 0 6px; border: 1px solid transparent; border-radius: 7px;
  background: transparent; color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-strong-11); cursor: pointer;
  transition: color 130ms ease, background-color 130ms ease, border-color 130ms ease;
}
.dsr-ws-scope:hover { color: var(--dsr-text); background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-scope.is-active {
  color: var(--dsr-accent);
  border-color: color-mix(in srgb, var(--dsr-accent) 26%, transparent);
  background: color-mix(in srgb, var(--dsr-accent) 9%, transparent);
}

.dsr-ws-grouphead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 4px 3px; }
.dsr-ws-grouphead__btn {
  min-width: 0; min-height: 26px; display: inline-flex; align-items: center; gap: 3px; padding: 2px 4px 2px 0;
  border: 0; border-radius: 6px; background: transparent; color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; cursor: pointer;
}
.dsr-ws-grouphead__btn:hover { color: var(--dsr-text); }
.dsr-ws-grouphead__btn .dsr-icon { color: var(--dsr-muted); }
.dsr-ws-grouphead__count {
  min-width: 15px; height: 14px; padding: 0 4px; display: grid; place-items: center; border-radius: 5px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums;
}
.dsr-ws-grouphead__hint { flex: none; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
/* The rule between the two blocks: the hairline runs the full width, the label
   sits on it, so one gesture both separates and folds the pinned block. */
.dsr-ws-grouphead.is-divider {
  margin: 12px 0 4px; padding: 8px 4px 4px;
  border-top: 1px solid var(--dsr-line);
}
.dsr-ws-grouphead.is-divider .dsr-ws-grouphead__btn { color: var(--dsr-text); }
.dsr-ws-grouphead.is-divider .dsr-ws-grouphead__count {
  background: color-mix(in srgb, var(--dsr-accent) 10%, transparent);
  color: var(--dsr-accent);
}
/* On narrow docks reserve room for all four destinations and for the
   session title, not a repeated copy of its first two characters. */
@container dsr-dock (max-width: 345px) {
  .dsr-ws-dock__tab .dsr-icon { display: none; }
  .dsr-ws-row__mark { display: none; }
  .dsr-ws-row { gap: 4px; padding-right: 2px; }
  .dsr-ws-row__acts { gap: 0; }
}
@container dsr-dock (max-width: 305px) {
  .dsr-ws-dock__filter { flex-wrap: wrap; }
  .dsr-ws-search { flex-basis: 100%; }
  .dsr-ws-scopes { width: 100%; }
  .dsr-ws-scope { flex: 1; }
  .dsr-ws-dock__tab:not(.is-active) .dsr-ws-dock__tabcount { display: none; }
}
.dsr-ws-dock__tab.is-active .dsr-ws-dock__tabcount {
  background: color-mix(in srgb, var(--dsr-accent) 12%, transparent);
  color: var(--dsr-accent);
}
.dsr-ws-empty { padding: 26px 18px 22px; }

/* ---- quick open (Alt+K) -------------------------------------------------
   One field, one list: it floats above the dock and the tab strip but below
   every dialog, so a rewind or relay panel opened over it still wins. The veil
   blurs the page the reader came from, which is what makes it read as a layer
   rather than another panel inside the layout. */
.dsr-palette {
  position: fixed; inset: 0; z-index: 88;
  display: flex; align-items: flex-start; justify-content: center;
  padding: 14vh 16px 24px;
  contain: layout paint;
}
.dsr-palette__veil {
  position: absolute; inset: 0;
  background: color-mix(in srgb, #101828 30%, transparent);
  backdrop-filter: blur(6px) saturate(1.05);
  -webkit-backdrop-filter: blur(6px) saturate(1.05);
  animation: dsr-fade 130ms ease-out;
}
.dsr-palette__panel {
  position: relative;
  width: min(560px, 100%);
  max-height: min(62vh, 560px);
  display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 14px;
  background: var(--dsr-bg);
  color: var(--dsr-text);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-dock-in 150ms cubic-bezier(.2,.8,.2,1);
}
.dsr-palette__field {
  flex: none; display: flex; align-items: center; gap: 9px;
  padding: 12px 14px; border-bottom: 1px solid var(--dsr-line-soft);
  color: var(--dsr-muted);
}
.dsr-palette__field:focus-within { color: var(--dsr-accent); box-shadow: inset 0 -2px var(--dsr-selected-edge); }
.dsr-palette__field input {
  flex: 1; min-width: 0; height: 24px; padding: 0; border: 0; outline: 0;
  background: transparent; color: var(--dsr-text);
  font: var(--dsw-font-s-14, var(--dsw-font-xs-13));
  caret-color: var(--dsr-accent);
}
.dsr-palette__field input::placeholder { color: var(--dsr-muted); }
.dsr-palette__hint {
  flex: none; padding: 1px 5px; border: 1px solid var(--dsr-line); border-radius: 5px;
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11);
}
.dsr-palette__list { flex: 1; min-height: 0; overflow: auto; padding: 6px; }
.dsr-palette__empty { margin: 0; padding: 26px 12px; text-align: center; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); }
.dsr-palette__row {
  position: relative; width: 100%;
  display: flex; align-items: center; gap: 9px;
  padding: 7px 9px 7px 11px;
  border: 1px solid transparent; border-radius: 9px;
  background: transparent; color: inherit; text-align: left; cursor: pointer;
  transition: background-color 110ms ease, border-color 110ms ease;
}
.dsr-palette__row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-palette__row.is-active {
  border-color: var(--dsr-selected-edge);
  background: var(--dsr-selected);
}
.dsr-palette__row::before {
  content: ""; position: absolute; left: 0; top: 50%; width: 3px; height: 18px;
  transform: translateY(-50%); border-radius: 0 2px 2px 0; background: transparent;
}
.dsr-palette__row[data-ring="run"]::before { background: var(--dsr-green); }
.dsr-palette__row[data-ring="stalled"]::before { background: var(--dsr-red); }
.dsr-palette__row[data-ring="review"]::before { background: var(--dsr-review); }
.dsr-palette__row[data-ring="wait"]::before { background: var(--dsr-amber); }
.dsr-palette__row.is-pinned { cursor: grab; }
.dsr-palette__row.is-pinned:active { cursor: grabbing; }
.dsr-palette__row.is-dragging { opacity: .45; }
.dsr-palette__row.is-over {
  border-color: color-mix(in srgb, var(--dsr-accent) 45%, transparent);
  background: color-mix(in srgb, var(--dsr-accent) 9%, transparent);
  box-shadow: inset 0 2px var(--dsr-accent);
}
.dsr-palette__grip {
  flex: none; width: 10px; display: inline-grid; place-items: center;
  color: var(--dsr-muted); cursor: grab;
}
.dsr-palette__row:hover .dsr-palette__grip { color: var(--dsr-secondary); }
.dsr-palette__mark {
  flex: none; width: 28px; height: 28px; display: grid; place-items: center; border-radius: 7px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11);
}
.dsr-palette__mark[data-tone="running"], .dsr-palette__mark[data-tone="tool"] { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-palette__mark[data-tone="approval"], .dsr-palette__mark[data-tone="question"] { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 12%, transparent); }
.dsr-palette__mark[data-tone="stalled"] { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 12%, transparent); }
.dsr-palette__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsr-palette__title { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--dsr-text); font: var(--dsw-font-xs-13); }
.dsr-palette__title > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-palette__tag {
  flex: none; display: inline-flex; align-items: center; gap: 2px; padding: 0 4px; border-radius: 4px;
  background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-11);
}
.dsr-palette__tag.is-current { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-palette__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-palette__enter { flex: none; width: 14px; text-align: right; color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11); }
.dsr-palette__foot {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 9px 14px; background: var(--dsr-inset); border-top: 1px solid var(--dsr-line-soft);
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11);
}
.dsr-palette__keys { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
.dsr-palette__keys kbd, .dsr-palette__hint kbd {
  padding: 0 4px; border: 1px solid var(--dsr-line); border-radius: 4px;
  background: color-mix(in srgb, var(--dsr-text) 4%, transparent); font: inherit;
}
.dsr-palette__target {
  flex: none; display: flex; align-items: center; gap: 6px; padding: 6px 13px;
  border-bottom: 1px solid var(--dsr-line-soft); background: color-mix(in srgb, var(--dsr-accent) 6%, transparent);
  color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11);
}
.dsr-palette__target span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-palette__new { border: 1px solid color-mix(in srgb, var(--dsr-accent) 20%, transparent); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); margin-bottom: 4px; }
.dsr-palette__new.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 34%, transparent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-palette__new.is-disabled { opacity: .64; }
.dsr-palette__newmark { color: var(--dsr-accent) !important; background: color-mix(in srgb, var(--dsr-accent) 12%, transparent) !important; }
.dsr-palette__livedot {
  flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-green);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 14%, transparent);
}
.dsr-palette__footleft { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsr-palette__footscope {
  flex: none; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  height: 17px; padding: 0 5px; border-radius: 5px;
  background: color-mix(in srgb, var(--dsr-accent) 12%, transparent);
  color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11);
}

/* The @ picker: workspaces that still hold sessions, offered above the rows. */
.dsr-palette__scopes {
  flex: none; display: flex; align-items: center; gap: 5px; padding: 8px 14px;
  border-bottom: 1px solid var(--dsr-line-soft);
  overflow-x: auto; scrollbar-width: none;
}
.dsr-palette__scopes::-webkit-scrollbar { display: none; }
.dsr-palette__scopeslabel { flex: none; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .04em; }
.dsr-palette__scope {
  flex: none; display: inline-flex; align-items: center; gap: 5px; height: 23px; padding: 0 8px;
  border: 1px solid var(--dsr-line); border-radius: 7px; background: transparent;
  color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease, background-color 120ms ease;
}
.dsr-palette__scope:hover {
  color: var(--dsr-accent);
  border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line));
  background: color-mix(in srgb, var(--dsr-accent) 8%, transparent);
}
.dsr-palette__scope[data-scope-kind="filter"] {
  color: var(--dsr-accent);
  border-color: color-mix(in srgb, var(--dsr-accent) 28%, var(--dsr-line));
  background: color-mix(in srgb, var(--dsr-accent) 6%, transparent);
}
.dsr-palette__scopename { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-palette__scopecount { color: var(--dsr-muted); font-variant-numeric: tabular-nums; }

/* ---- floating session tree (Alt+Shift+T) ---------------------------------
   The Sidebar tab stays the persistent home; this is the same PiTreeView in a
   centered modal so the tree can be read without docking the right column. */
.dsr-treepopup {
  position: fixed; inset: 0; z-index: 89;
  display: flex; align-items: flex-start; justify-content: center;
  padding: 9vh 16px 24px;
  contain: layout paint;
}
.dsr-treepopup__veil {
  position: absolute; inset: 0;
  background: color-mix(in srgb, #101828 30%, transparent);
  backdrop-filter: blur(6px) saturate(1.05);
  -webkit-backdrop-filter: blur(6px) saturate(1.05);
  animation: dsr-fade 130ms ease-out;
}
.dsr-treepopup__panel {
  position: relative;
  width: min(760px, 100%);
  max-height: min(82vh, 780px);
  display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 14px;
  background: var(--dsr-bg);
  color: var(--dsr-text);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-dock-in 150ms cubic-bezier(.2,.8,.2,1);
}
.dsr-treepopup__head {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 14px; border-bottom: 1px solid var(--dsr-line-soft);
}
.dsr-treepopup__copy { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsr-treepopup__title {
  margin: 0; display: flex; align-items: center; gap: 7px;
  color: var(--dsr-text); font: var(--dsw-font-s-14, var(--dsw-font-xs-13));
}
.dsr-treepopup__title svg { color: var(--dsr-accent); }
.dsr-treepopup__sub {
  margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11);
}
.dsr-treepopup__acts { flex: none; display: flex; align-items: center; gap: 6px; }
.dsr-treepopup__open {
  height: 28px; padding: 0 10px; border: 1px solid var(--dsr-line); border-radius: 8px;
  background: transparent; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease, background-color 120ms ease;
}
.dsr-treepopup__open:hover {
  color: var(--dsr-accent);
  border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line));
  background: color-mix(in srgb, var(--dsr-accent) 8%, transparent);
}
.dsr-treepopup__body {
  flex: 1; min-height: 0; overflow: auto; padding: 12px 14px 0;
  display: flex; flex-direction: column; gap: 8px;
  scrollbar-gutter: stable;
}
.dsr-treepopup__body > .dsr-pi { flex: 1; min-height: 0; }
.dsr-treepopup__body .dsr-pi__legend { margin: 0 0 12px; }
.dsr-treepopup__empty {
  margin: 0; padding: 38px 14px; text-align: center; color: var(--dsr-muted); font: var(--dsw-font-xxs-12);
}
.dsr-treepopup button:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: 2px; }
@media (max-width: 640px) {
  .dsr-treepopup { padding: 4vh 8px 12px; }
  .dsr-treepopup__panel { max-height: 90vh; }
  .dsr-treepopup__open { display: none; }
}
@media (max-width: 760px) {
  .dsr-palette { padding: 8vh 10px 16px; }
  .dsr-palette__panel { max-height: 74vh; }
}
@media (max-width: 440px) {
  .dsr-palette__foot { flex-wrap: wrap; gap: 5px; }
  .dsr-palette__keys { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-tabbar *, .dsr-palette, .dsr-palette *, .dsr-treepopup, .dsr-treepopup *, .dsr-ws-dock *, .dsr-cv *, .dsr-page *, .dsr-settings * {
    animation: none !important; transition: none !important;
  }
}
`;
