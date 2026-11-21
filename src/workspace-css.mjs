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

.dsr-dockfab {
  position: fixed;
  top: calc(var(--dsh-frame-overlay-top, 20px) + 4px);
  right: 14px;
  z-index: 61;
  width: 34px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 1px solid var(--dsr-line);
  border-radius: 9px;
  background: color-mix(in srgb, var(--dsr-bg) 92%, transparent);
  color: var(--dsr-secondary);
  backdrop-filter: blur(16px);
  box-shadow: var(--dsw-shadow-lv2);
  cursor: pointer;
}
.dsr-dockfab:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 32%, var(--dsr-line)); }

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
.dsr-ws-dock__tabs { display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-ws-dock__tab {
  display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 9px;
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

.dsr-split { height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--dsw-alias-bg-base); color: var(--dsr-text); --dsr-split-avoid: 0px; }
.dsr-split--empty { align-items: center; justify-content: center; }
/* An open dock owns the right edge: keep the board's own controls out of it. */
body.dsr-dock-open .dsr-split { --dsr-split-avoid: calc(var(--dsr-dock-w, 352px) + 22px); }
.dsr-split__head { flex: none; display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 16px calc(20px + var(--dsr-split-avoid)) 12px 20px; border-bottom: 1px solid var(--dsr-line-soft); background: linear-gradient(to bottom, color-mix(in srgb, var(--dsw-alias-bg-layer-1) 72%, transparent), transparent); }
.dsr-split__headcopy { min-width: 0; }
.dsr-split__title { display: flex; align-items: center; gap: 8px; margin: 0; font: var(--dsw-font-l-strong-16, var(--dsw-font-s-strong-14)); letter-spacing: -.01em; }
.dsr-split__sub { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split__tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-split__nav { display: inline-flex; align-items: center; gap: 3px; padding: 2px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: color-mix(in srgb, var(--dsr-text) 3%, transparent); }
.dsr-split__navdot { width: 22px; height: 22px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; cursor: pointer; transition: color 130ms ease, background-color 130ms ease; }
.dsr-split__navdot:hover { background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-text); }
.dsr-split__navdot.is-focused { background: var(--dsr-bg); color: var(--dsr-text); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsr-accent) 40%, transparent), 0 1px 2px rgba(0,0,0,.08); }
.dsr-split__navdot[data-tone="running"], .dsr-split__navdot[data-tone="tool"] { color: var(--dsr-accent); }
.dsr-split__navdot[data-tone="approval"], .dsr-split__navdot[data-tone="question"] { color: var(--dsr-amber); }
.dsr-split__navdot[data-tone="stalled"] { color: var(--dsr-red); }
.dsr-split__hints { display: inline-flex; align-items: center; gap: 4px; }
.dsr-split__hints kbd { min-width: 17px; height: 17px; padding: 0 4px; display: inline-grid; place-items: center; border: 1px solid var(--dsr-line-soft); border-bottom-width: 2px; border-radius: 4px; background: var(--dsr-bg); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split__addwrap { position: relative; }
.dsr-split__picker { position: absolute; top: calc(100% + 6px); right: 0; z-index: 30; width: min(300px, calc(100vw - 40px)); max-height: 420px; overflow: auto; padding: 6px; border: 1px solid var(--dsr-line); border-radius: 12px; background: var(--dsr-bg); box-shadow: var(--dsw-shadow-lv3); animation: dsr-pop 140ms cubic-bezier(.2,.8,.2,1); }
.dsr-split__pickgroup { padding: 3px 0; }
.dsr-split__picklabel { display: block; padding: 4px 7px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-split__pickrow { width: 100%; display: flex; align-items: center; gap: 7px; padding: 6px 7px; border: 0; border-radius: 7px; background: transparent; color: var(--dsr-text); text-align: left; font: var(--dsw-font-xxs-12); cursor: pointer; }
.dsr-split__pickrow:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-split__pickmark { flex: none; width: 21px; height: 21px; display: grid; place-items: center; border-radius: 6px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-split__pickmeta { margin-left: auto; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split__pickempty { margin: 0; padding: 20px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-align: center; }
.dsr-split__grid { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(var(--dsr-split-cols, 2), minmax(0, 1fr)); grid-auto-rows: minmax(320px, 1fr); gap: 16px; padding: 16px calc(20px + var(--dsr-split-avoid)) 14px 20px; overflow: auto; }
.dsr-split__grid.is-solo { grid-template-columns: minmax(0, 1fr); }
.dsr-split__foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px calc(18px + var(--dsr-split-avoid)) 9px 18px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split__footacts { display: flex; align-items: center; gap: 12px; }
.dsr-split-pane {
  position: relative;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 15px;
  background: var(--dsr-bg);
  cursor: default;
  outline: none;
  transition: border-color 150ms ease, box-shadow 150ms ease, transform 150ms ease;
}
.dsr-split-pane:hover { border-color: color-mix(in srgb, var(--dsr-accent) 22%, var(--dsr-line)); }
.dsr-split-pane.is-focused { border-color: color-mix(in srgb, var(--dsr-accent) 52%, var(--dsr-line)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 12%, transparent), var(--dsw-shadow-lv2); }
.dsr-split-pane.is-running::before { content: ""; position: absolute; inset: 0 0 auto; height: 2px; background: linear-gradient(90deg, transparent, var(--dsr-accent), transparent); background-size: 60% 100%; animation: dsr-split-sweep 2.4s linear infinite; }
.dsr-split-pane__top { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 11px 11px 7px 13px; }
.dsr-split-pane__mark { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); white-space: nowrap; letter-spacing: -.04em; }
.dsr-split-pane__mark[data-tone="running"], .dsr-split-pane__mark[data-tone="tool"] { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 11%, transparent); }
.dsr-split-pane__mark[data-tone="approval"], .dsr-split-pane__mark[data-tone="question"] { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 11%, transparent); }
.dsr-split-pane__mark[data-tone="stalled"] { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 11%, transparent); }
.dsr-split-pane__copy { flex: 1 1 150px; min-width: 0; }
.dsr-split-pane__title { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-split-pane__sub { display: flex; align-items: center; gap: 4px; margin: 1px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-split-pane__dot { width: 5px; height: 5px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-split-pane__ws { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-split-pane__dot[data-tone="running"], .dsr-split-pane__dot[data-tone="unread"] { background: var(--dsr-green); }
.dsr-split-pane__dot[data-tone="tool"] { background: var(--dsr-accent); }
.dsr-split-pane__dot[data-tone="approval"], .dsr-split-pane__dot[data-tone="question"] { background: var(--dsr-amber); }
.dsr-split-pane__dot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-split-pane__acts { flex: none; display: flex; align-items: center; gap: 1px; margin-left: auto; }
.dsr-split-pane__acts .dsr-ws-icon { color: var(--dsr-secondary); }
.dsr-split-pane__acts .dsr-ws-icon.is-lg { width: 24px; height: 24px; }
.dsr-split-pane__acts .dsr-ws-icon:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 8%, transparent); }
.dsr-split-pane__acts .dsr-ws-icon:last-child:hover { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 10%, transparent); }
.dsr-split-pane__index { flex: none; width: 16px; height: 16px; display: grid; place-items: center; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-split-pane.is-focused .dsr-split-pane__index { background: var(--dsr-accent); color: var(--dsw-alias-label-primary-inverted); }
.dsr-split-pane__status { flex: none; display: flex; align-items: center; gap: 6px; margin: 0 12px 8px 14px; padding: 5px 8px; border-radius: 8px; background: color-mix(in srgb, var(--dsr-accent) 4.5%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); min-width: 0; }
.dsr-split-pane__status svg { flex: none; color: var(--dsr-accent); }
.dsr-split-pane__statuslabel { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-split-pane__stalled { flex: none; display: grid; place-items: center; color: var(--dsr-red); }
.dsr-split-pane__clock { flex: none; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.dsr-split-pane__metrics { flex: none; display: flex; align-items: center; gap: 12px; padding: 0 14px 10px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split-pane__metrics span { display: inline-flex; align-items: center; gap: 3px; }
.dsr-split-pane__metrics svg { opacity: .65; }
.dsr-split-pane__metrics strong { color: var(--dsr-secondary); font-weight: 600; font-variant-numeric: tabular-nums; }
.dsr-split-pane__metrics .is-add { color: var(--dsr-green); }
.dsr-split-pane__metrics .is-del { color: var(--dsr-red); }
.dsr-split-pane__body { flex: 1; min-height: 0; position: relative; overflow: hidden; border-top: 1px solid var(--dsr-line-soft); }
.dsr-split-pane__feed { height: 100%; overflow: auto; padding: 10px 12px 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.dsr-split-pane__slot { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dsr-split-pane__slot > * { flex: 1 1 auto; min-height: 0; min-width: 0; }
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
.dsr-split-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 40px 24px; text-align: center; }
.dsr-split-empty__glyph { width: 62px; height: 62px; display: grid; place-items: center; border: 1px dashed var(--dsr-line); border-radius: 50%; color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); }
.dsr-split-empty__title { margin: 4px 0 0; font: var(--dsw-font-l-strong-16, var(--dsw-font-s-strong-14)); }
.dsr-split-empty__text { margin: 0; max-width: 440px; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); line-height: 20px; }
.dsr-split-empty__acts { display: flex; gap: 8px; margin-top: 8px; }
.dsr-split-empty__picks { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 14px; max-width: 560px; }
.dsr-split-empty__pick { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px; border: 1px solid var(--dsr-line); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-split-empty__pick:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-split-empty__pickmark { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 5px; background: var(--dsr-soft); font: var(--dsw-font-xxxs-strong-11); }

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

.dsr-diff { margin: 2px 0 3px 22px; }
.dsr-diff__strip { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dsr-diff__totals { display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 4%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-diff__plus { color: var(--dsr-green); font-variant-numeric: tabular-nums; }
.dsr-diff__minus { color: var(--dsr-red); font-variant-numeric: tabular-nums; }
.dsr-diff__chip { display: inline-flex; align-items: center; gap: 3px; height: 18px; max-width: 150px; padding: 0 6px; border: 1px solid var(--dsr-line-soft); border-radius: 5px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__chip:hover { border-color: color-mix(in srgb, var(--dsr-accent) 28%, var(--dsr-line)); color: var(--dsr-accent); }
.dsr-diff__chipname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-diff__count { color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-diff__more { padding: 0 2px; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__more:hover { text-decoration: underline; }
.dsr-diff__files { display: flex; flex-direction: column; gap: 4px; margin-top: 5px; }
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
.dsr-cv__noderow { border-radius: 8px; padding: 3px 4px; transition: background-color 130ms ease; }
.dsr-cv__noderow:hover { background: color-mix(in srgb, var(--dsr-text) 3.5%, transparent); }
.dsr-cv__node.is-current > .dsr-cv__noderow { background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); box-shadow: inset 2px 0 0 var(--dsr-accent); }
.dsr-cv__round { position: relative; border-radius: 7px; padding: 2px 3px 2px 0; transition: background-color 130ms ease; }
.dsr-cv__round:hover { background: color-mix(in srgb, var(--dsr-text) 2.6%, transparent); }
.dsr-cv__idx { font-variant-numeric: tabular-nums; }
.dsr-cv__rounddetail { border-left: 1px solid var(--dsr-line-soft); padding-left: 8px; }
.dsr-cv__roundmeta { flex-wrap: wrap; }
.dsr-treefab { backdrop-filter: blur(14px); }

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
  .dsr-split__head { align-items: flex-start; }
  .dsr-split__grid { grid-template-columns: minmax(0, 1fr); }
  .dsr-ws-policy__grid { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .dsr-tabbar__label { font-size: 11px; }
  .dsr-tabbar__tab { flex-basis: 112px; }
  .dsr-tabbar__right .dsr-tabbar__tool:first-child { display: none; }
  .dsr-ws-dock { right: 6px; bottom: 6px; border-radius: 14px; }
  .dsr-split__head { padding: 12px 12px 9px; }
  .dsr-split__grid { padding: 10px; }
  .dsr-split__foot { padding: 6px 10px 8px; }
  .dsr-rollback { padding: 10px; }
  .dsr-rollback__panel { max-height: 92vh; }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-tabbar__live, .dsr-tabbar__pulse, .dsr-split-pane.is-running::before, .dsr-ws-policy__spinner, .dsr-rollback__spinner { animation: none !important; }
  .dsr-ws-dock, .dsr-tabbar__picker, .dsr-rollback__panel, .dsr-split__picker { animation: none !important; }
  .dsr-tabbar__tab, .dsr-ws-row, .dsr-split-pane, .dsr-ws-switch__thumb { transition: none !important; }
}

/* ---- tree header / round actions ------------------------------------ */

.dsr-cv__roundacts { flex: none; display: flex; align-items: center; gap: 1px; }
.dsr-cv__rewindbtn { opacity: 0; }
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
.dsr-cv__mark[data-kind="subagent"] { background: color-mix(in srgb, #4c7df0 12%, transparent); color: #3f6cd8; }
.dsr-cv__noderow { padding: 1px 2px; }
.dsr-cv__statrow { display: flex; flex-wrap: wrap; gap: 5px; padding: 2px 10px 7px; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-cv__statchip { display: inline-flex; align-items: baseline; gap: 3px; height: 19px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 4%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-cv__statchip strong { color: var(--dsr-secondary); font-weight: 600; font-variant-numeric: tabular-nums; }
.dsr-cv__rounddetail { background: color-mix(in srgb, var(--dsr-text) 2.2%, transparent); }
.dsr-cv__said { padding: 1px 0 1px; }
`;
