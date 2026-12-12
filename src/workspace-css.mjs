export const WORKSPACE_CSS = `
/* =====================================================================
   Session chrome: top tabs, right dock, split board, rewind, archive
   ===================================================================== */

body.dsr-has-tabs [class*="centerCol"],
body.dsr-has-tabs [class*="rightbarCol"] {
  padding-top: var(--dsr-tabbar-h, 38px);
}

/* Session marks are two glyphs, never two lines. */
.dsr-tabbar__mark, .dsr-tabbar__pickmark, .dsr-ws-row__mark, .dsr-ws-archive-row__mark,
.dsr-split-pane__mark, .dsr-split__pickmark, .dsr-split-empty__pickmark, .dsr-cv__mark {
  white-space: nowrap;
  letter-spacing: -.04em;
  line-height: 1;
}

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
  background:
    linear-gradient(to bottom, color-mix(in srgb, var(--dsr-bg) 92%, transparent), color-mix(in srgb, var(--dsr-bg) 78%, transparent));
  border-bottom: 1px solid var(--dsr-line-soft);
  backdrop-filter: blur(22px) saturate(1.15);
  -webkit-backdrop-filter: blur(22px) saturate(1.15);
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
.dsr-tabbar__list { flex: 1; min-width: 0; display: flex; align-items: flex-end; gap: 2px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; position: relative; }
.dsr-tabbar__list::-webkit-scrollbar { display: none; }
.dsr-tabbar__empty { align-self: center; padding: 0 10px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-tabbar__tab {
  position: relative;
  flex: 0 1 208px;
  min-width: 96px;
  max-width: 226px;
  height: 30px;
  margin-bottom: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px 0 8px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 9px 9px 0 0;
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
  border-color: var(--dsr-line);
  color: var(--dsr-text);
  box-shadow: inset 0 2px 0 var(--dsr-accent), 0 -6px 18px color-mix(in srgb, var(--dsr-bg) 55%, transparent);
}
.dsr-tabbar__tab.is-active::after { display: none; }
.dsr-tabbar__tab.is-split .dsr-tabbar__label { color: var(--dsr-text); }
.dsr-tabbar__tab.is-over { box-shadow: inset 2px 0 0 var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-tabbar__tab.is-dragging { opacity: 0.45; }
.dsr-tabbar__tab:focus-visible { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 45%, transparent); }
.dsr-tabbar__dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-tabbar__dot[data-tone="running"], .dsr-tabbar__dot[data-tone="unread"] { background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); }
.dsr-tabbar__dot[data-tone="tool"] { background: var(--dsr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-tabbar__dot[data-tone="approval"], .dsr-tabbar__dot[data-tone="question"] { background: var(--dsr-amber); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-amber) 13%, transparent); }
.dsr-tabbar__dot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-tabbar__live { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); animation: dsr-pulse 1.6s ease-out infinite; }
.dsr-tabbar__mark {
  flex: none;
  width: 19px;
  height: 19px;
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
  width: 17px;
  height: 17px;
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
.dsr-tabbar__tab:hover .dsr-tabbar__close, .dsr-tabbar__tab.is-active .dsr-tabbar__close { opacity: 1; }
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
  left: 34px;
  z-index: 70;
  width: min(340px, calc(100vw - 40px));
  max-height: 440px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 14px;
  background: color-mix(in srgb, var(--dsr-bg) 94%, transparent);
  backdrop-filter: blur(24px) saturate(1.2);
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
  border-radius: 18px;
  background: color-mix(in srgb, var(--dsr-bg) 90%, transparent);
  color: var(--dsr-text);
  backdrop-filter: blur(26px) saturate(1.2);
  -webkit-backdrop-filter: blur(26px) saturate(1.2);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-dock-in 190ms cubic-bezier(.2,.8,.2,1);
}
body:not(.dsr-has-tabs) .dsr-ws-dock { top: calc(var(--dsh-frame-top-clearance, 0px) + 6px); }
.dsr-ws-dock__resize { position: absolute; left: 0; top: 12px; bottom: 12px; width: 7px; z-index: 2; cursor: col-resize; }
.dsr-ws-dock__resize::after { content: ""; position: absolute; left: 2px; top: 40%; bottom: 40%; width: 3px; border-radius: 2px; background: var(--dsr-line); opacity: 0; transition: opacity 140ms ease; }
.dsr-ws-dock:hover .dsr-ws-dock__resize::after { opacity: 1; }
.dsr-ws-dock__head { display: flex; align-items: center; gap: 9px; padding: 13px 12px 10px 15px; }
.dsr-ws-dock__mark { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid var(--dsr-line); border-radius: 9px; color: var(--dsr-accent); }
.dsr-ws-dock__copy { flex: 1; min-width: 0; }
.dsr-ws-dock__title { margin: 0; font: var(--dsw-font-s-strong-14); letter-spacing: -.01em; }
.dsr-ws-dock__sub { margin: 2px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-ws-dock__acts { flex: none; display: flex; align-items: center; gap: 2px; }
.dsr-ws-dock__tabs {
  display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid var(--dsr-line-soft);
  overflow-x: auto; scrollbar-width: none; -ms-overflow-style: none;
}
.dsr-ws-dock__tabs::-webkit-scrollbar { display: none; }
.dsr-ws-dock__tab > span:first-child { white-space: nowrap; }
.dsr-ws-dock__tab {
  display: flex; flex: none; align-items: center; gap: 6px; height: 30px; padding: 0 9px; white-space: nowrap;
  border: 0; border-bottom: 2px solid transparent; background: transparent;
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); cursor: pointer;
}
.dsr-ws-dock__tab:hover { color: var(--dsr-text); }
.dsr-ws-dock__tab.is-active { color: var(--dsr-text); border-bottom-color: var(--dsr-accent); }
.dsr-ws-dock__tabcount { min-width: 16px; height: 15px; padding: 0 4px; display: grid; place-items: center; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-ws-dock__body { flex: 1; min-height: 0; overflow: auto; padding: 10px 10px 16px; }
.dsr-ws-dock__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 14px; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-dock__foottext { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dsr-ws-sectionhead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 4px 4px 7px; }
.dsr-ws-sectionhead__title { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; }
.dsr-ws-sectionhead__hint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dsr-ws-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 7px 7px 2px;
  border: 1px solid transparent;
  border-radius: 10px;
  transition: background-color 130ms ease, border-color 130ms ease;
}
.dsr-ws-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-row.is-current { background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); border-color: color-mix(in srgb, var(--dsr-accent) 14%, transparent); }
.dsr-ws-row.is-dragging { opacity: .45; }
.dsr-ws-row.is-over { box-shadow: inset 0 2px 0 var(--dsr-accent); }
.dsr-ws-row__handle { flex: none; width: 12px; display: grid; place-items: center; color: var(--dsr-muted); opacity: 0; cursor: grab; }
.dsr-ws-row:hover .dsr-ws-row__handle { opacity: .7; }
.dsr-ws-row__mark { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-row__mark[data-tone="running"], .dsr-ws-row__mark[data-tone="tool"] { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-row__mark[data-tone="approval"], .dsr-ws-row__mark[data-tone="question"] { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 10%, transparent); }
.dsr-ws-row__mark[data-tone="stalled"] { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 10%, transparent); }
.dsr-ws-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; }
.dsr-ws-row__line { display: flex; align-items: center; gap: 5px; min-width: 0; }
.dsr-ws-row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-text); font: var(--dsw-font-xxs-12); }
.dsr-ws-row__tag { flex: none; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-row__tag.is-split { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-row__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-row__acts { flex: none; display: flex; align-items: center; gap: 1px; opacity: 0; transition: opacity 120ms ease; }
.dsr-ws-row:hover .dsr-ws-row__acts, .dsr-ws-row.is-current .dsr-ws-row__acts { opacity: 1; }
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
.dsr-ws-link { padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-ws-link:hover { text-decoration: underline; }
.dsr-ws-link.is-danger { color: var(--dsr-red); }

.dsr-ws-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 34px 18px 28px; text-align: center; }
.dsr-ws-empty__glyph { width: 40px; height: 40px; display: grid; place-items: center; border: 1px dashed var(--dsr-line); border-radius: 50%; color: var(--dsr-muted); }
.dsr-ws-empty__title { margin: 2px 0 0; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-ws-empty__text { margin: 0; max-width: 260px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 17px; }

.dsr-ws-splitctl { padding: 0 4px 8px; display: flex; flex-direction: column; gap: 7px; }
.dsr-ws-splitctl__row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-ws-splitctl__label { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-seg { display: inline-flex; padding: 2px; border: 1px solid var(--dsr-line-soft); border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 3%, transparent); }
.dsr-ws-seg__item { height: 21px; padding: 0 8px; border: 0; border-radius: 5px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-ws-seg__item:hover { color: var(--dsr-text); }
.dsr-ws-seg__item.is-active { background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 1px 2px rgba(0,0,0,.08); }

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

/* ---- split board ---------------------------------------------------- */

/* The board is not a new shell: it is the session area, cut by dividers. Every
   surface stays transparent on purpose, so whatever the host paints behind the
   conversation - a wallpaper, a gradient, a texture - runs unbroken behind all
   the panes instead of restarting inside each one. */
.dsr-split { height: 100%; min-height: 0; display: flex; flex-direction: column; background: transparent; color: var(--dsr-text); --dsr-split-avoid: 0px; }
.dsr-split--empty { align-items: center; justify-content: center; }
/* The dock floats over the main area; the board keeps clear of it, but only as
   far as a third of its own width, past which the panes would be slivers. */
body.dsr-dock-open .dsr-split { --dsr-split-avoid: min(calc(var(--dsr-dock-w, 352px) + 22px), 30%); }

.dsr-split__grid {
  flex: 1; min-height: 0; display: grid;
  grid-template-columns: var(--dsr-track-cols, repeat(2, minmax(0, 1fr)));
  grid-template-rows: var(--dsr-track-rows, minmax(0, 1fr));
  gap: 0;
  padding: 8px calc(8px + var(--dsr-split-avoid)) 6px 8px;
  overflow: auto;
  background: transparent;
}
.dsr-split__grid.is-solo { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }

/* The dividers are the only thing the board adds: a hairline living in a
   draggable track, plain at rest and accent while hovered, focused or dragged. */
.dsr-split__divider { position: relative; min-width: 0; min-height: 0; z-index: 2; cursor: col-resize; touch-action: none; outline: none; }
.dsr-split__divider.is-h { cursor: row-resize; }
.dsr-split__divider::before { content: ""; position: absolute; border-radius: 999px; background: color-mix(in srgb, var(--dsr-text) 16%, transparent); transition: background-color 130ms ease; }
.dsr-split__divider:not(.is-h)::before { top: 4px; bottom: 4px; left: 50%; width: 1px; transform: translateX(-.5px); }
.dsr-split__divider.is-h::before { left: 4px; right: 4px; top: 50%; height: 1px; transform: translateY(-.5px); }
.dsr-split__divider:hover::before, .dsr-split__divider:focus-visible::before { background: color-mix(in srgb, var(--dsr-accent) 62%, transparent); }
.dsr-split__divider:not(.is-h):hover::before, .dsr-split__divider:not(.is-h):focus-visible::before { width: 2px; margin-left: -.5px; }
.dsr-split__divider.is-h:hover::before, .dsr-split__divider.is-h:focus-visible::before { height: 2px; margin-top: -.5px; }
.dsr-split__grid.is-resizing .dsr-split__divider::before { background: var(--dsr-accent); }
.dsr-split__grid.is-resizing, .dsr-split__grid.is-resizing * { cursor: col-resize; user-select: none; }
.dsr-split__grid.is-solo .dsr-split__divider { display: none; }

/* A pane is the host conversation and nothing else: no frame, no header, no
   status strip. Focus and the four state tones are drawn on the pane's own edges
   with pseudo elements, so the conversation keeps every pixel it would have. */
.dsr-split-pane { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: transparent; outline: none; }
.dsr-split-pane.is-focused { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsr-accent) 32%, transparent); }
.dsr-split-pane::after { content: ""; position: absolute; inset: 0 0 auto; height: 2px; pointer-events: none; background: transparent; transition: background-color 160ms ease; }
.dsr-split-pane.is-focused::after { background: linear-gradient(90deg, color-mix(in srgb, var(--dsr-accent) 60%, transparent), transparent 70%); }
.dsr-split-pane[data-ring="stalled"]::after { background: var(--dsr-red); }
.dsr-split-pane[data-ring="review"]::after { background: var(--dsr-review); }
.dsr-split-pane[data-ring="wait"]::after { background: var(--dsr-amber); }
.dsr-split-pane__body { flex: 1; min-height: 0; position: relative; overflow: hidden; }
/* Every column keeps the host's own composer: nothing is shared, so a pane can
   approve, attach a file or pick a model exactly like the real conversation. */
.dsr-split-pane__slot { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dsr-split-pane__slot > * { flex: 1 1 auto; min-height: 0; min-width: 0; }
.dsr-split-pane__feed { height: 100%; overflow: auto; padding: 10px 12px 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.dsr-split-pane__loading, .dsr-split-pane__livefail { height: 100%; min-height: 140px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; color: var(--dsr-muted); text-align: center; font: var(--dsw-font-xxxs-11); }
.dsr-split-pane__livefail svg { color: var(--dsr-amber); }
.dsr-split-pane__livefail p { margin: 0; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); }
.dsr-split-pane__livefail code { max-width: 100%; overflow-wrap: anywhere; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split-pane__spinner { width: 18px; height: 18px; border: 2px solid color-mix(in srgb, var(--dsr-accent) 18%, transparent); border-top-color: var(--dsr-accent); border-radius: 50%; animation: dsr-spin .8s linear infinite; }
.dsr-split-pane__empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 18px; color: var(--dsr-muted); text-align: center; }
.dsr-split-pane__empty p { margin: 0; font: var(--dsw-font-xxxs-11); line-height: 17px; }
.dsr-split-turn { padding: 6px 7px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: color-mix(in srgb, var(--dsr-text) 1.6%, transparent); }
.dsr-split-turn.is-running { border-color: color-mix(in srgb, var(--dsr-accent) 22%, var(--dsr-line-soft)); }
.dsr-split-turn__head { display: flex; align-items: center; gap: 6px; margin-bottom: 3px; }
.dsr-split-turn__idx { color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-split-turn__state { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split-turn__state.is-running { color: var(--dsr-accent); }
.dsr-split-turn__state.is-error { color: var(--dsr-red); }
.dsr-split-turn__time { margin-left: auto; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-split-turn__say { display: flex; gap: 5px; margin: 0 0 2px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-split-turn__say.is-user { color: var(--dsr-text); }
.dsr-split-turn__say.is-live { color: var(--dsr-muted); font-style: italic; }
.dsr-split-turn__who { flex: none; width: 20px; height: 14px; display: grid; place-items: center; border-radius: 3px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split-turn__say.is-user .dsr-split-turn__who { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-split-turn__diff { display: flex; align-items: center; gap: 6px; margin-top: 4px; padding-top: 4px; border-top: 1px dashed var(--dsr-line-soft); font: var(--dsw-font-xxxs-11); }
.dsr-split-turn__plus { color: var(--dsr-green); }
.dsr-split-turn__minus { color: var(--dsr-red); }
.dsr-split-turn__files { color: var(--dsr-muted); }
/* No panes yet: the one place the board still explains itself. */
.dsr-split-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 40px 24px; text-align: center; }
.dsr-split-empty__glyph { width: 62px; height: 62px; display: grid; place-items: center; border: 1px dashed var(--dsr-line); border-radius: 50%; color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); }
.dsr-split-empty__title { margin: 4px 0 0; font: var(--dsw-font-l-strong-16, var(--dsw-font-s-strong-14)); }
.dsr-split-empty__text { margin: 0; max-width: 440px; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); line-height: 20px; }
.dsr-split-empty__acts { display: flex; gap: 8px; margin-top: 8px; }
.dsr-split-empty__picks { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 14px; max-width: 560px; }
.dsr-split-empty__pick { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px; border: 1px solid var(--dsr-line); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-split-empty__pick:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-split-empty__pickmark { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 5px; background: var(--dsr-soft); font: var(--dsw-font-xxxs-strong-11); }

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

/* ---- rewind dialog -------------------------------------------------- */

.dsr-rollback { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 20px; background: rgba(10, 12, 16, .42); backdrop-filter: blur(7px); animation: dsr-fade 150ms ease-out; }
.dsr-rollback__panel { width: min(580px, calc(100vw - 32px)); max-height: min(86vh, 780px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsr-line); border-radius: 20px; background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 24px 80px rgba(0,0,0,.28), var(--dsw-shadow-lv3); animation: dsr-rollback-in 200ms cubic-bezier(.2,.8,.2,1); }
.dsr-rollback__head { flex: none; display: flex; align-items: flex-start; gap: 11px; padding: 17px 17px 12px 19px; }
.dsr-rollback__mark { flex: none; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); color: var(--dsr-accent); }
.dsr-rollback__mark.is-done { background: color-mix(in srgb, var(--dsr-green) 12%, transparent); color: var(--dsr-green); }
.dsr-rollback__mark.is-error { background: color-mix(in srgb, var(--dsr-red) 12%, transparent); color: var(--dsr-red); }
.dsr-rollback__copy { flex: 1; min-width: 0; }
.dsr-rollback__title { margin: 0; font: var(--dsw-font-m-strong-15, var(--dsw-font-s-strong-14)); letter-spacing: -.01em; }
.dsr-rollback__sub { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-rollback__body { flex: 1; min-height: 0; overflow: auto; padding: 4px 19px 16px; display: flex; flex-direction: column; gap: 12px; }
.dsr-rollback__flow { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsr-line-soft); border-radius: 10px; background: color-mix(in srgb, var(--dsr-text) 2%, transparent); }
.dsr-rollback__stop { display: flex; align-items: center; gap: 7px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__stopmark { width: 22px; height: 22px; display: grid; place-items: center; border-radius: 6px; background: var(--dsr-soft); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-rollback__stop.is-new .dsr-rollback__stopmark { background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-rollback__arrow { color: var(--dsr-muted); }
.dsr-rollback__check { display: flex; align-items: flex-start; gap: 9px; padding: 10px 11px; border: 1px solid var(--dsr-line); border-radius: 10px; cursor: pointer; transition: border-color 140ms ease, background-color 140ms ease; }
.dsr-rollback__check:hover { border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-rollback__check.is-disabled { cursor: default; opacity: .75; }
.dsr-rollback__check input { position: absolute; opacity: 0; }
.dsr-rollback__checkbox { flex: none; width: 16px; height: 16px; margin-top: 1px; display: grid; place-items: center; border: 1px solid var(--dsr-line); border-radius: 4px; background: var(--dsr-bg); color: transparent; }
.dsr-rollback__check input:checked + .dsr-rollback__checkbox { background: var(--dsr-accent); border-color: var(--dsr-accent); color: var(--dsw-alias-label-primary-inverted); }
.dsr-rollback__check input:focus-visible + .dsr-rollback__checkbox { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 30%, transparent); }
.dsr-rollback__checkcopy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsr-rollback__checkcopy strong { font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-rollback__checkcopy span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-rollback__files { border: 1px solid var(--dsr-line-soft); border-radius: 10px; overflow: hidden; }
.dsr-rollback__fileshead { width: 100%; display: flex; align-items: center; gap: 6px; padding: 8px 10px; border: 0; background: color-mix(in srgb, var(--dsr-text) 2.5%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; text-align: left; }
.dsr-rollback__plus { margin-left: auto; color: var(--dsr-green); }
.dsr-rollback__minus { color: var(--dsr-red); }
.dsr-rollback__filelist { max-height: 190px; overflow: auto; padding: 4px 6px 6px; }
.dsr-rollback__file { display: flex; align-items: center; gap: 6px; padding: 4px 4px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__filepath { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-rollback__filemeta { flex: none; color: var(--dsr-muted); }
.dsr-rollback__warnings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.dsr-rollback__warnings li { display: flex; gap: 6px; padding: 7px 9px; border-radius: 7px; background: color-mix(in srgb, var(--dsr-amber) 8%, transparent); color: var(--dsr-amber); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-rollback__warnings svg { flex: none; margin-top: 2px; }
.dsr-rollback__skipped { padding: 8px 10px; border: 1px dashed var(--dsr-line); border-radius: 8px; display: flex; flex-direction: column; gap: 4px; }
.dsr-rollback__skippedtitle { color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-rollback__skiprow { display: flex; gap: 6px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__skiprow code { color: var(--dsr-secondary); font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); }
.dsr-rollback__notice { display: flex; gap: 6px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-rollback__notice svg { flex: none; margin-top: 2px; }
.dsr-rollback__foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 11px 19px 15px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-rollback__foothint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__footacts { display: flex; align-items: center; gap: 7px; }
.dsr-rollback__running { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 34px 24px 40px; text-align: center; }
.dsr-rollback__spinner { width: 26px; height: 26px; border: 2px solid color-mix(in srgb, var(--dsr-accent) 20%, transparent); border-top-color: var(--dsr-accent); border-radius: 50%; animation: dsr-spin .8s linear infinite; }
.dsr-rollback__running p { margin: 0; font: var(--dsw-font-xxs-12); }
.dsr-rollback__runninghint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__result { display: flex; align-items: flex-start; gap: 10px; padding: 12px; border: 1px solid color-mix(in srgb, var(--dsr-green) 24%, var(--dsr-line-soft)); border-radius: 10px; background: color-mix(in srgb, var(--dsr-green) 5%, transparent); }
.dsr-rollback__resulticon { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-green) 12%, transparent); color: var(--dsr-green); }
.dsr-rollback__result strong { display: block; font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-rollback__result span { display: block; margin-top: 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-rollback__path { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); overflow-wrap: anywhere; }
.dsr-rollback__failed { padding: 8px 10px; border-radius: 8px; background: color-mix(in srgb, var(--dsr-red) 6%, transparent); }
.dsr-rollback__failed p { display: flex; gap: 6px; margin: 2px 0; color: var(--dsr-red); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__child { display: flex; align-items: center; gap: 8px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__child code { padding: 2px 6px; border-radius: 4px; background: var(--dsr-soft); color: var(--dsr-secondary); font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); }
.dsr-rollback__acts { display: flex; justify-content: flex-end; gap: 7px; padding-top: 4px; }
.dsr-rollback__errorbox { display: flex; align-items: flex-start; gap: 7px; padding: 10px 12px; border-radius: 9px; background: color-mix(in srgb, var(--dsr-red) 7%, transparent); color: var(--dsr-red); font: var(--dsw-font-xxxs-11); line-height: 16px; }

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
.dsr-ws-archivelist { display: flex; flex-direction: column; }
.dsr-ws-hint { margin: 0; padding: 8px 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-ws-keys { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 4px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-keys__group { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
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

/* tree polish */
.dsr-cv__noderow:hover { background: color-mix(in srgb, var(--dsr-text) 3.5%, transparent); }
.dsr-cv__round:hover { background: color-mix(in srgb, var(--dsr-text) 2.6%, transparent); }

/* ---- motion --------------------------------------------------------- */

@keyframes dsr-dock-in { from { opacity: 0; transform: translateX(10px) scale(.99); } to { opacity: 1; transform: none; } }
@keyframes dsr-pop { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes dsr-rollback-in { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity: 1; transform: none; } }
@keyframes dsr-spin { to { transform: rotate(360deg); } }
@keyframes dsr-split-sweep { from { background-position: -60% 0; } to { background-position: 160% 0; } }

/* ---- responsive ----------------------------------------------------- */

@media (max-width: 1080px) {
  .dsr-tabbar__tab { flex-basis: 168px; }
  .dsr-tabbar__working { display: none; }
}
@media (max-width: 860px) {
  .dsr-tabbar { padding-right: 10px; }
  .dsr-tabbar__tab { flex-basis: 132px; min-width: 92px; }
  .dsr-tabbar__mark { display: none; }
  .dsr-tabbar__empty { max-width: 45vw; }
  .dsr-ws-dock { width: min(var(--dsr-dock-w, 352px), calc(100vw - 20px)); }
  .dsr-ws-policy__grid { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .dsr-tabbar__label { font-size: 11px; }
  .dsr-tabbar__tab { flex-basis: 112px; }
  .dsr-tabbar__right .dsr-tabbar__tool:first-child { display: none; }
  .dsr-ws-dock { right: 6px; bottom: 6px; border-radius: 14px; }
  .dsr-split__grid { padding: 6px; }
  .dsr-rollback { padding: 10px; }
  .dsr-rollback__panel { max-height: 92vh; }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-tabbar__live, .dsr-tabbar__pulse, .dsr-ws-policy__spinner, .dsr-rollback__spinner { animation: none !important; }
  .dsr-ws-dock, .dsr-tabbar__picker, .dsr-rollback__panel { animation: none !important; }
  .dsr-tabbar__tab, .dsr-ws-row, .dsr-split-pane, .dsr-ws-switch__thumb { transition: none !important; }
}


/* ---- tab bar: rings, review badge ------------------------------------ */

/* The light on a tab is the same language the dock speaks: green while the
   session works, red once a tool call runs past ten minutes, an amber outline
   for a finished round nobody has opened yet. */
.dsr-tabbar__tab[data-ring="review"] { box-shadow: inset 0 0 0 1.5px var(--dsr-review); border-color: transparent; }
.dsr-tabbar__tab[data-ring="review"].is-active { box-shadow: inset 0 2px 0 var(--dsr-accent), inset 0 0 0 1.5px var(--dsr-review); }
.dsr-tabbar__tab[data-ring="stalled"] { box-shadow: inset 0 2px 0 var(--dsr-red); }
.dsr-tabbar__tab[data-ring="stalled"] .dsr-tabbar__label { color: color-mix(in srgb, var(--dsr-red) 72%, var(--dsr-text)); }
.dsr-tabbar__tab.is-auto { background: color-mix(in srgb, var(--dsr-text) 2.6%, transparent); }
.dsr-tabbar__tab.is-auto .dsr-tabbar__mark { background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); color: color-mix(in srgb, var(--dsr-accent) 80%, var(--dsr-secondary)); }
.dsr-tabbar__live[data-ring="stalled"] { background: var(--dsr-red); animation: dsr-pulse 1.1s ease-out infinite; }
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
.dsr-mrelay__tips { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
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

/* ---- tree header / round actions ------------------------------------ */

.dsr-cv__roundacts { flex: none; display: flex; align-items: center; gap: 1px; }
.dsr-cv__roundrow:hover .dsr-cv__rewindbtn, .dsr-cv__rewindbtn:focus-visible { opacity: 1; }
.dsr-cv__roundrow:hover .dsr-cv__rewindbtn:hover { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 12%, transparent); }
@media (hover: none) { .dsr-cv__rewindbtn { opacity: .7; } }
.dsr-cv__mark {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent);
  color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11);
  letter-spacing: -.02em;
}
.dsr-cv__mark[data-kind="fork"] { background: color-mix(in srgb, var(--dsr-accent) 11%, transparent); color: var(--dsr-accent); }
.dsr-cv__mark[data-kind="subagent"] { background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-cv__statrow { display: flex; flex-wrap: wrap; gap: 5px; padding: 0; }
.dsr-cv__statchip { display: inline-flex; align-items: baseline; gap: 3px; height: 19px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 4%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-cv__statchip strong { color: var(--dsr-secondary); font-weight: 600; font-variant-numeric: tabular-nums; }

/* ---- chrome sizes -------------------------------------------------------
   This sheet ships after the page sheet, so the dock, the rail and the pin
   button keep their comfortable targets here: 30px icon buttons, one-line
   compact tabs whose counts belong to the active page only, and a 3px state
   rail on every row so a list of eight rows still reads at a glance. */
.dsr-ws-icon { width: 28px; height: 28px; border-radius: 8px; }
.dsr-ws-icon.is-lg { width: 32px; height: 32px; }
.dsr-ws-row { position: relative; }
.dsr-ws-row::before {
  content: ""; position: absolute; left: 0; top: 50%; width: 3px; height: 17px;
  transform: translateY(-50%); border-radius: 0 2px 2px 0; background: transparent;
  transition: background-color 160ms ease;
}
.dsr-ws-row[data-ring="run"]::before { background: var(--dsr-green); }
.dsr-ws-row[data-ring="stalled"]::before { background: var(--dsr-red); }
.dsr-ws-row[data-ring="review"]::before { background: var(--dsr-review); }
.dsr-ws-row[data-ring="wait"]::before { background: var(--dsr-amber); }
.dsr-ws-row { padding: 5px 7px 5px 2px; }
.dsr-ws-row__main { padding: 5px 6px 5px 2px; }
.dsr-ws-row__acts { gap: 2px; padding-right: 4px; opacity: .5; transition: opacity 130ms ease; }
.dsr-ws-row:hover .dsr-ws-row__acts, .dsr-ws-row.is-current .dsr-ws-row__acts, .dsr-ws-row__acts:focus-within { opacity: 1; }
.dsr-ws-dock__tab { height: 34px; display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; }
.dsr-ws-dock__tabcount { display: none; }
.dsr-ws-dock__tab.is-active .dsr-ws-dock__tabcount { display: grid; }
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
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; height: 27px; padding: 0 7px;
  border: 1px solid transparent; border-radius: 8px;
  background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-muted);
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}
.dsr-ws-search:hover { color: var(--dsr-secondary); }
.dsr-ws-search:focus-within {
  border-color: color-mix(in srgb, var(--dsr-accent) 45%, transparent);
  background: color-mix(in srgb, var(--dsr-bg) 80%, transparent);
  color: var(--dsr-secondary);
}
.dsr-ws-search input {
  flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: transparent;
  color: var(--dsr-text); font: var(--dsw-font-xxxs-11); caret-color: var(--dsr-accent);
}
.dsr-ws-search input::placeholder { color: var(--dsr-muted); }
.dsr-ws-search__clear {
  flex: none; width: 16px; height: 16px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 8%, transparent);
  color: var(--dsr-secondary); cursor: pointer;
}
.dsr-ws-search__clear:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 14%, transparent); }

.dsr-ws-scopes { flex: none; display: flex; align-items: center; gap: 2px; }
.dsr-ws-scope {
  height: 24px; padding: 0 6px; border: 1px solid transparent; border-radius: 7px;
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

.dsr-ws-grouphead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 4px 4px; }
.dsr-ws-grouphead__btn {
  min-width: 0; display: inline-flex; align-items: center; gap: 3px; padding: 2px 4px 2px 0;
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
.dsr-ws-groupnote {
  margin: 2px 4px 8px; padding: 8px 9px; border-radius: 8px;
  background: color-mix(in srgb, var(--dsr-text) 3%, transparent);
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px;
}

/* Counts fit on four tabs, so they stay visible instead of only on the open one. */
.dsr-ws-dock__tabcount { display: grid; }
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
  border-radius: 16px;
  background: color-mix(in srgb, var(--dsr-bg) 97%, transparent);
  color: var(--dsr-text);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-dock-in 150ms cubic-bezier(.2,.8,.2,1);
}
.dsr-palette__field {
  flex: none; display: flex; align-items: center; gap: 9px;
  padding: 12px 14px; border-bottom: 1px solid var(--dsr-line-soft);
  color: var(--dsr-muted);
}
.dsr-palette__field:focus-within { color: var(--dsr-accent); }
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
  border-color: color-mix(in srgb, var(--dsr-accent) 22%, transparent);
  background: color-mix(in srgb, var(--dsr-accent) 8%, transparent);
}
.dsr-palette__row::before {
  content: ""; position: absolute; left: 0; top: 50%; width: 3px; height: 18px;
  transform: translateY(-50%); border-radius: 0 2px 2px 0; background: transparent;
}
.dsr-palette__row[data-ring="run"]::before { background: var(--dsr-green); }
.dsr-palette__row[data-ring="stalled"]::before { background: var(--dsr-red); }
.dsr-palette__row[data-ring="review"]::before { background: var(--dsr-review); }
.dsr-palette__row[data-ring="wait"]::before { background: var(--dsr-amber); }
.dsr-palette__mark {
  flex: none; width: 24px; height: 24px; display: grid; place-items: center; border-radius: 7px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11);
}
.dsr-palette__mark[data-tone="running"], .dsr-palette__mark[data-tone="tool"] { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-palette__mark[data-tone="approval"], .dsr-palette__mark[data-tone="question"] { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 12%, transparent); }
.dsr-palette__mark[data-tone="stalled"] { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 12%, transparent); }
.dsr-palette__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-palette__title { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--dsr-text); font: var(--dsw-font-xxs-12); }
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
  padding: 8px 14px; border-top: 1px solid var(--dsr-line-soft);
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11);
}
.dsr-palette__keys { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
.dsr-palette__keys kbd, .dsr-palette__hint kbd {
  padding: 0 4px; border: 1px solid var(--dsr-line); border-radius: 4px;
  background: color-mix(in srgb, var(--dsr-text) 4%, transparent); font: inherit;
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
.dsr-palette__scopename { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-palette__scopecount { color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
@media (max-width: 760px) {
  .dsr-palette { padding: 8vh 10px 16px; }
  .dsr-palette__panel { max-height: 74vh; }
}
`;
