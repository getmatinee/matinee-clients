// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Address of the profile picture of a saved account, which loads without a token and so also for an account that is not the active one

// Only a path the server names for a profile picture is joined to the server address, so a stored value can point nowhere else
export function profilePicture(profile: { baseUrl: string; avatarUrl?: string }): string | undefined {
  return profile.baseUrl && profile.avatarUrl?.startsWith('/api/avatars/') ? `${profile.baseUrl}${profile.avatarUrl}` : undefined
}
