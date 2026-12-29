// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Cookie store of the HTTP clients React Native builds, kept in memory so no request loads the system WebView app

package ch.matinee.mobile.system

import com.facebook.react.modules.network.CookieJarContainer
import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl

// React Native, Fresco and react-native-video each hand the container a jar backed by the WebView cookie store, so setCookieJar ignores it
class MemoryCookieJar : CookieJarContainer {
  private val cookies = ArrayList<Cookie>()

  override fun setCookieJar(cookieJar: CookieJar) = Unit

  override fun removeCookieJar() = Unit

  @Synchronized
  override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
    val now = System.currentTimeMillis()
    for (cookie in cookies) {
      this.cookies.removeAll { it.name == cookie.name && it.domain == cookie.domain && it.path == cookie.path }
      if (cookie.expiresAt > now) {
        this.cookies.add(cookie)
      }
    }
  }

  @Synchronized
  override fun loadForRequest(url: HttpUrl): List<Cookie> {
    val now = System.currentTimeMillis()
    cookies.removeAll { it.expiresAt <= now }
    return cookies.filter { it.matches(url) }
  }

  companion object {
    // Without an HTTP cache, because the video client would otherwise write every public stream segment through it
    @JvmStatic
    fun install() {
      val jar = MemoryCookieJar()
      OkHttpClientProvider.setOkHttpClientFactory { OkHttpClientProvider.createClientBuilder().cookieJar(jar).build() }
    }
  }
}
