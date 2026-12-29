// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Tests for reading a QR code from padded, rotated and empty camera frames

package ch.matinee.mobile.qrscanner;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import java.util.Arrays;
import org.junit.Test;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

public class QrReaderTest {
  private static final String ADDRESS = "http://192.168.1.50:41234/s/0123456789abcdef0123456789abcdef";
  private static final int WIDTH = 640;
  private static final int HEIGHT = 480;

  // Draws the code into a white frame whose rows are stride bytes long, standing upright or turned by a quarter
  private static byte[] frame(int stride, boolean turned) throws WriterException {
    BitMatrix code = new QRCodeWriter().encode(ADDRESS, BarcodeFormat.QR_CODE, 240, 240);
    byte[] pixels = new byte[stride * HEIGHT];
    Arrays.fill(pixels, (byte) 0xff);
    for (int y = 0; y < 240; y++) {
      for (int x = 0; x < 240; x++) {
        if (turned ? code.get(y, 239 - x) : code.get(x, y)) pixels[(120 + y) * stride + 200 + x] = 0;
      }
    }
    return pixels;
  }

  @Test
  public void codeIsReadFromAFrameWithoutPadding() throws WriterException {
    assertEquals(ADDRESS, new QrReader().read(frame(WIDTH, false), WIDTH, WIDTH, HEIGHT));
  }

  @Test
  public void paddedRowsAreSkipped() throws WriterException {
    assertEquals(ADDRESS, new QrReader().read(frame(WIDTH + 32, false), WIDTH + 32, WIDTH, HEIGHT));
  }

  @Test
  public void phoneHeldUprightReadsTheCodeOnItsSide() throws WriterException {
    assertEquals(ADDRESS, new QrReader().read(frame(WIDTH, true), WIDTH, WIDTH, HEIGHT));
  }

  @Test
  public void frameWithoutACodeOrWithTooFewBytesReadsAsNothing() throws WriterException {
    QrReader reader = new QrReader();
    byte[] white = new byte[WIDTH * HEIGHT];
    Arrays.fill(white, (byte) 0xff);
    assertNull(reader.read(white, WIDTH, WIDTH, HEIGHT));
    assertNull(reader.read(frame(WIDTH, false), WIDTH, WIDTH, HEIGHT + 1));
    assertEquals(ADDRESS, reader.read(frame(WIDTH, false), WIDTH, WIDTH, HEIGHT));
  }
}
