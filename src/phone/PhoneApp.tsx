// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Root of the phone and tablet app, the boot sequence, the tab bar and the page stack

import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ComponentType } from 'react'
import { AppState, Dimensions, Linking, Platform, StatusBar, View } from 'react-native'
import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { DefaultTheme, NavigationContainer, type LinkingOptions, type Theme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import Downloads from '../../modules/downloads'
import PhoneSystem from '../../modules/phone-system'
import {
  activateConnection,
  clearConnection,
  requestProfileUnlock,
  revokeProfile,
  revokeSignedOutTokens,
  setHandheldForm,
  currentConnection,
  ensureAssetToken,
  getAccount,
  getProfileAccount,
  getServerStatus,
  loadConnection,
  onConnectionRevoked,
  reportDeviceIdentity,
  saveSubtitleOffset,
  setSecureTokenStore,
  type Account,
  type Connection,
} from '../api'
import { handheldForm } from '../deviceIdentity'
import {
  forgetProfile,
  loadProfiles,
  orderedProfiles,
  profileConnection,
  profileKey,
  rememberProfile,
  setActiveProfile,
  setProfileTokenVault,
  unlockOutcome,
  updateProfile,
  type ProfileList,
  type SavedProfile,
  type UnlockOutcome,
} from '../profiles'
import { apiErrorStatus } from '../apiError'
import { checkServer, isServerOnline, onServerRecovered } from '../connectivity'
import { progressScope } from '../progressQueueCore'
import { clearScreenCaches } from '../screenCache'
import { loadStoredLocale, onLocaleChange, setLocale, setServerDateTime, t } from '../i18n'
import { fonts } from '../theme'
import { MusicPlayerProvider, clearSessionContext, keychainTokenStore, syncSessionContext } from '../audio'
import { loadAccountKids, startOfflineLayer } from '../offline'
import { importLegacyProgress, migrateLegacy } from './migrateLegacy'
import { launchLink, stateFromPath } from './deepLinks'
import { playerOrientation, type PageName, type RootStackParamList, type TabParamList } from './navigation'
import { navigationRef } from './navigationRef'
import { SessionContext, type SessionValue } from './session'
import { providerSignInLost } from './ssoSignIn'
import { ThemeProvider, isThemeName, useTheme } from './ThemeContext'
import { tabLabel, type Palette, type ThemeName } from './theme'
import { footChromeOf, setFootChrome, showToast } from './feedback'
import ToastHost from './components/ToastHost'
import { useDownloadMoments } from './downloadMoments'
import { flushOffsets } from './player/subtitleOffsets'
import BootScreen from './components/BootScreen'
import ProfilePicker from './components/account/ProfilePicker'
import Icon, { type IconName } from './components/Icon'
import MiniPlayer from './components/MiniPlayer'
import AlbumScreen from './screens/AlbumScreen'
import ArtistScreen from './screens/ArtistScreen'
import AudiobookScreen from './screens/AudiobookScreen'
import BookSeriesScreen from './screens/BookSeriesScreen'
import ConnectScreen from './screens/ConnectScreen'
import ConnectTvScreen from './screens/ConnectTvScreen'
import DetailScreen from './screens/DetailScreen'
import DownloadsScreen from './screens/DownloadsScreen'
import HomeScreen from './screens/HomeScreen'
import LibrariesScreen from './screens/LibrariesScreen'
import LibraryScreen from './screens/LibraryScreen'
import LoginScreen from './screens/LoginScreen'
import MoreScreen from './screens/MoreScreen'
import NowPlayingScreen from './screens/NowPlayingScreen'
import PersonScreen from './screens/PersonScreen'
import PlayerScreen from './screens/PlayerScreen'
import PlaylistScreen from './screens/PlaylistScreen'
import ProfilesScreen from './screens/ProfilesScreen'
import PlaylistsScreen from './screens/PlaylistsScreen'
import RegisterScreen from './screens/RegisterScreen'
import ResetPasswordScreen from './screens/ResetPasswordScreen'
import SearchScreen from './screens/SearchScreen'
import SeriesScreen from './screens/SeriesScreen'
import SettingsScreen from './screens/SettingsScreen'
import TrailerScreen from './screens/TrailerScreen'
import UserListScreen from './screens/UserListScreen'
import WatchlistScreen from './screens/WatchlistScreen'

// Set before the first loadConnection, which reads the token back from the Keychain. index.ts imports this file on Apple TV as well
if (Platform.OS === 'ios' && !Platform.isTV) setSecureTokenStore(keychainTokenStore)

// The tokens of the other saved profiles go to the Keychain as well, one item each
const profileKeychain = Platform.OS === 'ios' && !Platform.isTV ? PhoneSystem : null
if (profileKeychain) {
  setProfileTokenVault({
    read: (key) => profileKeychain.readProfileToken(key),
    write: (key, token) => profileKeychain.writeProfileToken(key, token),
    remove: (key) => profileKeychain.removeProfileToken(key),
  })
}

// The system splash stays until the boot screen has drawn its first frame, so the launch never shows an empty window
if (!Platform.isTV) {
  void SplashScreen.preventAutoHideAsync().catch(() => {})
  SplashScreen.setOptions({ duration: 200, fade: true })
}

if (!Platform.isTV) {
  const screen = Dimensions.get('screen')
  setHandheldForm(handheldForm(Platform.OS, (Platform as { isPad?: boolean }).isPad === true, Math.min(screen.width, screen.height)))
}

const Stack = createNativeStackNavigator<RootStackParamList>()
const Pages = createNativeStackNavigator<RootStackParamList>()
const Tab = createBottomTabNavigator<TabParamList>()

// Android keeps the page below visible while the full player is dragged down, iOS keeps its system sheet
const nowPlayingPresentation = Platform.OS === 'ios' ? 'modal' : 'transparentModal'
// The player paints its own background, so a dragged-down player shows the page and not the stack's background
const nowPlayingContent = Platform.OS === 'ios' ? undefined : { backgroundColor: 'transparent' }

const tabIcons: Record<keyof TabParamList, IconName> = {
  Home: 'home',
  Libraries: 'grid',
  Search: 'search',
  Downloads: 'download',
  More: 'menu',
}

// react-native-screens takes the iOS status bar from the screen options and ignores the StatusBar component, which still drives Android
const screenStatusBar = Platform.OS === 'ios'

const pages = {
  Library: LibraryScreen,
  Detail: DetailScreen,
  Series: SeriesScreen,
  Album: AlbumScreen,
  Artist: ArtistScreen,
  Audiobook: AudiobookScreen,
  BookSeries: BookSeriesScreen,
  Person: PersonScreen,
  Watchlist: WatchlistScreen,
  Playlists: PlaylistsScreen,
  Playlist: PlaylistScreen,
  UserList: UserListScreen,
  Settings: SettingsScreen,
} satisfies Record<PageName, ComponentType<never>>

// Bounded, since the system may never answer for the link and the navigator waits for it
const launchUrl = () => Promise.race([
  Linking.getInitialURL().catch(() => null),
  new Promise<null>((resolve) => setTimeout(() => resolve(null), 150)),
])

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['matinee://'],
  getInitialURL: launchLink(launchUrl),
  getStateFromPath: stateFromPath as LinkingOptions<RootStackParamList>['getStateFromPath'],
}

function stackOptions(colors: Palette) {
  return {
    headerShown: false,
    contentStyle: { backgroundColor: colors.background },
    statusBarStyle: screenStatusBar ? (colors.scheme === 'dark' ? 'light' : 'dark') : undefined,
  } as const
}

// Every tab keeps its own stack of pages, so the tab bar stays below a page and each tab remembers where it was
function tabStack(Start: ComponentType<never>) {
  return function TabStack() {
    const { colors } = useTheme()
    return (
      <Pages.Navigator screenOptions={stackOptions(colors)}>
        <Pages.Screen name="Start" component={Start as ComponentType} />
        {Object.entries(pages).map(([name, component]) => (
          <Pages.Screen key={name} name={name as PageName} component={component as ComponentType} />
        ))}
      </Pages.Navigator>
    )
  }
}

const HomeTab = tabStack(HomeScreen)
const LibrariesTab = tabStack(LibrariesScreen)
const SearchTab = tabStack(SearchScreen)
const DownloadsTab = tabStack(DownloadsScreen)
const MoreTab = tabStack(MoreScreen)

function Tabs() {
  const { colors } = useTheme()
  useDownloadMoments()
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primaryText,
        tabBarInactiveTintColor: colors.textSubtle,
        tabBarStyle: { backgroundColor: colors.scheme === 'light' ? colors.background : colors.surface, borderTopColor: colors.border },
        tabBarLabelStyle: tabLabel,
        tabBarAllowFontScaling: false,
        tabBarIcon: ({ color, size }) => <Icon name={tabIcons[route.name]} size={size} tint={color} />,
      })}
      tabBar={(props) => (
        <View>
          <MiniPlayer />
          <BottomTabBar {...props} />
        </View>
      )}
    >
      <Tab.Screen name="Home" component={HomeTab} options={{ title: t('nav.home') }} />
      <Tab.Screen name="Libraries" component={LibrariesTab} options={{ title: t('nav.libraries') }} />
      <Tab.Screen name="Search" component={SearchTab} options={{ title: t('tv.searchTitle') }} />
      <Tab.Screen name="Downloads" component={DownloadsTab} options={{ title: t('common.downloads') }} />
      <Tab.Screen name="More" component={MoreTab} options={{ title: t('phone.shellMore') }} />
    </Tab.Navigator>
  )
}

function Navigation({ session }: { session: SessionValue }) {
  const { colors } = useTheme()
  const navTheme = useMemo<Theme>(() => ({
    ...DefaultTheme,
    dark: colors.scheme === 'dark',
    colors: {
      ...DefaultTheme.colors,
      primary: colors.primaryText,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.primary,
    },
  }), [colors])

  useEffect(() => {
    const subscription = Downloads?.addListener('openDownloads', () => {
      if (navigationRef.isReady()) navigationRef.navigate('Tabs', { screen: 'Downloads', params: { screen: 'Start', pop: true } })
    })
    return () => subscription?.remove()
  }, [])

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      linking={session.connection ? linking : undefined}
      onStateChange={(state) => setFootChrome(footChromeOf(state?.routes[state.index]?.name))}
    >
      <StatusBar barStyle={colors.scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <Stack.Navigator screenOptions={stackOptions(colors)}>
        {session.connection ? (
          <>
            <Stack.Screen name="Tabs" component={Tabs} />
            <Stack.Screen name="ConnectTv" component={ConnectTvScreen} />
            <Stack.Screen name="Profiles" component={ProfilesScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Player" component={PlayerScreen} options={{ animation: 'fade', orientation: playerOrientation(Platform.OS), gestureEnabled: false, statusBarHidden: screenStatusBar || undefined }} />
            <Stack.Screen name="Trailer" component={TrailerScreen} />
            <Stack.Screen name="NowPlaying" component={NowPlayingScreen} options={{ presentation: nowPlayingPresentation, animation: 'slide_from_bottom', contentStyle: nowPlayingContent }} />
          </>
        ) : (
          <>
            <Stack.Screen name="Connect" component={ConnectScreen} initialParams={{ notice: session.notice }} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
            <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  )
}

// Subtitle offsets changed while the server was out of reach go to the account once it answers again
function flushSubtitleOffsets(): void {
  const connection = currentConnection()
  const scope = connection ? progressScope(connection.baseUrl, connection.userId) : null
  if (scope) void flushOffsets(scope, saveSubtitleOffset, (error) => apiErrorStatus(error) === 404).catch(() => {})
}

// The theme of the account wins, as on the web. Answers that arrive after a profile switch are ignored
async function syncServerContext(storedLocale: string | null, setTheme: (name: ThemeName) => void): Promise<Account | null> {
  const asked = currentConnection()
  const account = await loadAccountKids(getAccount).catch(() => null)
  const status = await getServerStatus().catch(() => null)
  if (currentConnection() !== asked) return null
  if (account && isThemeName(account.ui_theme)) setTheme(account.ui_theme)
  if (status) setServerDateTime(status.timezone ?? '', status.hour_format ?? '')
  const language = account?.ui_language || (!storedLocale && status?.default_language) || ''
  if (language) setLocale(language)
  return account
}

function Shell() {
  const { setTheme } = useTheme()
  const [booting, setBooting] = useState(true)
  const [connection, setConnection] = useState<Connection | null>(null)
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [profileList, setProfileList] = useState<ProfileList>({ active: null, profiles: [] })
  const [picking, setPicking] = useState(false)
  const [, forceRender] = useReducer((n: number) => n + 1, 0)
  const stopOffline = useRef<(() => void) | null>(null)
  // The token of the profile the device is leaving, which the server needs to apply the Kids mode rules of a switch
  const leavingToken = useRef<string | null>(null)

  useEffect(() => onLocaleChange(forceRender), [])

  // Phones stay portrait outside the player and tablets rotate, as in the Capacitor app
  useEffect(() => {
    void PhoneSystem?.lockPortrait().catch(() => {})
  }, [])

  const enter = useCallback(async (conn: Connection) => {
    const reachable = checkServer().then(isServerOnline, () => false)
    void reportDeviceIdentity()
    const fromServer = Promise.all([syncServerContext(await loadStoredLocale(), setTheme), ensureAssetToken()]).then(([found]) => found)
    // The native session goes first, since the downloader drops jobs of an account it does not know
    const [account] = await Promise.all([
      Promise.race([fromServer, reachable.then((online) => (online ? fromServer : null))]),
      syncSessionContext().catch(() => {}),
    ])
    if (!currentConnection()) return
    await rememberProfile(conn, account, true).catch(() => null)
    setProfileList(await loadProfiles())
    stopOffline.current?.()
    stopOffline.current = startOfflineLayer()
    setNotice(undefined)
    setPicking(false)
    setConnection(conn)
    flushSubtitleOffsets()
  }, [setTheme])

  // What the active account had running stops, so nothing of it plays or reports under the next one
  const leaveActive = useCallback(async () => {
    stopOffline.current?.()
    stopOffline.current = null
    clearScreenCaches()
    await clearSessionContext().catch(() => {})
  }, [])

  // With other profiles left the picker opens, and with none the connect page
  const afterLeaving = useCallback(async (message?: string) => {
    const list = await loadProfiles()
    setProfileList(list)
    setNotice(message)
    setConnection(null)
    setPicking(list.profiles.length > 0)
  }, [])

  const signOut = useCallback(async (message?: string) => {
    const active = currentConnection()
    const key = active ? profileKey(active) : null
    await leaveActive()
    await clearConnection().catch(() => {})
    leavingToken.current = null
    if (key) await forgetProfile(key).catch(() => {})
    await afterLeaving(message)
  }, [leaveActive, afterLeaving])

  // Refused tokens end only their profile, and the server then treats every Kids mode account of the device as the one being left
  useEffect(() => onConnectionRevoked(() => {
    const key = profileList.active
    leavingToken.current = null
    void leaveActive().then(async () => {
      if (key) await forgetProfile(key).catch(() => {})
      await afterLeaving(t('phone.shellSignedOut'))
    })
  }), [profileList.active, leaveActive, afterLeaving])

  const switchTo = useCallback(async (target: Connection) => {
    setBooting(true)
    try {
      await leaveActive()
      await activateConnection(target)
      await setActiveProfile(profileKey(target))
      leavingToken.current = target.deviceToken
      await enter(target)
    } finally {
      setBooting(false)
    }
  }, [leaveActive, enter])

  const chooseProfile = useCallback(async (profile: SavedProfile, pin: string): Promise<UnlockOutcome> => {
    const active = currentConnection()
    if (active && profileKey(active) === profile.key) {
      setPicking(false)
      if (!connection) await enter(active)
      return { kind: 'unlocked', kidsModeActive: profile.kidsModeActive }
    }
    const target = await profileConnection(profile)
    let outcome: UnlockOutcome
    try {
      outcome = target ? await requestProfileUnlock(target, pin, leavingToken.current).then(({ status, body }) => unlockOutcome(status, body)) : { kind: 'revoked' }
    } catch (error) {
      return { kind: 'failed', message: apiErrorStatus(error) == null ? t('connect.error') : (error as Error)?.message ?? '' }
    }
    if (outcome.kind === 'revoked') setProfileList(await forgetProfile(profile.key))
    if (outcome.kind === 'locked') setProfileList(await updateProfile(profile.key, { locked: outcome.message }))
    if (outcome.kind === 'unlocked' && target) await switchTo(target)
    return outcome
  }, [connection, enter, switchTo])

  const removeProfile = useCallback(async (profile: SavedProfile) => {
    const active = currentConnection()
    if (active && profileKey(active) === profile.key) {
      await signOut()
      return
    }
    const saved = await profileConnection(profile)
    if (saved) await revokeProfile(saved)
    setProfileList(await forgetProfile(profile.key))
  }, [signOut])

  // The picker shows the new account's name and PIN lock before the first switch to it
  const profileAdded = useCallback(async (added: Connection) => {
    const account = await getProfileAccount(added).catch(() => null)
    const saved = await rememberProfile(added, account, false)
    setProfileList(await loadProfiles())
    return saved
  }, [])

  // The picker's lock badge follows a PIN set or removed in the settings at once
  const profilePinChanged = useCallback(async (set: boolean) => {
    const active = currentConnection()
    const key = active ? profileKey(active) : null
    if (key) setProfileList(await updateProfile(key, { profilePinSet: set }))
  }, [])

  const profilePictureChanged = useCallback(async (avatarUrl: string | null) => {
    const active = currentConnection()
    const key = active ? profileKey(active) : null
    if (key) setProfileList(await updateProfile(key, { avatarUrl: avatarUrl ?? undefined }))
  }, [])

  useEffect(() => {
    const boot = async () => {
      await loadStoredLocale()
      const conn = (await loadConnection()) ?? (await migrateLegacy())
      await importLegacyProgress().catch(() => {})
      void revokeSignedOutTokens()
      leavingToken.current = conn?.deviceToken ?? null
      const list = await loadProfiles()
      setProfileList(list)
      const others = list.profiles.filter((profile) => !conn || profile.key !== profileKey(conn))
      // Devices that never had a second account open straight into it, without a picker or an unlock call
      if (others.length > 0) setPicking(true)
      else if (conn) await enter(conn)
      if (!(await providerSignInLost(await launchUrl()))) return
      if (conn || others.length > 0) showToast(t('phone.authInterrupted'), 'error')
      else setNotice(t('phone.authInterrupted'))
    }
    boot().catch(() => {}).finally(() => setBooting(false))
  }, [enter])

  useEffect(() => {
    const unsubscribe = onServerRecovered(() => {
      void loadStoredLocale().then((stored) => syncServerContext(stored, setTheme))
      flushSubtitleOffsets()
    })
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && currentConnection()) void checkServer()
    })
    // The server can still answer over the network that took over, so every change asks it instead of trusting the system
    const network = PhoneSystem?.addListener('networkChange', () => void checkServer())
    return () => {
      unsubscribe()
      subscription.remove()
      network?.remove()
    }
  }, [setTheme])

  const session = useMemo<SessionValue>(() => ({
    connection,
    notice,
    signedIn: enter,
    signOut,
    profiles: orderedProfiles(profileList),
    activeProfile: connection ? profileKey(connection) : profileList.active,
    chooseProfile,
    removeProfile,
    profileAdded,
    profilePinChanged,
    profilePictureChanged,
  }), [connection, notice, enter, signOut, profileList, chooseProfile, removeProfile, profileAdded, profilePinChanged, profilePictureChanged])

  // One frame after the layout, so the boot screen is on the glass before the splash fades away
  if (booting) return <BootScreen onShown={() => requestAnimationFrame(() => void SplashScreen.hideAsync().catch(() => {}))} />

  return (
    <SessionContext.Provider value={session}>
      {picking ? <ProfilePicker /> : <Navigation key={session.activeProfile ?? 'signed-out'} session={session} />}
      <ToastHost />
    </SessionContext.Provider>
  )
}

export default function PhoneApp() {
  const [fontsLoaded, fontError] = useFonts({
    [fonts.regular]: require('../../assets/fonts/SourceSans3-Regular.ttf'),
    [fonts.medium]: require('../../assets/fonts/SourceSans3-Medium.ttf'),
    [fonts.semibold]: require('../../assets/fonts/SourceSans3-Semibold.ttf'),
    [fonts.bold]: require('../../assets/fonts/SourceSans3-Bold.ttf'),
  })
  if (!fontsLoaded && !fontError) return null
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <MusicPlayerProvider>
          <Shell />
        </MusicPlayerProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  )
}
