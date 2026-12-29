// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The page the trailer screen loads into its web view, and which addresses that view may open

// YouTube refuses a player without a referrer. The app id is sent, never the server address
export const TRAILER_ORIGIN = 'https://ch.matinee.mobile'

const PLAYER_HOSTS = ['www.youtube-nocookie.com', 'www.youtube.com', 'player.vimeo.com']

// embed comes from trailerEmbed, which only builds addresses of the two player hosts
export function trailerPage(embed: string): string {
  const src = embed.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return [
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head><body>',
    `<iframe src="${src}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`,
    '</body></html>',
  ].join('')
}

// The URL class of the platform misreads a host after an @, so it is not used here
const PLAIN_HTTPS = /^https:\/\/([a-z0-9.-]+)(\/[^?#]*)?(?:[?#]|$)/i

// Blocks links that would replace the page. Android does not ask for links inside the player frame
export function trailerMayOpen(url: string): boolean {
  if (url === 'about:blank' || url.startsWith('about:srcdoc')) return true
  const match = PLAIN_HTTPS.exec(url)
  if (!match) return false
  const host = match[1].toLowerCase()
  const path = match[2] ?? '/'
  if (`https://${host}` === TRAILER_ORIGIN) return true
  if (!PLAYER_HOSTS.includes(host)) return false
  return host !== 'www.youtube.com' || path.startsWith('/embed/')
}
