// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Chapter files often carry their number in the title, which the list and the player already show in front of it

export function chapterName(title: string, number: number): string {
  const lead = title.match(/^\s*0*(\d+)\s*[-._:)]\s*(?=[^\s\d])/)
  return lead && Number(lead[1]) === number ? title.slice(lead[0].length) : title
}
