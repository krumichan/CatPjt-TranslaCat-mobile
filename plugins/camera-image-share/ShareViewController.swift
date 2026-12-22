import UIKit
import UniformTypeIdentifiers

/// 공유 확장에 들어온 단일 이미지를 사용자가 확인한 뒤 앱의 공유 보관함에 넣는다.
final class ShareViewController: UIViewController {
  private let save = UIButton(type: .system)
  private let cancel = UIButton(type: .system)
  private let message = UILabel()

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground

    // 사용자가 원래 화면으로 돌아간 뒤 앱에서 공유 사진을 열도록 안내한다.
    message.font = .preferredFont(forTextStyle: .body)
    message.adjustsFontForContentSizeCategory = true
    message.numberOfLines = 0
    message.text = text("번역할 사진을 임시 보관합니다. 이후 TranslaCat의 이미지 번역에서 열어 주세요.",
                        "翻訳する写真を一時保存します。TranslaCatの画像翻訳で開いてください。",
                        "Save this photo temporarily, then open it in TranslaCat Image Translation.")
    save.setTitle(text("임시 저장", "一時保存", "Save photo"), for: .normal)
    cancel.setTitle(text("취소", "キャンセル", "Cancel"), for: .normal)
    save.addTarget(self, action: #selector(savePhoto), for: .touchUpInside)
    cancel.addTarget(self, action: #selector(close), for: .touchUpInside)
    let stack = UIStackView(arrangedSubviews: [message, save, cancel])
    stack.axis = .vertical
    stack.spacing = 14
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 20),
      stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
      stack.bottomAnchor.constraint(lessThanOrEqualTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -20),
    ])
  }

  /// JPEG, PNG, HEIC의 단일 파일 표현만 읽고 콜백에서 제공 파일을 반납한다.
  @objc private func savePhoto() {
    let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
    let attachments = items.flatMap { $0.attachments ?? [] }
    guard attachments.count == 1, let item = attachments.first,
          let type = [UTType.jpeg, .png, .heic, .image].first(where: {
            item.hasItemConformingToTypeIdentifier($0.identifier)
          }) else {
      showUnavailable()
      return
    }

    // 제공 파일 URL은 완료 콜백 안에서만 유효하다. 보관함 기록을 확인한 다음 확장을 닫는다.
    save.isEnabled = false
    cancel.isEnabled = false
    item.loadFileRepresentation(forTypeIdentifier: type.identifier) { [weak self] url, _ in
      let saved: Bool
      do {
        guard let url else {
          DispatchQueue.main.async { self?.showUnavailable() }
          return
        }
        try CameraShareFiles.stage(url)
        saved = true
      } catch {
        saved = false
      }
      DispatchQueue.main.async {
        if saved {
          self?.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
        } else {
          self?.showUnavailable()
        }
      }
    }
  }

  /// 현재 확장 요청을 취소한다.
  @objc private func close() {
    extensionContext?.cancelRequest(withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError, userInfo: nil))
  }

  /// 파일 이름이나 파일 제공자 오류를 노출하지 않고 다시 선택을 안내한다.
  private func showUnavailable() {
    message.text = text("사진을 보관하지 못했어요. JPG, PNG 또는 HEIC 사진 한 장을 다시 선택해 주세요.",
                        "写真を保存できません。JPG、PNG、HEICのいずれかを一枚選択してください。",
                        "The photo could not be saved. Select one JPG, PNG, or HEIC image.")
    save.isEnabled = true
    cancel.isEnabled = true
  }

  /// 기기의 첫 번째 선호 언어에 맞는 확장 문구를 반환한다.
  private func text(_ korean: String, _ japanese: String, _ english: String) -> String {
    switch Locale.preferredLanguages.first?.split(separator: "-").first {
    case "ko": return korean
    case "ja": return japanese
    default: return english
    }
  }
}
