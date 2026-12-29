// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Cinema photo under the web's espresso scrim behind the flat pages

import { Image, StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { fillImage } from '../fillImage'
import { gradients } from '../theme'
import { Fade } from './motion'

const PHOTO = require('../../assets/tv/ambiance-theatre.jpg')

export default function AmbientBackground() {
  return (
    <Fade visible appear pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image source={PHOTO} style={fillImage} resizeMode="cover" />
      <LinearGradient colors={gradients.ambiance} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
    </Fade>
  )
}
