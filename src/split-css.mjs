/** Split view chrome. Panes themselves inherit the host's native conversation style. */
export const SPLIT_CSS = `
/* ---- split board ---------------------------------------------------- */

.dsr-split {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  color: var(--dsw-alias-label-primary, var(--dsr-text));
  background: var(--dsw-alias-bg-base, var(--dsr-bg));
  --dsr-split-avoid: 0px;
  --dsr-split-resize-cursor: col-resize;
}
.dsr-split--empty { align-items: center; justify-content: center; }

/* The floating dock overlays the conversation area; keep its width free of panes. */
body.dsr-dock-open .dsr-split__grid {
  --dsr-split-avoid: clamp(0px, calc(var(--dsr-dock-w, 352px) + 20px - var(--dsr-board-inset, 0px)), max(0px, 100% - 320px));
}

.dsr-split__grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: var(--dsr-track-cols, repeat(2, minmax(0, 1fr)));
  grid-template-rows: var(--dsr-track-rows, minmax(0, 1fr));
  gap: 0;
  padding: 0 var(--dsr-split-avoid) 0 0;
  overflow: auto;
  background: var(--dsw-alias-bg-base, var(--dsr-bg));
}
.dsr-split__grid.is-solo { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }

/* Only the separator belongs to this plugin: a native hairline at rest, accent on interaction. */
.dsr-split__divider {
  position: relative;
  min-width: 0;
  min-height: 0;
  z-index: 2;
  cursor: col-resize;
  touch-action: none;
  outline: none;
  background: var(--dsw-alias-bg-base, var(--dsr-bg));
}
.dsr-split__divider.is-h { cursor: row-resize; }
.dsr-split__divider::before {
  content: "";
  position: absolute;
  background: var(--dsw-alias-border-l3, var(--dsr-line-soft));
  transition: background-color 130ms ease;
}
.dsr-split__divider:not(.is-h)::before { top: 0; bottom: 0; left: 50%; width: 1px; transform: translateX(-.5px); }
.dsr-split__divider.is-h::before { left: 0; right: 0; top: 50%; height: 1px; transform: translateY(-.5px); }
.dsr-split__divider::after {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 3px;
  height: 24px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--dsw-alias-label-tertiary, var(--dsr-muted)) 46%, transparent);
  transition: background-color 130ms ease;
}
.dsr-split__divider.is-h::after { width: 24px; height: 3px; }
.dsr-split__divider:is(:hover, :focus-visible, :active)::after { background: var(--dsw-alias-brand-primary, var(--dsr-accent)); }
.dsr-split__divider:hover::before,
.dsr-split__divider:focus-visible::before,
.dsr-split__divider:active::before { background: color-mix(in srgb, var(--dsw-alias-brand-primary, var(--dsr-accent)) 68%, transparent); }
.dsr-split__divider:not(.is-h):hover::before,
.dsr-split__divider:not(.is-h):focus-visible::before { width: 2px; margin-left: -.5px; }
.dsr-split__divider.is-h:hover::before,
.dsr-split__divider.is-h:focus-visible::before { height: 2px; margin-top: -.5px; }
.dsr-split__grid.is-resizing .dsr-split__divider::before { background: var(--dsw-alias-brand-primary, var(--dsr-accent)); }
.dsr-split__grid.is-resizing,
.dsr-split__grid.is-resizing * { cursor: var(--dsr-split-resize-cursor); user-select: none; }
.dsr-split__grid.is-solo .dsr-split__divider { display: none; }

/* A pane paints the same base surface as the native conversation root. Inside
   it sits the host's embedded conversation, with the host's own typography,
   spacing, message stream, tool cards, composer and states. */
.dsr-split-pane {
  position: relative;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* Each pane is its own paint/layout island: streaming in one native
     conversation must not invalidate layout or repaint its neighbours. */
  contain: layout paint style;
  outline: none;
  background: var(--dsw-alias-bg-base, var(--dsr-bg));
}
.dsr-split-pane.is-focused { outline: 1px solid var(--dsr-selected-edge); outline-offset: -1px; }
.dsr-split-pane:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: -2px; }
.dsr-split-pane__slot {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.dsr-split-pane__notice {
  flex: 1;
  min-height: 140px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  color: var(--dsw-alias-label-secondary, var(--dsr-secondary));
  text-align: center;
  font: var(--dsw-font-xxs-12, 12px/18px system-ui, sans-serif);
}
.dsr-split-pane__notice.is-error svg { color: var(--dsr-amber); }
.dsr-split-pane__notice-title { margin: 0; color: var(--dsw-alias-label-primary, var(--dsr-text)); font-weight: 600; }
.dsr-split-pane__notice-detail { margin: 0; max-width: 360px; color: var(--dsw-alias-label-tertiary, var(--dsr-muted)); overflow-wrap: anywhere; }
.dsr-split-pane__retry {
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l3, var(--dsr-line));
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1, var(--dsr-bg));
  color: var(--dsw-alias-label-primary, var(--dsr-text));
  font: inherit;
  cursor: pointer;
}
.dsr-split-pane__retry:hover { border-color: var(--dsw-alias-brand-primary, var(--dsr-accent)); }
.dsr-split-pane__spinner {
  width: 18px;
  height: 18px;
  border: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary, var(--dsr-accent)) 18%, transparent);
  border-top-color: var(--dsw-alias-brand-primary, var(--dsr-accent));
  border-radius: 50%;
  animation: dsr-split-spin .8s linear infinite;
}
@keyframes dsr-split-spin { to { transform: rotate(360deg); } }

/* Empty board. Native panes are never rendered in this state. */
.dsr-split-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 40px 24px; text-align: center; }
.dsr-split-empty__glyph { width: 62px; height: 62px; display: grid; place-items: center; border: 1px dashed var(--dsr-line); border-radius: 50%; color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); }
.dsr-split-empty__title { margin: 4px 0 0; font: var(--dsw-font-l-strong-16, var(--dsw-font-s-strong-14)); }
.dsr-split-empty__text { margin: 0; max-width: 440px; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); line-height: 20px; }
.dsr-split-empty__acts { display: flex; gap: 8px; margin-top: 8px; }
.dsr-split-empty__picks { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 14px; max-width: 560px; }
.dsr-split-empty__pick { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px; border: 1px solid var(--dsr-line); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-split-empty__pick:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-split-empty__pickmark { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 5px; background: var(--dsr-soft); font: var(--dsw-font-xxxs-strong-11); }

@media (max-width: 620px) {
  .dsr-split-empty { padding: 28px 16px; }
  .dsr-split-empty__acts { flex-wrap: wrap; justify-content: center; }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-split-pane__spinner { animation: none; }
  .dsr-split__divider::before,
  .dsr-split__divider::after { transition: none; }
}
`;
