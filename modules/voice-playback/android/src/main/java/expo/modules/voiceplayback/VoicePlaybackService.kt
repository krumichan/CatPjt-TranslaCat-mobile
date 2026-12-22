package expo.modules.voiceplayback

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Base64
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

class VoicePlaybackService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private val running = AtomicBoolean(false)
  private val records = mutableListOf<AudioRecord>()
  private var projection: MediaProjection? = null
  private var ownerId: String? = null
  private val projectionCallback = object : MediaProjection.Callback() {
    override fun onStop() = finish("SYSTEM_STOP")
  }

  override fun onBind(intent: Intent?): IBinder? = null

  /** 승인받은 현재 소유자의 캡처를 시작하거나 알림의 중지 요청을 처리한다. OS 자동 재시작을 요청하지 않는다. */
  @Suppress("DEPRECATION")
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      if (intent.getStringExtra("id") == ownerId) finish("NOTIFICATION_STOP")
      return START_NOT_STICKY
    }

    // 권한 토큰과 소유자가 검증될 때만 이 서비스 인스턴스가 캡처를 맡는다.
    val id = intent?.getStringExtra("id")
    val permission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
      intent?.getParcelableExtra("permission", Intent::class.java)
    else intent?.getParcelableExtra<Intent>("permission")
    if (
      id == null
      || permission == null
      || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
      || PlaybackCapture.owner?.id != id
    ) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (ownerId != null) return START_NOT_STICKY
    ownerId = id
    val microphone = intent?.getBooleanExtra("microphone", false) == true
    try {
      // 유형이 필요한 권한과 일치한 뒤에만 사용자가 허용한 projection token을 한 번 사용한다.
      val types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or
        (if (microphone && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0)
      startForeground(NOTIFICATION_ID, notification(id, microphone), types)
      val manager = getSystemService(MediaProjectionManager::class.java)
      val active = manager.getMediaProjection(Activity.RESULT_OK, permission)
        ?: error("Missing MediaProjection")
      projection = active
      active.registerCallback(projectionCallback, main)

      // 앱 자체의 음원은 빼고 미디어 소리를 받는다. 마이크가 선택된 경우 별도 입력을 연다.
      val playback = AudioPlaybackCaptureConfiguration.Builder(active)
        .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
        .addMatchingUsage(AudioAttributes.USAGE_GAME)
        .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
        .excludeUid(applicationInfo.uid)
        .build()
      val inputs = mutableListOf("REMOTE" to audioRecord(AudioRecord.Builder().setAudioPlaybackCaptureConfig(playback)))
      if (microphone) inputs.add("SELF" to audioRecord(AudioRecord.Builder().setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)))

      // 모든 입력이 실제 녹음 상태인 것을 확인한 뒤에만 준비를 알리고 읽기 스레드를 시작한다.
      for ((_, record) in inputs) {
        record.startRecording()
        check(record.recordingState == AudioRecord.RECORDSTATE_RECORDING)
      }
      running.set(true)
      PlaybackCapture.owner?.takeIf { it.id == id }?.ready?.invoke()
      for ((channel, record) in inputs) readAudio(id, channel, record)
    } catch (error: RuntimeException) {
      finish("CAPTURE_START_FAILED")
    }
    return START_NOT_STICKY
  }

  private fun audioRecord(builder: AudioRecord.Builder): AudioRecord {
    val minimum = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    check(minimum > 0)
    val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
      .setSampleRate(SAMPLE_RATE).setChannelMask(AudioFormat.CHANNEL_IN_MONO).build()
    val record = builder.setAudioFormat(format).setBufferSizeInBytes(maxOf(minimum, FRAME_BYTES * 4)).build()
    records.add(record)
    check(record.state == AudioRecord.STATE_INITIALIZED)
    return record
  }

  /** 한 입력을 PCM 프레임으로 읽어 메인 스레드에 전달한다. 입력 실패는 활성 소유자의 서비스 종료로 이어진다. */
  private fun readAudio(id: String, channel: String, record: AudioRecord) {
    thread(name = "TranslaCat-capture-" + channel) {
      val queued = AtomicBoolean(false)
      val buffer = ByteArray(FRAME_BYTES)
      try {
        while (running.get()) {
          var size = 0
          // AudioRecord가 짧게 읽어도 서버에 전송하는 단위는 항상 100ms mono PCM이다.
          while (size < buffer.size && running.get()) {
            val count = record.read(buffer, size, buffer.size - size, AudioRecord.READ_BLOCKING)
            if (count <= 0) error("AudioRecord read stopped")
            size += count
          }

          // 전달 대기열은 입력당 하나만 둔다. 처리 대기 중인 프레임이 있으면 새 프레임을 쌓지 않는다.
          if (size == buffer.size && queued.compareAndSet(false, true)) {
            val base64 = Base64.encodeToString(buffer, Base64.NO_WRAP)
            main.post {
              try {
                // 전달 전에 같은 캡처가 살아 있는지 다시 확인해 이전 소유자의 소리를 넘기지 않는다.
                if (running.get()) PlaybackCapture.owner?.takeIf { it.id == id }?.frame?.invoke(channel, base64)
              } finally {
                queued.set(false)
              }
            }
          }
        }
      } catch (error: RuntimeException) {
        main.post { if (ownerId == id && running.get()) finish("CAPTURE_INPUT_FAILED") }
      }
    }
  }

  /** 활성 캡처를 알려 주는 지속 알림과 해당 ID에만 적용되는 중지 동작을 만든다. */
  private fun notification(id: String, microphone: Boolean): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "음성 번역 캡처", NotificationManager.IMPORTANCE_LOW))

    // 중지 동작에 캡처 ID를 실어 늦게 누른 예전 알림이 현재 캡처를 끄지 못하게 한다.
    val stop = PendingIntent.getService(this, 0, Intent(this, VoicePlaybackService::class.java)
      .setAction(ACTION_STOP).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    return Notification.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle(if (microphone) "TranslaCat 회의 번역 중" else "TranslaCat 미디어 번역 중")
      .setContentText("번역을 종료하면 소리 캡처가 중단돼요.")
      .setOngoing(true)
      .addAction(Notification.Action.Builder(null, "번역 중지", stop).build())
      .build()
  }

  private fun finish(reason: String) {
    releaseCapture(reason)
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  /** 읽기·녹음·동의 자원을 정리한다. 소유자가 남았을 때만 해당 ID에 종료 사유를 보낸다. */
  private fun releaseCapture(reason: String) {
    running.set(false)
    val id = ownerId
    ownerId = null

    // 읽기 루프를 먼저 종료시킨 뒤 기기 입력을 닫아 다른 작업이 더 이상 프레임을 받지 않게 한다.
    for (record in records) {
      runCatching { record.stop() }
      runCatching { record.release() }
    }
    records.clear()

    // OS 콜백을 분리하고 projection을 멈춘 뒤에만 시작 모듈에 종료를 알린다.
    projection?.let {
      it.unregisterCallback(projectionCallback)
      it.stop()
    }
    projection = null
    if (id != null) PlaybackCapture.finish(id, reason)
  }

  override fun onDestroy() {
    releaseCapture("SERVICE_STOP")
    super.onDestroy()
  }

  companion object {
    private const val SAMPLE_RATE = 16000
    private const val FRAME_BYTES = 3200
    private const val NOTIFICATION_ID = 41086
    private const val CHANNEL_ID = "translacat-playback-capture"
    private const val ACTION_STOP = "expo.modules.voiceplayback.STOP"
  }
}
