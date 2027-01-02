// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Settings screen for the profile switch, UI language, TV app options, playback and subtitle appearance, Kids Mode with PIN and signing out
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import {
  Account,
  activateKidsMode,
  currentConnection,
  deactivateKidsMode,
  getAccount,
  getUserPreferences,
  setUserPreferences,
  updateAccountFields,
  UserPreferences,
} from '../api'
import { COVER_SIZE_MAX, COVER_SIZE_MIN, getTVSettings, TVSettings, updateTVSettings } from '../appSettings'
import { getLocale, setLocale, t } from '../i18n'
import { LOCALE_LABELS, SUPPORTED_LOCALES, type Locale } from '../locales'
import { colors, focus, radius, space } from '../theme'
import { pagePadding, safeMarginY } from '../layout'
import { dp } from '../scale'
import { PRIVACY_URL } from '../privacyPolicy'
import LanguagePicker, { ORIGINAL_AUDIO, type LanguageKind } from '../components/LanguagePicker'
import { languageName } from '../trackLanguage'
import { parseSubtitleAppearance, SUBTITLE_BACKGROUNDS, SUBTITLE_COLORS, type SubtitleAppearance } from '../subtitleAppearance'
import { COUNTDOWN_STEPS } from '../countdownSteps'
import ChoiceSheet from '../components/ChoiceSheet'
import Dialog from '../components/Dialog'
import FocusButton from '../components/FocusButton'
import FocusGuide from '../components/FocusGuide'
import FocusPressable from '../components/FocusPressable'
import FocusRow from '../components/FocusRow'
import NowPlayingChip from '../components/NowPlayingChip'
import OverlayScreen from '../components/OverlayScreen'
import PinDialog, { pinErrorText } from '../components/PinDialog'
import QRCode from '../components/QRCode'
import SubtitlePreview from '../components/SubtitlePreview'
import Txt from '../components/Txt'
import ValueRow from '../components/ValueRow'
import { useFirstFocusClaim } from '../hooks/useFirstFocusClaim'
import { useFocusPulse } from '../hooks/useFocusPulse'
import packageInfo from '../../package.json'

// onSignOut ends only the active profile, and the other profiles on the TV stay signed in, so the server is forgotten only with the last one
export default function SettingsScreen({
  onSignOut,
  otherProfiles = false,
  onSwitchProfile,
  onKidsModeChanged,
}: {
  onSignOut: () => void
  otherProfiles?: boolean
  onSwitchProfile: () => void
  onKidsModeChanged: () => void
}) {
  const [error, setError] = useState('')
  const [failedRow, setFailedRow] = useState('')
  const [tvSettings, setTVSettings] = useState<TVSettings | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [accountError, setAccountError] = useState('')
  const [prefs, setPrefs] = useState<UserPreferences | null>(null)
  const [prefsError, setPrefsError] = useState('')
  const [languagePicker, setLanguagePicker] = useState<LanguageKind | null>(null)
  const [languageRefocus, pulseLanguageFocus] = useFocusPulse()
  const pickedKindRef = useRef<LanguageKind>('audio')
  const [pinOpen, setPinOpen] = useState(false)
  const [page, setPage] = useState<PageId>('account')
  const [choosing, setChoosing] = useState<ChoiceId | null>(null)
  const [choiceRefocus, pulseChoiceFocus] = useFocusPulse()
  const [kidsRefocus, pulseKidsFocus] = useFocusPulse()
  const chosenRef = useRef<ChoiceId>('language')
  const [pinError, setPinError] = useState('')
  const [kidsBusy, setKidsBusy] = useState(false)
  const prefsBusyRef = useRef(false)
  const info = currentConnection()
  const loadPrefs = () => {
    setPrefsError('')
    getUserPreferences()
      .then(setPrefs)
      .catch((err: any) => {
        setPrefs(null)
        setPrefsError(err?.message || t('common.error'))
      })
  }

  const loadAccount = () => {
    setAccountError('')
    getAccount()
      .then(setAccount)
      .catch((err: any) => setAccountError(err?.message || t('common.error')))
  }

  useEffect(() => {
    getTVSettings().then(setTVSettings)
    loadAccount()
    loadPrefs()
  }, [])

  // Every device of the account shares these, so a refused save puts the old value back
  const savePreference = async <K extends keyof UserPreferences>(field: K, value: UserPreferences[K]) => {
    if (!prefs) return
    const before = prefs[field]
    setFailedRow('')
    setPrefs((now) => now && { ...now, [field]: value })
    try {
      await setUserPreferences({ [field]: value })
    } catch {
      setPrefs((now) => now && { ...now, [field]: before })
      setFailedRow(field)
    }
  }

  const togglePreference = async (field: 'auto_skip_intro' | 'autoplay_next') => {
    if (!prefs || prefsBusyRef.current) return
    prefsBusyRef.current = true
    await savePreference(field, !prefs[field])
    prefsBusyRef.current = false
  }

  const saveAccountField = async <K extends (typeof CONTENT_LANGUAGE_FIELDS)[LanguageKind] | 'subtitles_when_foreign_audio'>(field: K, value: Account[K]) => {
    const before = account?.[field]
    setFailedRow('')
    setAccount((now) => now && { ...now, [field]: value })
    try {
      setAccount(await updateAccountFields({ [field]: value }))
    } catch {
      setAccount((now) => now && { ...now, [field]: before })
      setFailedRow(field)
    }
  }

  const activateKids = async () => {
    setKidsBusy(true)
    setFailedRow('')
    try {
      await activateKidsMode()
      onKidsModeChanged()
    } catch {
      setFailedRow('kids')
    } finally {
      setKidsBusy(false)
    }
  }

  const submitPin = async (pin: string) => {
    setKidsBusy(true)
    setPinError('')
    try {
      await deactivateKidsMode(pin)
      setPinOpen(false)
      onKidsModeChanged()
    } catch (err) {
      setPinError(pinErrorText(err))
    } finally {
      setKidsBusy(false)
    }
  }

  const languageLabel = (code: string | null | undefined, kind: LanguageKind) => {
    if (!code) return t(kind === 'audio' ? 'lang.auto' : 'player.subtitlesOff')
    if (code === ORIGINAL_AUDIO) return t('common.originalLanguage')
    return languageName(code)
  }

  const openLanguagePicker = (kind: LanguageKind) => {
    pickedKindRef.current = kind
    setLanguagePicker(kind)
  }

  const closeLanguagePicker = () => {
    setLanguagePicker(null)
    pulseLanguageFocus()
  }

  const closePin = () => {
    setPinOpen(false)
    setPinError('')
    pulseKidsFocus()
  }

  const patchTV = async (patch: Partial<TVSettings>) => {
    setTVSettings(await updateTVSettings(patch))
  }

  const chooseLanguage = async (locale: Locale) => {
    setError('')
    setLocale(locale)
    try {
      await updateAccountFields({ ui_language: locale })
    } catch (err: any) {
      setError(err?.message || t('common.error'))
    }
  }

  const countdown = prefs?.autoplay_countdown_seconds ?? 10
  const uiSoundsOn = tvSettings?.uiSounds ?? true
  const volumeLevelingOn = tvSettings?.volumeLeveling ?? true
  const appearance = parseSubtitleAppearance(prefs)
  // Children must not reach the adult settings or Sign out while the account that says whether Kids mode is on has not loaded
  const adult = account != null && !account.kids_mode_active

  const openChoice = (id: ChoiceId) => {
    chosenRef.current = id
    setChoosing(id)
  }
  const closeChoice = () => {
    setChoosing(null)
    pulseChoiceFocus()
  }
  const refocus = (id: ChoiceId) => choiceRefocus && chosenRef.current === id

  const coverLabel = (step: number) => (step === 0 ? t('tv.settingsCoverSizeDefault') : step > 0 ? `+${step}` : `${step}`)
  const coverSteps = Array.from({ length: COVER_SIZE_MAX - COVER_SIZE_MIN + 1 }, (_, index) => COVER_SIZE_MIN + index)
  const seconds = (count: number) => `${count} ${t('common.seconds')}`
  const appearanceSheet = <K extends keyof SubtitleAppearance>(field: K, label: string, values: readonly UserPreferences[K][], prefix: string) => (
    <ChoiceSheet
      heading={label}
      choices={values.map((value) => ({ value: value as string, label: t(`${prefix}.${value}`) }))}
      selected={appearance[field] as string}
      preview={<View style={styles.sheetPreview}><SubtitlePreview appearance={appearance} /></View>}
      onSelect={(value) => void savePreference(field, value as UserPreferences[K])}
      onClose={closeChoice}
    />
  )
  const sheets: Record<ChoiceId, () => ReactNode> = {
    language: () => (
      <ChoiceSheet
        heading={t('common.language')}
        choices={SUPPORTED_LOCALES.map((locale) => ({ value: locale, label: LOCALE_LABELS[locale] }))}
        selected={getLocale()}
        onSelect={(locale) => void chooseLanguage(locale)}
        onClose={closeChoice}
      />
    ),
    countdown: () => (
      <ChoiceSheet
        heading={t('account.autoplayCountdown')}
        choices={COUNTDOWN_STEPS.map((step) => ({ value: step, label: seconds(step) }))}
        selected={countdown}
        onSelect={(step) => void savePreference('autoplay_countdown_seconds', step)}
        onClose={closeChoice}
      />
    ),
    cover: () => (
      <ChoiceSheet
        heading={t('tv.settingsCoverSize')}
        choices={coverSteps.map((step) => ({ value: step, label: coverLabel(step) }))}
        selected={tvSettings?.coverSizeStep ?? 0}
        onSelect={(step) => void patchTV({ coverSizeStep: step })}
        onClose={closeChoice}
      />
    ),
    privacy: () => (
      <Dialog
        title={t('settingsAbout.privacy')}
        onBack={closeChoice}
        actions={<FocusButton label={t('common.close')} onPress={closeChoice} hasTVPreferredFocus />}
      >
        <View style={styles.privacyCode}>
          <QRCode value={PRIVACY_URL} />
          <Txt variant="secondary">{PRIVACY_URL.replace('https://', '')}</Txt>
        </View>
      </Dialog>
    ),
    subtitle_size: () => appearanceSheet('subtitle_size', t('account.subtitleSize'), SIZE_ORDER, 'subtitleSize'),
    subtitle_color: () => appearanceSheet('subtitle_color', t('account.subtitleColor'), SUBTITLE_COLORS, 'subtitleColor'),
    subtitle_background: () => appearanceSheet('subtitle_background', t('account.subtitleBackground'), SUBTITLE_BACKGROUNDS, 'subtitleBackground'),
  }

  const overlay = pinOpen ? (
    <PinDialog busy={kidsBusy} error={pinError} onSubmit={(pin) => void submitPin(pin)} onClose={closePin} />
  ) : languagePicker ? (
    <LanguagePicker
      kind={languagePicker}
      selected={account?.[CONTENT_LANGUAGE_FIELDS[languagePicker]] ?? ''}
      onSelect={(language) => void saveAccountField(CONTENT_LANGUAGE_FIELDS[languagePicker], language || null)}
      onClose={closeLanguagePicker}
    />
  ) : choosing ? (
    sheets[choosing]()
  ) : null

  const retry = (message: string, again: () => void) => <ValueRow label={message} value={t('common.retry')} onPress={again} />
  const appearanceRow = (field: keyof SubtitleAppearance, label: string, prefix: string) => (
    <ValueRow
      label={label}
      value={t(`${prefix}.${appearance[field]}`)}
      failed={failedRow === field}
      disabled={!prefs}
      hasTVPreferredFocus={refocus(field)}
      onPress={() => openChoice(field)}
    />
  )

  const content: Record<PageId, () => ReactNode> = {
    account: () => (
      <>
        <ValueRow label={t('phone.shellSwitchProfile')} value={info?.username} onPress={onSwitchProfile} />
        <ValueRow
          label={t('common.language')}
          hint={error || t('tv.settingsLanguageHint')}
          value={LOCALE_LABELS[getLocale()]}
          hasTVPreferredFocus={refocus('language')}
          onPress={() => openChoice('language')}
        />
        <ValueRow label={t(otherProfiles ? 'common.signOut' : 'tv.settingsSignOut')} value={info?.baseUrl.replace(/^https?:\/\//, '')} onPress={onSignOut} />
      </>
    ),
    playback: () => (
      <>
        {prefsError !== '' && retry(prefsError, loadPrefs)}
        <ValueRow
          label={t('player.autoplayNext')}
          on={Boolean(prefs?.autoplay_next)}
          failed={failedRow === 'autoplay_next'}
          disabled={!prefs}
          onPress={() => void togglePreference('autoplay_next')}
        />
        <ValueRow
          label={t('account.autoplayCountdown')}
          value={seconds(countdown)}
          failed={failedRow === 'autoplay_countdown_seconds'}
          disabled={!prefs?.autoplay_next}
          hasTVPreferredFocus={refocus('countdown')}
          onPress={() => openChoice('countdown')}
        />
        <ValueRow
          label={t('player.autoSkipIntro')}
          hint={t('tv.settingsAutoSkipIntroHint')}
          on={Boolean(prefs?.auto_skip_intro)}
          failed={failedRow === 'auto_skip_intro'}
          disabled={!prefs}
          onPress={() => void togglePreference('auto_skip_intro')}
        />
        <ValueRow
          label={t('account.volumeLeveling')}
          hint={`${t('account.volumeLevelingHint')} ${t('account.deviceAudioHint')}`}
          on={volumeLevelingOn}
          disabled={!tvSettings}
          onPress={() => void patchTV({ volumeLeveling: !volumeLevelingOn })}
        />
      </>
    ),
    languages: () => (
      <>
        <ValueRow
          label={t('userSettings.preferredAudio')}
          value={languageLabel(account?.preferred_audio_language, 'audio')}
          failed={failedRow === 'preferred_audio_language'}
          hasTVPreferredFocus={languageRefocus && pickedKindRef.current === 'audio'}
          onPress={() => openLanguagePicker('audio')}
        />
        <ValueRow
          label={t('userSettings.preferredSubtitles')}
          value={languageLabel(account?.preferred_subtitle_language, 'subtitle')}
          failed={failedRow === 'preferred_subtitle_language'}
          hasTVPreferredFocus={languageRefocus && pickedKindRef.current === 'subtitle'}
          onPress={() => openLanguagePicker('subtitle')}
        />
        <ValueRow
          label={t('userSettings.subtitlesForeignAudio')}
          on={Boolean(account?.subtitles_when_foreign_audio)}
          failed={failedRow === 'subtitles_when_foreign_audio'}
          disabled={!account?.preferred_audio_language}
          onPress={() => void saveAccountField('subtitles_when_foreign_audio', !account?.subtitles_when_foreign_audio)}
        />
        <GroupLabel>{t('account.subtitleAppearanceHeading')}</GroupLabel>
        {appearanceRow('subtitle_size', t('account.subtitleSize'), 'subtitleSize')}
        {appearanceRow('subtitle_color', t('account.subtitleColor'), 'subtitleColor')}
        {appearanceRow('subtitle_background', t('account.subtitleBackground'), 'subtitleBackground')}
      </>
    ),
    tv: () => (
      <>
        <ValueRow
          label={t('tv.settingsCoverSize')}
          value={coverLabel(tvSettings?.coverSizeStep ?? 0)}
          hasTVPreferredFocus={refocus('cover')}
          onPress={() => openChoice('cover')}
        />
        <ValueRow label={t('tv.settingsUiSounds')} hint={t('tv.settingsUiSoundsHint')} on={uiSoundsOn} onPress={() => void patchTV({ uiSounds: !uiSoundsOn })} />
        <ValueRow label={t('settingsAbout.privacy')} hasTVPreferredFocus={refocus('privacy')} onPress={() => openChoice('privacy')} />
      </>
    ),
    kids: () =>
      account?.kids_mode_active ? (
        <ValueRow label={t('kids.exitMode')} disabled={kidsBusy} hasTVPreferredFocus={kidsRefocus} onPress={() => setPinOpen(true)} />
      ) : account?.kids_profile_enabled ? (
        <>
          <ValueRow label={t('kids.activateMode')} disabled={kidsBusy} onPress={activateKids} />
          {failedRow === 'kids' && (
            <Txt variant="caption" color="error" style={styles.onRow}>
              {t('tv.kidsActivateFailed')}
            </Txt>
          )}
        </>
      ) : (
        <Txt variant="secondary" style={styles.onRow}>{t('tv.kidsNotConfigured')}</Txt>
      ),
  }
  const pages = PAGES.filter((entry) => adult || entry.id === 'kids')
  const shown = adult ? page : 'kids'
  const claimFocus = useFirstFocusClaim(account != null)

  return (
    <OverlayScreen overlay={overlay} style={styles.container}>
      <FocusRow style={styles.titleRow}>
        <Txt variant="display" numberOfLines={1} style={styles.title}>
          {t('topbar.settings')}
        </Txt>
        <NowPlayingChip />
      </FocusRow>
      {accountError !== '' && retry(accountError, loadAccount)}
      {account && (
        <View style={styles.columns}>
          <FocusGuide autoFocus style={styles.nav}>
            {pages.map((entry) => (
              <FocusPressable
                key={entry.id}
                onPress={() => setPage(entry.id)}
                onFocus={() => setPage(entry.id)}
                hasTVPreferredFocus={claimFocus && entry.id === shown}
                accessibilityState={{ selected: entry.id === shown }}
                style={[styles.navRow, entry.id === shown && styles.navShown]}
              >
                <Txt weight={entry.id === shown ? 'semibold' : undefined} color={entry.id === shown ? 'text' : 'textMuted'} numberOfLines={1}>
                  {t(entry.label)}
                </Txt>
              </FocusPressable>
            ))}
            <Txt variant="caption" style={styles.version}>{t('settingsAbout.version', { product: 'Matinee', version: packageInfo.version })}</Txt>
          </FocusGuide>
          <FocusGuide autoFocus style={styles.fill}>
            <ScrollView contentContainerStyle={styles.page}>{content[shown]()}</ScrollView>
          </FocusGuide>
        </View>
      )}
      {kidsBusy && !pinOpen && <View pointerEvents="none" style={styles.busyVeil} />}
    </OverlayScreen>
  )
}

type PageId = 'account' | 'playback' | 'languages' | 'tv' | 'kids'
type ChoiceId = 'language' | 'countdown' | 'cover' | 'privacy' | keyof SubtitleAppearance

const PAGES: { id: PageId; label: string }[] = [
  { id: 'account', label: 'common.account' },
  { id: 'playback', label: 'common.playback' },
  { id: 'languages', label: 'userSettings.languagesTab' },
  { id: 'tv', label: 'tv.settingsTvSection' },
  { id: 'kids', label: 'kids.mode' },
]

const CONTENT_LANGUAGE_FIELDS = { audio: 'preferred_audio_language', subtitle: 'preferred_subtitle_language' } as const

const SIZE_ORDER = ['small', 'medium', 'large', 'extra_large'] as const

function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <View style={styles.group}>
      <Txt variant="label">{children}</Txt>
      <View style={styles.groupLine} />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: pagePadding, paddingTop: safeMarginY },
  fill: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.lg },
  title: { flexShrink: 1, marginRight: space.xl },
  columns: { flex: 1, flexDirection: 'row', gap: space.xxl },
  nav: { width: dp(240), gap: space.xs },
  navRow: { minHeight: dp(56), justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.sm },
  navShown: { backgroundColor: colors.surfaceRaised },
  page: { gap: space.xs, paddingBottom: pagePadding },
  group: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md + focus.borderWidth, marginTop: space.lg, marginBottom: space.xs },
  groupLine: { flex: 1, height: dp(1), backgroundColor: colors.border },
  onRow: { paddingHorizontal: space.md + focus.borderWidth, paddingVertical: space.sm },
  version: { paddingHorizontal: space.md + focus.borderWidth, marginTop: space.lg },
  sheetPreview: { marginTop: -space.md, marginBottom: space.md },
  privacyCode: { alignItems: 'center', gap: space.md, marginTop: space.lg },
  busyVeil: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
})
