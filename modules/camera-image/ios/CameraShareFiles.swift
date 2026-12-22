import Foundation
import ImageIO
import UniformTypeIdentifiers

/// OS 공유 확장과 앱 사이에서 선택 이미지 한 장을 짧게 보관하는 App Group 저장소다.
enum CameraShareFiles {
  private static let groupKey = "TranslaCatCameraShareGroup"
  private static let ownerKey = "TranslaCatCameraShareOwner"
  private static let ttl: TimeInterval = 15 * 60
  private static let maxBytes = 8 * 1024 * 1024
  private static let maxPixels = 32_000_000
  private static let maxPending = 4

  private enum InboxError: Error {
    case inaccessible, unsupported, tooLarge, full
  }

  /// 공유 확장의 파일 표현을 유효한 동안 복사한 뒤 원자적으로 공개한다.
  static func stage(_ source: URL) throws {
    guard let inbox = try directory() else { throw InboxError.inaccessible }
    let scoped = source.startAccessingSecurityScopedResource()
    defer { if scoped { source.stopAccessingSecurityScopedResource() } }

    // 파일만 받으며 허용 크기와 실제 이미지 종류를 각각 검사한다.
    let values = try source.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
    guard values.isRegularFile == true, values.isSymbolicLink != true else { throw InboxError.unsupported }
    let entries = try liveEntries(inbox)
    guard entries.count < maxPending else { throw InboxError.full }
    let id = UUID().uuidString.lowercased()
    let partial = inbox.appendingPathComponent(id + ".partial")
    let pending = inbox.appendingPathComponent(id + ".pending")
    defer { try? FileManager.default.removeItem(at: partial) }
    try copyBounded(source, to: partial)
    try validateImage(partial)

    // 보정된 이미지는 앱이 소비할 때 생성한다. 여기서는 원래 파일명을 남기지 않는다.
    try FileManager.default.moveItem(at: partial, to: pending)
  }

  /// 현재 앱에서 확인할 수 있는 미소비 공유 항목의 임시 ID와 접수 시각을 반환한다.
  static func pending() throws -> [[String: Any]] {
    guard let inbox = try directory() else { return [] }

    return try liveEntries(inbox)
      .filter { $0.url.pathExtension == "pending" }
      .sorted { $0.modified > $1.modified }
      .map { entry in
        ["id": entry.url.deletingPathExtension().lastPathComponent, "receivedAt": entry.modified.timeIntervalSince1970 * 1000]
      }
  }

  /// 소비 대상 이름을 UUID로 제한하고, 앱이 동시에 읽어도 한 호출만 파일을 얻는다.
  static func take(_ id: String) throws -> URL? {
    guard UUID(uuidString: id)?.uuidString.lowercased() == id, let inbox = try directory() else { return nil }
    let pending = inbox.appendingPathComponent(id + ".pending")
    let claimed = inbox.appendingPathComponent(id + ".claimed")
    guard try liveEntries(inbox).contains(where: { $0.url == pending }) else { return nil }

    do {
      try FileManager.default.moveItem(at: pending, to: claimed)
      return claimed
    } catch let failure as CocoaError where failure.code == .fileNoSuchFile {
      return nil
    }
  }

  /// App Group이 없는 일반 빌드에서는 공유 디렉터리를 만들지 않는다.
  private static func directory() throws -> URL? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: groupKey) as? String,
          let owner = Bundle.main.object(forInfoDictionaryKey: ownerKey) as? String,
          owner.range(of: "^[A-Za-z0-9.-]+$", options: .regularExpression) != nil else { return nil }
    guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
      throw InboxError.inaccessible
    }

    let inbox = container.appendingPathComponent("CameraTranslationInbox-" + owner, isDirectory: true)
    try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
    return inbox
  }

  /// 앱이 만든 UUID 파일만 정리하며 만료된 원본과 소비 중 사본을 제거한다.
  private static func liveEntries(_ directory: URL) throws -> [(url: URL, modified: Date)] {
    let now = Date()
    let manager = FileManager.default
    let keys: Set<URLResourceKey> = [.isRegularFileKey, .isSymbolicLinkKey, .contentModificationDateKey]
    let urls = try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))
    return urls.compactMap { url in
      guard ["partial", "pending", "claimed"].contains(url.pathExtension),
            UUID(uuidString: url.deletingPathExtension().lastPathComponent) != nil,
            let values = try? url.resourceValues(forKeys: keys),
            values.isRegularFile == true, values.isSymbolicLink != true,
            let modified = values.contentModificationDate else { return nil }

      if now.timeIntervalSince(modified) >= ttl {
        try? manager.removeItem(at: url)
        return nil
      }
      return (url, modified)
    }
  }

  /// 대상 파일을 스트리밍으로 제한 크기까지만 암호화된 App Group 저장소에 쓴다.
  private static func copyBounded(_ source: URL, to target: URL) throws {
    let attributes: [FileAttributeKey: Any] = [.protectionKey: FileProtectionType.completeUnlessOpen]
    guard FileManager.default.createFile(atPath: target.path, contents: nil, attributes: attributes) else {
      throw InboxError.inaccessible
    }
    let input = try FileHandle(forReadingFrom: source)
    defer { try? input.close() }
    let output = try FileHandle(forWritingTo: target)
    defer { try? output.close() }

    // 제공자가 보고한 크기와 관계없이 실제 복사 데이터가 제한을 넘으면 폐기한다.
    var bytes = 0
    while let data = try input.read(upToCount: 32 * 1024), !data.isEmpty {
      bytes += data.count
      guard bytes <= maxBytes else { throw InboxError.tooLarge }
      try output.write(contentsOf: data)
    }
    guard bytes > 0 else { throw InboxError.unsupported }
  }

  /// 메모리에 전체 픽셀을 열기 전에 JPEG·PNG·HEIC 한 장의 실제 헤더를 확인한다.
  private static func validateImage(_ file: URL) throws {
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
          CGImageSourceGetCount(source) == 1,
          let type = CGImageSourceGetType(source),
          [UTType.jpeg.identifier, UTType.png.identifier, UTType.heic.identifier].contains(type as String),
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any],
          let width = properties[kCGImagePropertyPixelWidth as String] as? Int,
          let height = properties[kCGImagePropertyPixelHeight as String] as? Int,
          width > 0, height > 0, width <= maxPixels / height else {
      throw InboxError.unsupported
    }
  }
}
