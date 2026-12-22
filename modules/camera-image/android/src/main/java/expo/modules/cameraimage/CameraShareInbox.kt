package expo.modules.cameraimage

import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.File
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/** Android 공유 메뉴에서 사용자가 고른 이미지만 앱 캐시에서 짧게 보관한다. */
internal object CameraShareInbox {
  private const val TTL_MS = 15L * 60L * 1000L
  private const val MAX_BYTES = 8L * 1024L * 1024L
  private const val MAX_DECODE_PIXELS = 32_000_000L
  private const val MAX_PENDING = 4
  private const val PREFIX = "camera-share-"
  private val imageTypes = setOf("image/jpeg", "image/png", "image/heic", "image/heif")
  private val idPattern = Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
  private val writing = AtomicBoolean(false)

  /**
   * 사용자가 공유한 단일 content URI를 앱 캐시에 복제해 검증된 사본의 일회용 ID를 반환한다.
   * 동시 준비, 용량 초과, 지원하지 않는 이미지 또는 I/O 실패는 예외로 전달한다.
   */
  fun stage(context: Context, source: Uri): String {
    require(source.scheme == "content")
    check(writing.compareAndSet(false, true))

    // 쓰기가 끝날 때까지 확정 사본과 다른 이름을 쓴다. 실패한 입력이 소비 대상이 될 수 없다.
    val id = UUID.randomUUID().toString()
    val staging = File(context.cacheDir, PREFIX + id + ".part")
    val pending = File(context.cacheDir, PREFIX + id + ".pending")
    try {
      prune(context)
      val pendingCount = context.cacheDir.listFiles()?.count { it.name.startsWith(PREFIX) } ?: 0
      check(pendingCount < MAX_PENDING)

      // 외부 URI 접근 권한이 유효할 때만 읽으며 이름이나 메타데이터를 다른 앱으로 보내지 않는다.
      checkNotNull(context.contentResolver.openInputStream(source)).use { input ->
        staging.outputStream().use { output ->
          val buffer = ByteArray(32 * 1024)
          var bytes = 0L
          while (true) {
            val size = input.read(buffer)
            if (size < 0) break
            bytes += size
            check(bytes <= MAX_BYTES)
            output.write(buffer, 0, size)
          }
          check(bytes > 0)
        }
      }

      // 확장자와 외부 MIME 선언 대신 실제 디코더가 확인한 정지 이미지 형식을 사용한다.
      val dimensions = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(staging.absolutePath, dimensions)
      check(
        dimensions.outMimeType in imageTypes
          && dimensions.outWidth > 0
          && dimensions.outHeight > 0
      )
      check(dimensions.outWidth.toLong() * dimensions.outHeight <= MAX_DECODE_PIXELS)

      // 본문과 실제 픽셀 제한을 확인한 뒤에만 가져올 수 있는 이름으로 전환한다.
      check(staging.renameTo(pending))
      return id
    } finally {
      // 중간에 실패해도 미완성 파일을 지우고 다음 공유를 받을 수 있게 한다.
      staging.delete()
      writing.set(false)
    }
  }

  /** 만료되지 않은 공유를 소비용 파일로 원자적으로 옮겨 두 번 열지 못하게 한다. */
  fun take(context: Context, id: String): Uri? {
    if (!idPattern.matches(id)) return null
    prune(context)
    val pending = File(context.cacheDir, PREFIX + id + ".pending")
    val claimed = File(context.cacheDir, PREFIX + id + ".claimed")
    if (!pending.isFile || claimed.exists() || !pending.renameTo(claimed)) return null
    return Uri.fromFile(claimed)
  }

  /** 수신 앱을 열 수 없으면 전달하지 못한 임시 사본을 즉시 제거한다. */
  fun drop(context: Context, id: String) {
    if (idPattern.matches(id)) File(context.cacheDir, PREFIX + id + ".pending").delete()
  }

  /** 기기가 중단되어 남은 공유용 파일의 수명을 캐시 안에서 제한한다. */
  fun prune(context: Context) {
    val now = System.currentTimeMillis()
    context.cacheDir.listFiles()?.filter {
      it.isFile && it.name.startsWith(PREFIX) && now - it.lastModified() > TTL_MS
    }?.forEach { it.delete() }
  }
}
