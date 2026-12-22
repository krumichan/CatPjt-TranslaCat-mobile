import ExpoModulesCore
import ImageIO
import UIKit
import Vision

/// 이미지 방향 보정·자르기와 iOS의 기기 내부 글자 인식을 제공한다.
public final class CameraImageModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CameraImage")
    AsyncFunction("prepare") { (uri: String, area: [Double]) -> [String: Any] in
      try self.prepare(uri: uri, area: area)
    }
    AsyncFunction("recognize") { (uri: String, language: String, imageId: String) -> [String: Any]? in
      try self.recognize(uri: uri, language: language, imageId: imageId)
    }
    AsyncFunction("listSharedImages") { () -> [[String: Any]] in
      try CameraShareFiles.pending()
    }
    AsyncFunction("openSharedImage") { (id: String) -> [String: Any]? in
      guard let source = try CameraShareFiles.take(id) else { return nil }

      // App Group의 선택 원본은 앱 임시 JPEG를 만든 뒤 반드시 반납한다.
      defer { try? FileManager.default.removeItem(at: source) }
      return try self.prepare(uri: source.absoluteString, area: [0, 0, 1, 1])
    }
  }

  private enum CameraImageError: Error {
    case invalidImage, invalidCrop, imageTooLarge
  }

  /// 보정된 픽셀만 JPEG로 변환해 앱 캐시에 저장한다.
  private func prepare(uri: String, area: [Double]) throws -> [String: Any] {
    guard let url = URL(string: uri), url.isFileURL,
          let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
      throw CameraImageError.invalidImage
    }

    // 원본 전체를 메모리에 펼치기 전에 크기를 제한하고 EXIF 방향을 변환한다.
    let options: [String: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways as String: true,
      kCGImageSourceCreateThumbnailWithTransform as String: true,
      kCGImageSourceThumbnailMaxPixelSize as String: 3072
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw CameraImageError.invalidImage
    }
    let cropped = try crop(image, area: area)

    // 생성 파일에는 원본 메타데이터를 쓰지 않는다.
    let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let output = cache.appendingPathComponent("camera-image-\(UUID().uuidString).jpg")
    guard let data = UIImage(cgImage: cropped).jpegData(compressionQuality: 0.88),
          !data.isEmpty, data.count <= 8 * 1024 * 1024 else {
      throw CameraImageError.imageTooLarge
    }
    try data.write(to: output, options: [.atomic, .completeFileProtectionUnlessOpen])
    return ["uri": output.absoluteString, "width": cropped.width, "height": cropped.height]
  }

  /// 사용자 지정 경계를 실제 최상단 원점 픽셀로 변환한다.
  private func crop(_ image: CGImage, area: [Double]) throws -> CGImage {
    guard area.count == 4, area.allSatisfy({ $0.isFinite && (0...1).contains($0) }),
          area[0] < area[2], area[1] < area[3] else {
      throw CameraImageError.invalidCrop
    }

    // 화면에서 선택된 가장자리 픽셀이 포함되도록 바깥 방향으로 반올림한다.
    let left = floor(area[0] * Double(image.width) + 0.000001)
    let top = floor(area[1] * Double(image.height) + 0.000001)
    let right = ceil(area[2] * Double(image.width) - 0.000001)
    let bottom = ceil(area[3] * Double(image.height) - 0.000001)
    let bounds = CGRect(x: left, y: top, width: right - left, height: bottom - top)
    guard let cropped = image.cropping(to: bounds) else {
      throw CameraImageError.invalidCrop
    }
    return cropped
  }

  /// OS에서 지원하는 Vision 언어의 글자와 좌표를 기기 안에서 얻는다.
  private func recognize(uri: String, language: String, imageId: String) throws -> [String: Any]? {
    guard let url = URL(string: uri), url.isFileURL,
          let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
      throw CameraImageError.invalidImage
    }

    // OS와 요청 리비전이 지원하는 언어만 선택한다.
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    let languageCode = ["ja": "ja-JP", "ko": "ko-KR", "en": "en-US"][language]
    let supported = try request.supportedRecognitionLanguages()
    guard let languageCode, supported.contains(languageCode) else { return nil }
    request.recognitionLanguages = [languageCode]
    try VNImageRequestHandler(cgImage: image, orientation: .up).perform([request])

    // Vision의 좌하단 정규화 좌표에서 공통 좌상단 픽셀 좌표로 바꾼다.
    let rows = (request.results ?? []).sorted { first, second in
      let firstRow = (first.boundingBox.midY / 0.008).rounded()
      let secondRow = (second.boundingBox.midY / 0.008).rounded()
      if firstRow == secondRow { return first.boundingBox.minX < second.boundingBox.minX }
      return firstRow > secondRow
    }
    let regions: [[String: Any]] = rows.compactMap { row in
      guard let candidate = row.topCandidates(1).first,
            !candidate.string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
      let box = row.boundingBox
      let left = Double(max(0, box.minX)) * Double(image.width)
      let right = Double(min(1, box.maxX)) * Double(image.width)
      let top = Double(max(0, 1 - box.maxY)) * Double(image.height)
      let bottom = Double(min(1, 1 - box.minY)) * Double(image.height)
      return [
        "sourceText": candidate.string,
        "polygon": [[left, top], [right, top], [right, bottom], [left, bottom]],
        "confidence": candidate.confidence,
      ]
    }
    return [
      "schemaVersion": 1,
      "imageId": imageId,
      "coordinateSpace": "image-pixels-top-left",
      "image": ["widthPx": image.width, "heightPx": image.height, "inputToImage": [1, 0, 0, 0, 1, 0]],
      "status": regions.isEmpty ? "NO_TEXT" : "OK",
      "regions": regions.enumerated().map { index, item in
        var region = item
        region["segmentId"] = "vision-\(index)"
        region["readingOrder"] = index
        return region
      },
    ]
  }
}
