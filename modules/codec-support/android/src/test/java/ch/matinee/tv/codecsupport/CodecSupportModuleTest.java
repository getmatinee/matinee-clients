// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Checks the direct audio queries and the video limits across supported Android versions

package ch.matinee.tv.codecsupport;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaCodecInfo.CodecCapabilities;
import android.media.MediaCodecInfo.CodecProfileLevel;
import android.media.MediaFormat;
import android.os.Build;
import java.lang.reflect.Method;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.shadows.MediaCodecInfoBuilder;
import org.robolectric.shadows.ShadowMediaCodecList;
import static org.junit.Assert.assertEquals;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, shadows = {CodecSupportModuleTest.DirectAudio.class, CodecSupportModuleTest.LegacyAudio.class})
public class CodecSupportModuleTest {
  private static int support;
  private static int modernCalls;
  private static int legacyCalls;

  @Before public void reset() {
    ShadowMediaCodecList.reset();
    support = AudioManager.DIRECT_PLAYBACK_NOT_SUPPORTED;
    modernCalls = 0;
    legacyCalls = 0;
  }

  @Test
  @Config(sdk = {28, 29, 32})
  public void olderAndroidKeepsItsAvailableAudioQuery() throws Exception {
    assertEquals(Build.VERSION.SDK_INT < 29 ? List.of() : List.of("ac3"), passthrough());
    assertEquals(0, modernCalls);
    assertEquals(Build.VERSION.SDK_INT < 29 ? 0 : 6, legacyCalls);
  }

  @Test
  @Config(sdk = {33, 35})
  public void modernAndroidAcceptsEverySupportedDirectPlaybackMode() throws Exception {
    for (int mode : new int[] {
        AudioManager.DIRECT_PLAYBACK_OFFLOAD_SUPPORTED,
        AudioManager.DIRECT_PLAYBACK_OFFLOAD_GAPLESS_SUPPORTED,
        AudioManager.DIRECT_PLAYBACK_BITSTREAM_SUPPORTED,
        AudioManager.DIRECT_PLAYBACK_OFFLOAD_SUPPORTED | AudioManager.DIRECT_PLAYBACK_BITSTREAM_SUPPORTED
    }) {
      support = mode;
      assertEquals(List.of("ac3"), passthrough());
    }
    assertEquals(24, modernCalls);
    assertEquals(0, legacyCalls);
  }

  @Test
  @Config(sdk = {33, 35})
  public void modernAndroidDoesNotAdvertiseUnsupportedPassthrough() throws Exception {
    assertEquals(List.of(), passthrough());
    assertEquals(6, modernCalls);
    assertEquals(0, legacyCalls);
  }

  @Test
  @Config(sdk = {29, 35})
  public void onlyHardwareDecodersSetTheVideoLimits() throws Exception {
    addDecoder("c2.vendor.av1.decoder", "video/av01", true, CodecProfileLevel.AV1ProfileMain10, CodecProfileLevel.AV1Level5);
    addDecoder("c2.android.vp9.decoder", "video/x-vnd.on2.vp9", false, CodecProfileLevel.VP9Profile0, CodecProfileLevel.VP9Level51);
    assertEquals(List.of("av1:1920x1080:60:10", "av1:1080x1920:60:10", "av1:2560x1440:60:10", "av1:1440x2560:60:10", "av1:3840x2160:30:10", "av1:2160x3840:30:10"), videoLimits(false));
  }

  @Test
  @Config(sdk = {29})
  public void anEightBitDecoderClaimsNoTenBitVideo() throws Exception {
    addDecoder("c2.vendor.vp9.decoder", "video/x-vnd.on2.vp9", true, CodecProfileLevel.VP9Profile0, CodecProfileLevel.VP9Level41);
    assertEquals(List.of("vp9:1920x1080:60:8", "vp9:1080x1920:60:8"), videoLimits(true));
  }

  @Test
  @Config(sdk = {29, 35})
  public void hdrIsClaimedOnlyForTenBitsOnAnHdrScreen() throws Exception {
    addDecoder("c2.vendor.avc.decoder", "video/avc", true, CodecProfileLevel.AVCProfileHigh, CodecProfileLevel.AVCLevel4);
    addDecoder("c2.vendor.hevc.decoder", "video/hevc", true, CodecProfileLevel.HEVCProfileMain10, CodecProfileLevel.HEVCMainTierLevel41);
    assertEquals(List.of("h264:1920x1080:30:8", "h264:1080x1920:30:8", "hevc:1920x1080:60:10:hdr", "hevc:1080x1920:60:10:hdr"), videoLimits(true));
    assertEquals(List.of("h264:1920x1080:30:8", "h264:1080x1920:30:8", "hevc:1920x1080:60:10", "hevc:1080x1920:60:10"), videoLimits(false));
  }

  private static void addDecoder(String name, String mime, boolean hardware, int profile, int level) {
    CodecProfileLevel entry = new CodecProfileLevel();
    entry.profile = profile;
    entry.level = level;
    MediaFormat format = new MediaFormat();
    format.setString(MediaFormat.KEY_MIME, mime);
    ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName(name).setIsHardwareAccelerated(hardware)
        .setCapabilities(MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder().setMediaFormat(format)
            .setProfileLevels(new CodecProfileLevel[] {entry}).setColorFormats(new int[] {CodecCapabilities.COLOR_FormatYUV420Flexible}).build())
        .build());
  }

  private List<?> passthrough() throws Exception {
    return invoke("passthroughAudioCodecs");
  }

  private List<?> videoLimits(boolean hdrScreen) throws Exception {
    Method method = CodecSupportModule.class.getDeclaredMethod("videoLimits", boolean.class);
    method.setAccessible(true);
    return (List<?>) method.invoke(new CodecSupportModule(), hdrScreen);
  }

  private List<?> invoke(String name) throws Exception {
    Method method = CodecSupportModule.class.getDeclaredMethod(name);
    method.setAccessible(true);
    return (List<?>) method.invoke(new CodecSupportModule());
  }

  @Implements(AudioManager.class)
  public static class DirectAudio {
    @Implementation(minSdk = 33)
    protected static int getDirectPlaybackSupport(AudioFormat format, AudioAttributes attributes) {
      modernCalls++;
      assertProbe(format, attributes);
      return format.getEncoding() == AudioFormat.ENCODING_AC3 ? support : AudioManager.DIRECT_PLAYBACK_NOT_SUPPORTED;
    }
  }

  @Implements(AudioTrack.class)
  public static class LegacyAudio {
    @Implementation(minSdk = 29)
    protected static boolean isDirectPlaybackSupported(AudioFormat format, AudioAttributes attributes) {
      legacyCalls++;
      assertProbe(format, attributes);
      return format.getEncoding() == AudioFormat.ENCODING_AC3;
    }
  }

  private static void assertProbe(AudioFormat format, AudioAttributes attributes) {
    assertEquals(48000, format.getSampleRate());
    assertEquals(AudioFormat.CHANNEL_OUT_5POINT1, format.getChannelMask());
    assertEquals(AudioAttributes.USAGE_MEDIA, attributes.getUsage());
    assertEquals(AudioAttributes.CONTENT_TYPE_MOVIE, attributes.getContentType());
  }
}
