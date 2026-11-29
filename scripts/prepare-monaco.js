#!/usr/bin/env node
/**
 * v173 — SELF-HOSTED MONACO (the "editor e error show hocche na" fix).
 *
 * @monaco-editor/react loads Monaco from cdn.jsdelivr.net by default. When
 * that CDN is slow/blocked (very common for the owner's network), the editor
 * never boots — no syntax colors, no TypeScript worker, NO ERROR MARKERS.
 *
 * This script copies the full monaco-editor distribution (loader, workers,
 * language contributions) from node_modules into public/monaco/vs so the
 * app serves its own editor assets forever, offline. Runs automatically via
 * the "prebuild" npm script; public/ is shipped into .next/standalone by the
 * deploy staging step (cp -r public .next/standalone/).
 */
const fs = require('fs')
const path = require('path')

const SRC = path.join(__dirname, '..', 'node_modules', 'monaco-editor', 'min', 'vs')
const DEST = path.join(__dirname, '..', 'public', 'monaco', 'vs')

function copyRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyRecursive(s, d)
    else fs.copyFileSync(s, d)
  }
}

try {
  if (!fs.existsSync(path.join(SRC, 'loader.js'))) {
    console.warn('[prepare-monaco] node_modules/monaco-editor missing — run "bun install" first (skipping copy)')
    process.exit(0)
  }
  // Fresh copy so stale files never linger after a version bump
  fs.rmSync(path.join(__dirname, '..', 'public', 'monaco'), { recursive: true, force: true })
  copyRecursive(SRC, DEST)
  const files = fs.readdirSync(DEST)
  console.log(`[prepare-monaco] self-hosted Monaco copied to public/monaco/vs (${files.length} entries, loader.js=${fs.existsSync(path.join(DEST, 'loader.js'))})`)
} catch (e) {
  console.error('[prepare-monaco] copy failed:', e.message)
  process.exit(0) // never break the build over editor assets
}
