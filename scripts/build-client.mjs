#!/usr/bin/env node
/**
 * Concatenate the framework-free core, the data controller, the CSS, and the
 * React surfaces into the single ModuleLoader bundle DSH serves to the Web
 * client. No bundler is needed because React is the only platform seed.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

function stripExports(source) {
  return source.replace(/^export\s+/gm, '');
}

const core = stripExports(readFileSync(join(root, 'src', 'core.mjs'), 'utf8'));
const workflow = stripExports(readFileSync(join(root, 'src', 'workflow.mjs'), 'utf8'));
const workspaceStyles = stripExports(readFileSync(join(root, 'src', 'workspace-css.mjs'), 'utf8'));
const splitCss = stripExports(readFileSync(join(root, 'src', 'split-css.mjs'), 'utf8'));
const styles = stripExports(readFileSync(join(root, 'src', 'styles.mjs'), 'utf8'));
const controller = stripExports(readFileSync(join(root, 'src', 'controller.mjs'), 'utf8'));
const ui = readFileSync(join(root, 'src', 'ui.js'), 'utf8');
const workflowCss = stripExports(readFileSync(join(root, 'src', 'workflow-css.mjs'), 'utf8'));
const workflowUi = readFileSync(join(root, 'src', 'workflow-ui.js'), 'utf8');
const workspaceUi = readFileSync(join(root, 'src', 'workspace-ui.js'), 'utf8');
const splitUi = readFileSync(join(root, 'src', 'split-ui.js'), 'utf8');

const bundle = [
  'window.__ModuleLoader__.load({',
  "  id: 'dsh-session-manager',",
  '  factory: (require) => {',
  '    var module = { exports: {} };',
  '    var exports = module.exports;',
  "    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });",
  "    const React = require('react');",
  '    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } = React;',
  '    const h = React.createElement;',
  '    const Fragment = React.Fragment;',
  '    // The left sidebar strip portals into the host workspace column; a host',
  '    // without the react-dom seed simply keeps the strip unrendered.',
  '    let ReactDOM = null;',
  "    try { ReactDOM = require('react-dom'); } catch (error) { ReactDOM = null; }",
  "    const createPortal = ReactDOM && typeof ReactDOM.createPortal === 'function' ? ReactDOM.createPortal : null;",
  '',
  '    // ---- core -------------------------------------------------------------',
  core,
  workflow,
  '',
  '    // ---- styles -----------------------------------------------------------',
  styles,
  workspaceStyles,
  splitCss,
  workflowCss,
  '',
  '    // ---- controller -------------------------------------------------------',
  controller,
  '',
  '    // ---- React surfaces ---------------------------------------------------',
  ui,
  workspaceUi,
  splitUi,
  workflowUi,
  '',
  '    exports.apply = apply;',
  '    exports.inject = inject;',
  "    if (globalThis.__DSR_TEST__ === true) exports.__components = { Dock, RadarPage, DetailPanel, SessionRow, PrefsMenu, EmptyRadar, UsageView, ActivityView, PageSearchView, SearchResultsPanel, SessionCard, WorkspaceBoard, HistorySessionCard, BulkBar, SessionTreeSection, SessionTree, SessionTreePopup, PiTreeView, PiTreeRow, GitTreePanel, TreePanel, PrefsSidebar, WorkspaceTabs, SessionDock, PinCurrentButton, SplitWorkspace, SplitPane, SplitEntryButton, SessionPalette, RelayDialog, WsRelayRow, WsPinRow, WsGroupHead, WsEmpty, SplitSettings, ArchiveSettings, WsRoundDiff, WsDiffFiles, RadarController, WsSplitPresets, WsPresetCard, WsPresetGlyph, SplitConversationSurface, SplitConversationHost, SplitConversationBoundary, SplitPaneNotice, SplitBoardBoundary, SessionLivePanel, SplitPanePanel };\n    if (globalThis.__DSR_TEST__ === true) exports.__treeHelpers = { piSubagentTraces, piScopeSessions, splitPaneLayout, splitPresetSpans, normalizeSplitPreset, splitPresetFromLayout, presetCells, focusSplitPane, retainConversationReference, SPLIT_NATIVE_SLOT };\n    if (globalThis.__DSR_TEST__ === true) exports.__paletteHelpers = { paletteMatches, paletteScore, paletteQueryOf, paletteWorkspaces, paletteFilterOf, paletteScopeToken, paletteScopeSuggestions, fuzzyHit, paletteNewCommandOf, paletteWorkspaceChoice };\n    if (globalThis.__DSR_TEST__ === true) exports.__shortcutHelpers = { SHORTCUT_DEFAULTS, shortcutPresentBinding, shortcutInfo, shortcutLabel, shortcutMatchesEvent, shortcutAllowsLegacyFind, shortcutIsPrimaryFindEvent };",
  '    return module.exports;',
  '  },',
  '});',
  '',
].join('\n');

mkdirSync(join(root, 'lib'), { recursive: true });
writeFileSync(join(root, 'lib', 'client.js'), bundle, 'utf8');
console.log('built lib/client.js:', bundle.length, 'bytes');
