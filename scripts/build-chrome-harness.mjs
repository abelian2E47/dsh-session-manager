#!/usr/bin/env node
/**
 * Build the chrome harness page: the real client bundle against a hand-made
 * snapshot, plus both stylesheet modules, so the tab strip, dock, split board,
 * pi-style entry tree, private git tree, and settings can be looked at without a live host.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const styles = await import(pathToFileURL(path.join(root, 'src/styles.mjs')).href + '?t=' + Date.now());
const workspace = await import(pathToFileURL(path.join(root, 'src/workspace-css.mjs')).href + '?t=' + Date.now());
const workflow = await import(pathToFileURL(path.join(root, 'src/workflow-css.mjs')).href + '?t=' + Date.now());
const split = await import(pathToFileURL(path.join(root, 'src/split-css.mjs')).href + '?t=' + Date.now());
const js = read('test/chrome-harness.js').replace('__STATE__', () => read('test/visual-state.json'));
const html = read('test/visual-harness.template.html')
  .replace('__TOKENS__', () => read('test/visual-tokens.css'))
  .replace('__RADAR_CSS__', () => styles.RADAR_CSS + '\n' + workspace.WORKSPACE_CSS + '\n' + split.SPLIT_CSS + '\n' + workflow.WORKFLOW_CSS)
  .replace('__HARNESS_CSS__', () => read('test/visual-harness.css') + read('test/chrome-harness.css'))
  .replace('__SCRIPT__', () => js);

fs.writeFileSync(path.join(root, 'test/chrome-harness.html'), html, 'utf8');
console.log('built test/chrome-harness.html: ' + (html.length / 1024).toFixed(1) + ' KB');