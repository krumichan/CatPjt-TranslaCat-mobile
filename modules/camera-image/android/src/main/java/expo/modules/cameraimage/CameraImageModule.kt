package expo.modules.cameraimage

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/** 카메라 및 사진 선택 결과에서 방향 보정된 JPEG를 앱 임시 영역에만 만든다. */
class CameraImageModule : Module() {
  /** 공유 사본의 일회용 가져오기·만료 정리와 이미지 전처리 명령을 Expo에 공개한다. */
  override fun definition() = ModuleDefinition {
    Name("CameraImage")

    // 전달된 공유 ID를 소비하거나 만료 사본을 정리한다. 이 경로는 호출자에 원본 URI를 전달하지 않는다.
    AsyncFunction("takeSharedImage") { id: String ->
      CameraShareInbox.take(checkNotNull(appContext.reactContext), id)?.toString()
    }
    AsyncFunction("pruneSharedImages") {
      CameraShareInbox.prune(checkNotNull(appContext.reactContext))
    }

    // 허용된 URI와 정규화된 사각형을 받아 새 캐시 JPEG의 URI와 실제 픽셀 크기를 돌려준다.
    AsyncFunction("prepare") { value: String, area: List<Double> ->
      val context = checkNotNull(appContext.reactContext)
      val uri = Uri.parse(value)
      require(uri.scheme == "file" || uri.scheme == "content")

      // 원본의 EXIF 방향을 픽셀에 적용한 다음 사용자 확인 범위를 잘라낸다.
      val image = decode(context.contentResolver, uri)
      val crop = try {
        crop(image, area)
      } catch (error: Exception) {
        image.recycle()
        throw error
      }

      // 새로 압축한 파일에는 원본 이름·위치·EXIF를 복사하지 않는다.
      val file = File(context.cacheDir, "camera-image-${UUID.randomUUID()}.jpg")
      try {
        file.outputStream().use { stream ->
          check(crop.compress(Bitmap.CompressFormat.JPEG, 88, stream))
        }
        check(file.length() in 1L..MAX_BYTES)
        mapOf("uri" to Uri.fromFile(file).toString(), "width" to crop.width, "height" to crop.height)
      } catch (error: Exception) {
        file.delete()
        throw error
      } finally {
        if (crop !== image) crop.recycle()
        image.recycle()
      }
    }
  }

  /** 이미지의 긴 변을 제한하고 방향을 반영한 비트맵을 반환한다. 반환한 비트맵의 해제는 호출자가 맡는다. */
  private fun decode(resolver: ContentResolver, uri: Uri): Bitmap {
    // 기기 디코더에서 방향·샘플 크기를 함께 적용할 수 없는 OS는 별도 경로를 사용한다.
    if (Build.VERSION.SDK_INT < 28) return decodeLegacy(resolver, uri)
    return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
      // 이미지를 할당하기 전에 원본 치수를 검증하고 목표 크기를 정한다.
      val width = info.size.width
      val height = info.size.height
      require(width > 0 && height > 0)
      val scale = (MAX_EDGE.toDouble() / maxOf(width, height)).coerceAtMost(1.0)
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      if (scale < 1) {
        decoder.setTargetSize(
          (width * scale).roundToInt().coerceAtLeast(1),
          (height * scale).roundToInt().coerceAtLeast(1)
        )
      }
    }
  }

  /** API 24~27의 디코더에서 축소한 뒤 EXIF 회전과 반전을 반영한다. */
  private fun decodeLegacy(resolver: ContentResolver, uri: Uri): Bitmap {
    // 실제 픽셀을 읽기 전에 헤더를 검사하고 필요한 만큼 샘플링한다.
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    checkNotNull(resolver.openInputStream(uri)).use { BitmapFactory.decodeStream(it, null, bounds) }
    require(bounds.outWidth > 0 && bounds.outHeight > 0)
    val options = BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.ARGB_8888 }
    var sample = 1
    while (ceil(maxOf(bounds.outWidth, bounds.outHeight).toDouble() / sample) > MAX_EDGE) sample *= 2
    options.inSampleSize = sample
    val orientation = checkNotNull(resolver.openInputStream(uri)).use {
      try {
        ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
      } catch (_: java.io.IOException) {
        ExifInterface.ORIENTATION_NORMAL
      }
    }
    val bitmap = checkNotNull(resolver.openInputStream(uri)).use {
      checkNotNull(BitmapFactory.decodeStream(it, null, options))
    }

    // 반전은 이미지 자체에 적용해 표시와 OCR이 같은 좌표를 사용하게 한다.
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
    }
    if (matrix.isIdentity) return bitmap
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true).also {
      if (it !== bitmap) bitmap.recycle()
    }
  }

  /** 정규화된 경계에서 모든 대상 픽셀을 포함하는 사각형을 만든다. */
  private fun crop(bitmap: Bitmap, area: List<Double>): Bitmap {
    require(area.size == 4 && area.all { it.isFinite() && it in 0.0..1.0 })
    val (left, top, right, bottom) = area
    require(left < right && top < bottom)
    val x = floor(left * bitmap.width + 0.000001).toInt()
    val y = floor(top * bitmap.height + 0.000001).toInt()
    val width = ceil(right * bitmap.width - 0.000001).toInt() - x
    val height = ceil(bottom * bitmap.height - 0.000001).toInt() - y
    return Bitmap.createBitmap(bitmap, x, y, width, height)
  }

  private companion object {
    const val MAX_EDGE = 3072
    const val MAX_BYTES = 8L * 1024L * 1024L
  }
}
