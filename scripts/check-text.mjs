// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Lints the app sources for text that bypasses the Txt wrapper or the theme fonts, and for a text key the catalogs do not have

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WRAPPERS = ['src/components/Txt.tsx', 'src/phone/components/Txt.tsx']
const THEMES = ['src/theme.ts', 'src/phone/theme.ts']
const IMPORT = /import\s*\{([^}]*)\}\s*from\s*'react-native'/g
const FONT = /\b(fontSize|fontFamily|fontWeight)\s*:/
const CATALOGS = 'src/i18n.catalogs.ts'
// Only literal keys can be checked, so a key built at runtime needs a table of literal keys
const TRANSLATE = /\bt\(\s*'([A-Za-z0-9_.]+)'/g

// Every catalog holds the same keys, so the entries of all of them give one set
export function catalogKeys(generated) {
  return new Set([...generated.matchAll(/^    '([A-Za-z0-9_.]+)': /gm)].map((m) => m[1]))
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length
}

// Without keys the translation rule is skipped
export function scanText(source, rel, keys) {
  const findings = []
  if (keys) {
    for (const m of source.matchAll(TRANSLATE)) {
      if (!keys.has(m[1])) findings.push({ line: lineOf(source, m.index), rule: 'unknown-key', message: `t('${m[1]}') names no key of the catalogs in ${CATALOGS}, so the screen shows the key` })
    }
  }
  if (!WRAPPERS.includes(rel)) {
    for (const m of source.matchAll(IMPORT)) {
      const names = m[1].split(',').map((n) => n.trim().split(/\s+as\s+/)[0])
      if (names.includes('Text')) findings.push({ line: lineOf(source, m.index), rule: 'raw-text', message: 'Text from react-native, use Txt' })
    }
  }
  if (!THEMES.includes(rel) && !WRAPPERS.includes(rel)) {
    source.split('\n').forEach((line, i) => {
      if (FONT.test(line)) findings.push({ line: i + 1, rule: 'font-literal', message: 'font size, family or weight outside the theme, use a Txt role' })
    })
  }
  return findings.sort((a, b) => a.line - b.line)
}

function sourceFiles() {
  const files = ['App.tsx']
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(rel)
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.ts$|\.generated\.ts$|i18n\.catalogs\.ts$/.test(entry.name)) files.push(rel)
    }
  }
  walk('src')
  return files
}

function main() {
  let total = 0
  let scanned = 0
  const keys = catalogKeys(fs.readFileSync(path.join(ROOT, CATALOGS), 'utf8'))
  for (const rel of sourceFiles()) {
    scanned++
    const shown = path.relative(process.cwd(), path.join(ROOT, rel))
    for (const f of scanText(fs.readFileSync(path.join(ROOT, rel), 'utf8'), rel, keys)) {
      total++
      console.error(`check-text: ${shown}:${f.line}: ${f.rule} ${f.message}`)
    }
  }
  if (total > 0) {
    console.error(`check-text: ${total} findings in ${scanned} files`)
    process.exit(1)
  }
  console.log(`check-text: ${scanned} files, all checks passed`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
