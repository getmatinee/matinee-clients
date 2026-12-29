// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Teaches the node test runner the extensionless imports, ES module .ts files, .tsx modules and attribute-free JSON imports Metro resolves for the app

import { existsSync, readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

registerHooks({
  load(url, context, next) {
    const { pathname } = new URL(url)
    if (pathname.endsWith('.json') && url.startsWith('file:') && !pathname.includes('/node_modules/') && context.importAttributes?.type !== 'json') {
      return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')}`, shortCircuit: true }
    }
    // Without a declared format Node parses every .ts file as CommonJS first and warns each time it has to reparse
    if (pathname.endsWith('.ts') && url.startsWith('file:') && !pathname.includes('/node_modules/')) {
      return next(url, { ...context, format: 'module-typescript' })
    }
    if (!pathname.endsWith('.tsx')) return next(url, context)
    const ts = require('typescript')
    const source = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    }).outputText
    return { format: 'module', source, shortCircuit: true }
  },
  resolve(specifier, context, next) {
    if (/\.[cm]?[jt]sx?$/.test(specifier)) return next(specifier, context)
    if (!specifier.startsWith('.')) {
      try {
        return next(specifier, context)
      } catch (error) {
        // Packages without an exports map, such as @expo/vector-icons, leave the extension to the bundler
        if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !specifier.includes('/')) throw error
        return next(`${specifier}.js`, context)
      }
    }
    const base = fileURLToPath(new URL(specifier, context.parentURL))
    for (const suffix of ['.ts', '.tsx', '/index.ts']) {
      if (existsSync(base + suffix)) return next(pathToFileURL(base + suffix).href, context)
    }
    return next(specifier, context)
  },
})
