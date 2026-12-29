// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Recent attempts to sign in to the account with their address and time, refused ones marked

import { useCallback, useEffect, useState } from 'react'
import { t } from '../../../i18n'
import { listSignIns, type SignInEvent } from '../../api/account'
import Button from '../Button'
import ListRow from '../ListRow'
import Section from '../Section'
import { formatShortDateTime } from './accountRules'

const PAGE = 5

export default function SignInsSection() {
  const [events, setEvents] = useState<SignInEvent[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(PAGE)

  const load = useCallback(async () => {
    try {
      setEvents(await listSignIns())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (events === null && !failed) return null

  return (
    <Section title={t('userSettings.signInHistory')}>
      {failed ? (
        <ListRow title={t('signIns.loadFailed')} trailing={<Button label={t('common.retry')} kind="secondary" compact onPress={() => void load()} />} />
      ) : null}
      {events?.length === 0 ? <ListRow title={t('signIns.empty')} disabled /> : null}
      {events?.slice(0, visible).map((event, index) => (
        <ListRow
          key={`${event.created_at}-${index}`}
          title={event.device || t('common.unknownDevice')}
          subtitle={event.ip}
          alert={event.succeeded ? undefined : t('signIns.failure')}
          value={formatShortDateTime(event.created_at)}
        />
      ))}
      {events && events.length > visible ? (
        <ListRow title={t('common.showMore')} icon="chevron-down" onPress={() => setVisible((count) => count + PAGE)} />
      ) : null}
    </Section>
  )
}
