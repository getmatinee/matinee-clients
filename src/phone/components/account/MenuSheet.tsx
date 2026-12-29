// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Action list in a bottom sheet, the phone's version of the web "More" menu on a collection page

import Sheet from '../Sheet'
import ListRow from '../ListRow'
import type { IconName } from '../Icon'

export interface MenuAction {
  label: string
  icon: IconName
  onPress: () => void
  danger?: boolean
}

// iOS refuses to present a modal or an alert while the sheet is still sliding out
const AFTER_CLOSE_MS = 350

export function afterClose(run: () => void): void {
  setTimeout(run, AFTER_CLOSE_MS)
}

export default function MenuSheet({
  visible,
  title,
  actions,
  onClose,
}: {
  visible: boolean
  title?: string
  actions: MenuAction[]
  onClose: () => void
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {actions.map((action) => (
        <ListRow
          key={action.label}
          title={action.label}
          icon={action.icon}
          danger={action.danger}
          onPress={() => {
            onClose()
            afterClose(action.onPress)
          }}
        />
      ))}
    </Sheet>
  )
}
