// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Names the iOS strings folder of each catalog in src/i18n.system.json, whose first catalog is the source language

// The first catalog of a language answers every region of it, so its folder carries the bare language. A later one carries its own region
function stringsFolders(texts) {
  const [[sourceLocale, source], ...translated] = Object.entries(texts)
  const taken = new Set([sourceLocale.split('_')[0]])
  const locales = {}
  for (const [locale, ios] of translated) {
    const language = locale.split('_')[0]
    locales[taken.has(language) ? locale.replace('_', '-') : language] = { ios }
    taken.add(language)
  }
  return { source, locales }
}

module.exports = { stringsFolders }
