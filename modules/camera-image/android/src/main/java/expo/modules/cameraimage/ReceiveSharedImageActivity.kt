package expo.modules.cameraimage

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import java.util.Locale

/** 공유 메뉴에서 받은 한 장의 임시 사진을 확인 화면에 전달한다. */
class ReceiveSharedImageActivity : Activity() {
  /** 공유가 시작되면 단일 이미지만 스테이징한다. 앱을 열지 못하면 임시 사본을 지우고 액티비티를 닫는다. */
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val source = sharedImage(intent)
    if (source == null) {
      rejectShare()
      return
    }

    // 앱을 열기 전에 공유 URI 권한이 살아 있는 동안 한 장을 앱의 캐시에 복사한다.
    // 디스크 읽기는 백그라운드에서 수행하므로 UI 스레드를 막지 않는다.
    Thread {
      val id = try {
        CameraShareInbox.stage(applicationContext, source)
      } catch (_: Exception) {
        null
      }

      // 실행 중인 수신 화면에서만 다음 화면을 연다. 닫혔거나 열지 못했으면 공유 사본을 반납한다.
      runOnUiThread {
        if (id != null && !isFinishing) {
          if (openTranslation(id)) finish()
          else {
            CameraShareInbox.drop(applicationContext, id)
            rejectShare()
          }
        } else {
          if (id != null) CameraShareInbox.drop(applicationContext, id)
          if (!isFinishing) rejectShare()
        }
      }
    }.start()
  }

  /** SEND의 단일 이미지 URI만 지원한다. */
  @Suppress("DEPRECATION")
  private fun sharedImage(incoming: Intent): Uri? {
    if (incoming.action != Intent.ACTION_SEND || incoming.type?.startsWith("image/") != true
      || (incoming.clipData?.itemCount ?: 0) > 1) return null
    val source = if (Build.VERSION.SDK_INT >= 33) {
      incoming.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      incoming.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
    }
    return (source ?: incoming.clipData?.getItemAt(0)?.uri)?.takeIf { it.scheme == "content" }
  }

  /** 현재 설치 앱의 Expo 진입점을 열고 성공 여부를 반환한다. 링크에는 일회용 공유 ID만 포함한다. */
  private fun openTranslation(id: String): Boolean {
    val schemes = listOf("translacat", "translacat-dev", "translacat-preview")
    for (scheme in schemes) {
      // 앱 변형별 스킴을 순서대로 확인하고, 진입 대상은 현재 패키지로 고정한다.
      val data = Uri.parse("$scheme:///image-translation?shareId=$id")
      val route = Intent(Intent.ACTION_VIEW, data).setPackage(packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      if (route.resolveActivity(packageManager) == null) continue

      // 해석된 첫 경로로 실행을 시도한다. 실패하면 호출자가 임시 공유를 정리한다.
      return try {
        startActivity(route)
        true
      } catch (_: RuntimeException) {
        false
      }
    }
    return false
  }

  /** 상대 앱의 입력이나 내부 오류 본문 없이 공유 실패를 알린다. */
  private fun rejectShare() {
    val message = when (Locale.getDefault().language) {
      "ja" -> "共有された画像を開けませんでした。"
      "ko" -> "공유한 이미지를 열 수 없어요."
      else -> "The shared image could not be opened."
    }
    Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    finish()
  }
}
