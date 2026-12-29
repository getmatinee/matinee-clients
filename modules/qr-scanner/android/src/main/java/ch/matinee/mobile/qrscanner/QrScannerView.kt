// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Camera preview of the phone app that reports the text of each QR code it sees

package ch.matinee.mobile.qrscanner

import android.annotation.SuppressLint
import android.content.Context
import android.util.Log
import android.util.Size
import android.view.View
import android.view.ViewGroup
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

private const val TAG = "MatineeQrScanner"
private const val REPEAT_AFTER_MS = 1500L

// The code on a TV covers few pixels from the sofa, so the frames are large and the picture is zoomed in
private val FRAME = Size(1920, 1080)
private const val ZOOM = 2f

@SuppressLint("ViewConstructor")
class QrScannerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onScanned by EventDispatcher()
  private val onFailed by EventDispatcher()
  private val preview = PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE }
  private val reader = QrReader()
  private var provider: ProcessCameraProvider? = null
  private var frames: ExecutorService? = null
  private var lastText = ""
  private var lastAt = 0L

  init {
    preview.setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
      override fun onChildViewAdded(parent: View?, child: View?) = fit()
      override fun onChildViewRemoved(parent: View?, child: View?) = Unit
    })
    addView(preview, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  // React Native lays out only the views it manages, so the preview takes its size from here
  private fun fit() {
    preview.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
    preview.layout(0, 0, width, height)
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = fit()

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val owner = appContext.currentActivity as? LifecycleOwner
    if (owner == null) {
      post { onFailed(emptyMap()) }
      return
    }
    val worker = Executors.newSingleThreadExecutor().also { frames = it }
    val pending = ProcessCameraProvider.getInstance(context)
    pending.addListener({
      if (frames !== worker) return@addListener
      try {
        val found = pending.get()
        val lens = if (found.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
        val shown = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
        val analysed = ImageAnalysis.Builder()
          .setResolutionSelector(ResolutionSelector.Builder().setResolutionStrategy(ResolutionStrategy(FRAME, ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)).build())
          .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
          .build()
          .also { it.setAnalyzer(worker, ::read) }
        found.unbindAll()
        val camera = found.bindToLifecycle(owner, lens, shown, analysed)
        camera.cameraControl.setZoomRatio(minOf(ZOOM, camera.cameraInfo.zoomState.value?.maxZoomRatio ?: 1f))
        provider = found
      } catch (error: Exception) {
        Log.w(TAG, "Could not start the camera", error)
        onFailed(emptyMap())
      }
    }, ContextCompat.getMainExecutor(context))
  }

  override fun onDetachedFromWindow() {
    provider?.unbindAll()
    provider = null
    frames?.shutdown()
    frames = null
    super.onDetachedFromWindow()
  }

  private fun read(frame: ImageProxy) {
    frame.use {
      val plane = it.planes[0]
      val bytes = ByteArray(plane.buffer.remaining())
      plane.buffer.get(bytes)
      val text = reader.read(bytes, plane.rowStride, it.width, it.height) ?: return
      val now = System.currentTimeMillis()
      if (text == lastText && now - lastAt < REPEAT_AFTER_MS) return
      lastText = text
      lastAt = now
      post { onScanned(mapOf("text" to text)) }
    }
  }
}
