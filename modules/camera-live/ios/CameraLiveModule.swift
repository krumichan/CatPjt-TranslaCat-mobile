import AVFoundation
import ExpoModulesCore

/// 로그인된 미리보기 화면에서 사용하는 로컬 카메라와 권한 인터페이스.
public final class CameraLiveModule: Module {
  /// 후면 카메라 유무, 권한, View의 네이티브 이벤트를 JavaScript에 연결한다.
  public func definition() -> ModuleDefinition {
    Name("TranslaCatCameraLive")

    Function("isAvailable") {
      AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) != nil
    }

    Function("permissionStatus") {
      Self.permissionStatus()
    }

    AsyncFunction("requestPermission") { (promise: Promise) in
      // 이미 정해진 시스템 권한을 읽고, 처음인 경우에만 권한 요청을 시도한다.
      if AVCaptureDevice.authorizationStatus(for: .video) != .notDetermined {
        promise.resolve(Self.permissionStatus())
        return
      }
      AVCaptureDevice.requestAccess(for: .video) { _ in
        promise.resolve(Self.permissionStatus())
      }
    }

    View(CameraLiveView.self) {
      Events("onObservation", "onCameraStatus")

      Prop("active") { (view: CameraLiveView, active: Bool) in
        view.setActive(active)
      }

      Prop("language") { (view: CameraLiveView, language: String) in
        view.setLanguage(language)
      }
    }
  }

  // iOS의 제한과 거부는 둘 다 화면에서 사용할 수 없는 권한으로 전달한다.
  private static func permissionStatus() -> String {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized: "granted"
    case .notDetermined: "undetermined"
    default: "denied"
    }
  }
}
