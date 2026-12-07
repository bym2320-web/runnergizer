package com.runnergizer.app.bridge

import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.Rect
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Build
import android.util.Base64
import android.view.Surface
import java.io.File

/**
 * 안드로이드 네이티브 하드웨어 H.264(.mp4) 릴스 인코더.
 * WebView MediaRecorder의 4초 잘림 / fMP4 길이 깨짐 / SNS 업로드 불가 문제를 원천 해결하기 위해
 * 프레임 단위로 정확한 타임스탬프(CFR)를 부여한 표준 MPEG-4(H.264) 동영상을 생성합니다.
 */
class ReelVideoEncoder(
    val outputFile: File,
    private val width: Int = 720,
    private val height: Int = 1280,
    private val fps: Int = 20,
    private val bitRate: Int = 3_200_000
) {
    private var codec: MediaCodec? = null
    private var inputSurface: Surface? = null
    private var muxer: MediaMuxer? = null
    private var trackIndex: Int = -1
    private var muxerStarted: Boolean = false
    private var encodedFrames: Long = 0L
    private val frameDurationUs: Long = 1_000_000L / fps.coerceIn(10, 60)
    private val bufferInfo = MediaCodec.BufferInfo()
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG)
    private val destRect = Rect(0, 0, width, height)

    @Volatile
    private var closed = false

    fun start() {
        outputFile.parentFile?.mkdirs()
        if (outputFile.exists()) outputFile.delete()

        val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitRate)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                // B-프레임 비활성화 -> 출력 프레임 순서와 타임스탬프 1:1 정밀 일치
                setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0)
            }
        }

        val enc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        enc.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        val surface = enc.createInputSurface()
        enc.start()

        val mx = MediaMuxer(outputFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

        codec = enc
        inputSurface = surface
        muxer = mx
    }

    @Synchronized
    fun encodeJpegBase64(base64Data: String): Boolean {
        if (closed) return false
        val surface = inputSurface ?: return false
        return try {
            val pure = if (base64Data.contains(",")) base64Data.substringAfter(",") else base64Data
            val bytes = Base64.decode(pure, Base64.DEFAULT)
            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return false
            try {
                val canvas = surface.lockCanvas(null)
                try {
                    canvas.drawBitmap(bmp, null, destRect, paint)
                } finally {
                    surface.unlockCanvasAndPost(canvas)
                }
            } finally {
                bmp.recycle()
            }
            drainEncoder(endOfStream = false)
            true
        } catch (_: Exception) {
            false
        }
    }

    @Synchronized
    fun finish(): Long {
        if (closed) return 0L
        closed = true
        try {
            drainEncoder(endOfStream = true)
        } catch (_: Exception) {
        } finally {
            releaseResources()
        }
        return (encodedFrames * frameDurationUs) / 1000L
    }

    @Synchronized
    fun cancel() {
        if (closed) return
        closed = true
        releaseResources()
        try {
            if (outputFile.exists()) outputFile.delete()
        } catch (_: Exception) {
        }
    }

    private fun drainEncoder(endOfStream: Boolean) {
        val enc = codec ?: return
        val mx = muxer ?: return

        if (endOfStream) {
            try {
                enc.signalEndOfInputStream()
            } catch (_: Exception) {
                return
            }
        }

        var emptyTries = 0
        val timeoutUs = if (endOfStream) 10_000L else 2_000L

        while (true) {
            val status = enc.dequeueOutputBuffer(bufferInfo, timeoutUs)
            when {
                status == MediaCodec.INFO_TRY_AGAIN_LATER -> {
                    if (!endOfStream) break
                    emptyTries++
                    if (emptyTries > 250) break
                }
                status == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                    if (!muxerStarted) {
                        trackIndex = mx.addTrack(enc.outputFormat)
                        mx.start()
                        muxerStarted = true
                    }
                }
                status >= 0 -> {
                    emptyTries = 0
                    val outBuf = enc.getOutputBuffer(status)
                    if ((bufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                        bufferInfo.size = 0
                    }
                    if (bufferInfo.size > 0 && outBuf != null && muxerStarted) {
                        outBuf.position(bufferInfo.offset)
                        outBuf.limit(bufferInfo.offset + bufferInfo.size)
                        // 정확한 고정 프레임레이트 타임스탬프 강제 부여 (예: 20fps -> 50ms 간격)
                        bufferInfo.presentationTimeUs = encodedFrames * frameDurationUs
                        mx.writeSampleData(trackIndex, outBuf, bufferInfo)
                        encodedFrames++
                    }
                    enc.releaseOutputBuffer(status, false)
                    if ((bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        break
                    }
                }
            }
        }
    }

    private fun releaseResources() {
        try {
            codec?.stop()
        } catch (_: Exception) {}
        try {
            codec?.release()
        } catch (_: Exception) {}
        codec = null

        try {
            inputSurface?.release()
        } catch (_: Exception) {}
        inputSurface = null

        try {
            if (muxerStarted) muxer?.stop()
        } catch (_: Exception) {}
        try {
            muxer?.release()
        } catch (_: Exception) {}
        muxer = null
        muxerStarted = false
    }
}
