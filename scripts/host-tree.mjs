// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Finds host elements in a test-renderer tree by type, by props or by predicate, and marks a real component with a host element of its name

import React from 'react'

const describe = (match) => typeof match === 'string' ? `type ${match}` : typeof match === 'function' ? 'the predicate' : `props ${JSON.stringify(match)}`

function matcher(match) {
  if (typeof match === 'string') return (node) => node.type === match
  if (typeof match === 'function') return match
  return (node) => Object.entries(match).every(([key, value]) => node.props[key] === value)
}

export const all = (node, match) => node.queryAll(matcher(match), { includeSelf: true })

export function one(node, match) {
  const found = all(node, match)
  if (found.length !== 1) throw new Error(`Expected one host element with ${describe(match)}, found ${found.length}`)
  return found[0]
}

// The marker carries the component props without its ref, so a query reads the props the component received
export const marked = (type, Component) => ({ ref, ...props }) =>
  React.createElement(type, props, React.createElement(Component, { ref, ...props }))
