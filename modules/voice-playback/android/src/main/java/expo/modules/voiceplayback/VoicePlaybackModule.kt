package expo.modules.voiceplayback

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

internal data class CaptureOwner(
  val id: String,
  val ready: () -> Unit,
  val ended: (String) -> Unit,
  val frame: (String, String) -> Unit
)

internal object PlaybackCapture {
  var owner: CaptureOwner? = null

  fun finish(id: String, reason: String) {
    // 화면과 서비스가 같은 main loop에서 소유권을 비교해 중복 종료를 피한다.
    val current = owner ?: return
    if (current.id != id) return
    owner = null
    current.ended(reason)
  }
}

class VoicePlaybackModule : Module() {
  private data class Request(val id: String, val microphone: Boolean, val promise: Promise)
  private val main = Handler(Looper.getMainLooper())
  private var request: Request? = null
  private var activeId: String? = null
  private var resolveStart: Promise? = null

  /** 캡처 시작·중지와 준비·프레임·종료 이벤트를 Expo에 연결한다. 변경은 메인 루프로 보낸다. */
  override fun definition() = ModuleDefinition {
    Name("VoicePlayback")
    Events("audioFrame", "captureEnded")
    Function("isSupported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

    AsyncFunction("start") { id: String, microphone: Boolean, promise: Promise ->
      main.post { askPermission(id, microphone, promise) }
    }

    AsyncFunction("stop") { id: String ->
      main.post { stopCapture(id) }
    }

    // 이 모듈의 권한 요청에 대한 결과만 사용한다. 요청을 먼저 비워 중복 결과가 서비스를 재실행하지 못하게 한다.
    OnActivityResult { activity, result ->
      val pending = request
      if (result.requestCode == REQUEST_CODE && pending != null) {
        request = null
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
          pending.promise.reject("CAPTURE_DENIED", "Audio capture was not granted.", null)
        } else {
          startService(activity, pending, data)
        }
      }
    }

    // 모듈을 없앨 때 보류한 권한 요청을 거절한 뒤, 활성 ID가 있으면 함께 중지한다.
    OnDestroy {
      main.post {
        request?.promise?.reject("CAPTURE_CANCELLED", "Audio capture was cancelled.", null)
        request = null
        activeId?.let(::stopCapture)
      }
    }
  }

  /** 현재 화면에서 지정 ID의 미디어 캡처 동의를 요청한다. 시작 불가나 중복 요청은 Promise를 거절한다. */
  @Suppress("DEPRECATION")
  private fun askPermission(id: String, microphone: Boolean, promise: Promise) {
    // 권한 창을 띄우기 전에 OS 지원, 활성 화면, 기존 소유자, 녹음 권한을 확인한다.
    val activity = appContext.currentActivity
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || activity == null) {
      promise.reject("CAPTURE_UNAVAILABLE", "Audio playback capture is unavailable.", null)
      return
    }
    if (request != null || activeId != null || PlaybackCapture.owner != null) {
      promise.reject("CAPTURE_BUSY", "An audio capture is already being prepared.", null)
      return
    }
    if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      promise.reject("CAPTURE_NO_PERMISSION", "Audio recording permission is missing.", null)
      return
    }

    // 화면 공유 동의 창을 띄우되 실제 서비스는 AudioRecord만 만들고 화면 버퍼를 읽지 않는다.
    val manager = activity.getSystemService(MediaProjectionManager::class.java)
    // 결과가 돌아왔을 때 이 시작 요청에 대응시킬 수 있게 동의 창보다 먼저 요청을 기록한다.
    request = Request(id, microphone, promise)
    try {
      activity.startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_CODE)
    } catch (error: RuntimeException) {
      request = null
      promise.reject("CAPTURE_UNAVAILABLE", "Could not request audio capture.", error)
    }
  }

  /** 승인 토큰을 서비스에 전달한다. 프레임을 읽을 준비가 되면 시작을 완료하고, 그 전에 끝나면 시작 Promise를 거절한다. */
  private fun startService(activity: Activity, pending: Request, permissionData: Intent) {
    if (PlaybackCapture.owner != null) {
      pending.promise.reject("CAPTURE_BUSY", "Another capture owns the service.", null)
      return
    }

    // 서비스가 시작되기 전에 소유자와 콜백을 연결해 준비·실패 이벤트를 받을 수 있게 한다.
    activeId = pending.id
    resolveStart = pending.promise
    PlaybackCapture.owner = CaptureOwner(pending.id, ready = {
      resolveStart?.resolve(null)
      resolveStart = null
    }, ended = { reason ->
      resolveStart?.reject("CAPTURE_ENDED", "Audio capture ended before it was ready.", null)
      resolveStart = null
      activeId = null
      sendEvent("captureEnded", mapOf("id" to pending.id, "reason" to reason))
    }, frame = { channel, base64 ->
      sendEvent("audioFrame", mapOf("id" to pending.id, "channel" to channel, "base64" to base64))
    })
    try {
      // Android 14+에서는 사용자의 동의 다음에 포그라운드 서비스를 시작한다.
      activity.startForegroundService(
        Intent(activity, VoicePlaybackService::class.java)
          .putExtra("id", pending.id)
          .putExtra("permission", permissionData)
          .putExtra("microphone", pending.microphone)
      )
    } catch (error: RuntimeException) {
      PlaybackCapture.finish(pending.id, "CAPTURE_START_FAILED")
    }
  }

  /** 요청 또는 서비스가 지정 ID의 소유일 때 중지한다. 이미 교체된 캡처 ID는 무시한다. */
  private fun stopCapture(id: String) {
    if (request?.id == id) {
      request?.promise?.reject("CAPTURE_CANCELLED", "Audio capture was cancelled.", null)
      request = null
    }

    // 동의 대기 중인 요청을 먼저 끝낸 뒤, 같은 ID의 활성 서비스가 있을 때만 서비스 종료를 호출한다.
    if (activeId != id) return
    PlaybackCapture.finish(id, "CLIENT_STOP")
    appContext.reactContext?.let { context: Context ->
      context.stopService(Intent(context, VoicePlaybackService::class.java))
    }
  }

  companion object {
    private const val REQUEST_CODE = 41086
  }
}
