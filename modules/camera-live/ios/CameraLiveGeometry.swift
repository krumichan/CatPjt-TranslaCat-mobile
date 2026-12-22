import CoreGraphics

/// 중앙 가이드에 표시되는 카메라 이미지의 crop과 viewport 변환.
struct CameraLiveGeometry {
  static let guide = CGRect(x: 0.07, y: 0.28, width: 0.86, height: 0.44)

  let crop: CGRect
  private let frameHeight: CGFloat
  private let viewport: CGSize
  private let scale: CGFloat
  private let offset: CGPoint

  /// 세로 카메라 버퍼와 aspect-fill 미리보기의 공통 좌표를 계산한다.
  init?(frame: CGSize, viewport: CGSize) {
    guard frame.width > 0, frame.height > 0, viewport.width > 0, viewport.height > 0 else {
      return nil
    }

    // 가이드를 뷰 좌표에서 프레임 좌표로 되돌린다.
    let scale = max(viewport.width / frame.width, viewport.height / frame.height)
    let offset = CGPoint(
      x: (viewport.width - frame.width * scale) / 2,
      y: (viewport.height - frame.height * scale) / 2
    )
    let guide = Self.guide
    let left = (guide.minX * viewport.width - offset.x) / scale
    let top = (guide.minY * viewport.height - offset.y) / scale
    let width = guide.width * viewport.width / scale
    let height = guide.height * viewport.height / scale

    // Core Image에 전달하는 실제 crop은 버퍼 좌하단 원점의 정수 픽셀로 고정한다.
    let pixels = CGRect(x: left, y: frame.height - top - height, width: width, height: height)
    let crop = pixels.integral.intersection(CGRect(origin: .zero, size: frame))
    guard !crop.isNull, !crop.isEmpty, crop.width >= 2, crop.height >= 2 else { return nil }
    self.crop = crop
    self.frameHeight = frame.height
    self.viewport = viewport
    self.scale = scale
    self.offset = offset
  }

  /// Vision의 좌하단 crop 좌표를 화면의 좌상단 0..1 좌표로 반환한다.
  func rectangleOnPreview(_ visionRegion: CGRect) -> CGRect {
    let frameX = crop.minX + visionRegion.minX * crop.width
    let frameY = frameHeight - crop.minY - visionRegion.maxY * crop.height
    let rectangle = CGRect(
      x: (frameX * scale + offset.x) / viewport.width,
      y: (frameY * scale + offset.y) / viewport.height,
      width: visionRegion.width * crop.width * scale / viewport.width,
      height: visionRegion.height * crop.height * scale / viewport.height
    )
    return rectangle.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
  }
}
