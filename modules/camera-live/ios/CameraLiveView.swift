import AVFoundation
import ExpoModulesCore
import QuartzCore
import UIKit

/// 후면 카메라를 표시하고 화면 상태에 맞는 관측만 Expo에 전달한다.
final class CameraLiveView: ExpoView {
  let onObservation = EventDispatcher()
  let onCameraStatus = EventDispatcher()

  private let preview = AVCaptureVideoPreviewLayer()
  private lazy var capture = CameraLiveCapture(
    onStatus: { [weak self] state, epoch in self?.publishStatus(state, epoch: epoch) },
    onObservation: { [weak self] observation in self?.publishObservation(observation) }
  )

  private var epoch = 0
  private var plan = CapturePlan()
  private var requested = false
  private var language = "ja"
  private var appForeground = true
  private var captureInterrupted = false
  private var captureFailed = false

  /// 미리보기 레이어와 화면·발열·전력 상태 알림을 설치한다.
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    backgroundColor = .black
    clipsToBounds = true
    preview.session = capture.session
    preview.videoGravity = .resizeAspectFill
    layer.addSublayer(preview)
    appForeground = UIApplication.shared.applicationState == .active

    // 성능 모드와 전면 화면이 바뀌면 현재 OCR 세대를 즉시 갱신한다.
    _ = ProcessInfo.processInfo.thermalState
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(resignForeground),
                       name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(enterForeground),
                       name: UIApplication.didBecomeActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(refreshFromNotification),
                       name: ProcessInfo.thermalStateDidChangeNotification, object: nil)
    center.addObserver(self, selector: #selector(refreshFromNotification),
                       name: .NSProcessInfoPowerStateDidChange, object: nil)
    center.addObserver(self, selector: #selector(interruptCapture),
                       name: AVCaptureSession.wasInterruptedNotification, object: capture.session)
    center.addObserver(self, selector: #selector(resumeInterruptedCapture),
                       name: AVCaptureSession.interruptionEndedNotification, object: capture.session)
    center.addObserver(self, selector: #selector(reportCaptureError),
                       name: AVCaptureSession.runtimeErrorNotification, object: capture.session)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  /// 실제 미리보기 크기가 달라지면 이전 화면 좌표를 폐기한다.
  override func layoutSubviews() {
    super.layoutSubviews()
    preview.frame = bounds
    refreshCapture()
  }

  /// React 화면이 사라질 때 카메라를 닫고 관측 세대를 교체한다.
  override func didMoveToWindow() {
    super.didMoveToWindow()
    refreshCapture()
  }

  // JavaScript의 전경·동의 제어를 기록하고 센서의 상태를 다시 맞춘다.
  func setActive(_ next: Bool) {
    requested = next
    refreshCapture()
  }

  // 지정한 원어에 대응하는 Vision 모델로만 인식한다.
  func setLanguage(_ next: String) {
    language = next
    refreshCapture()
  }

  // 화면과 권한·전력 조건을 한 계획으로 만들고, 바뀐 계획만 큐에 넘긴다.
  private func refreshCapture() {
    let process = ProcessInfo.processInfo
    let state: CameraState
    if !requested || !appForeground || window == nil || bounds.isEmpty || captureInterrupted {
      state = .paused
    } else if AVCaptureDevice.authorizationStatus(for: .video) != .authorized {
      state = .unavailable
    } else if captureFailed {
      state = .failed
    } else if process.thermalState == .serious || process.thermalState == .critical {
      state = .heat
    } else if process.thermalState == .fair || process.isLowPowerModeEnabled {
      state = .limited
    } else {
      state = .ready
    }
    let next = CapturePlan(state: state, viewport: bounds.size, language: language)

    // 세대가 바뀌면 이전 표시를 먼저 내리고 센서 큐에 새 계획을 넘긴다.
    guard plan != next else { return }
    plan = next
    epoch += 1
    let initialState: CameraState = state.samplesFrames ? .paused : state
    onCameraStatus(["epoch": epoch, "state": initialState.rawValue])
    capture.apply(next, epoch: epoch)
  }

  // 관측이 큐를 나오는 동안 화면이 바뀌었는지 다시 확인한다.
  private func publishObservation(_ observation: CameraLiveObservation) {
    guard observation.epoch == epoch else { return }
    let regions: [[String: Any]] = observation.regions.map { region in
      let rect = region.rect
      return [
        "text": region.text,
        "rect": ["x": rect.minX, "y": rect.minY, "width": rect.width, "height": rect.height]
      ]
    }
    onObservation([
      "epoch": observation.epoch,
      "sequence": observation.sequence,
      "ageMs": (CACurrentMediaTime() - observation.sampledAt) * 1_000,
      "steady": observation.steady,
      "regions": regions
    ])
  }

  // 현재 미리보기 레이어의 방향을 버퍼와 일치시킨 상태에서 활성화를 알린다.
  private func publishStatus(_ state: CameraState, epoch: Int) {
    guard self.epoch == epoch else { return }
    if let connection = preview.connection { CameraLiveCapture.setPortrait(connection) }
    onCameraStatus(["epoch": epoch, "state": state.rawValue])
  }

  // 전면 활동을 잃는 즉시 현재 인식을 폐기한다.
  @objc private func resignForeground() {
    appForeground = false
    refreshCapture()
  }

  // 기존에 시작한 화면만 전면에서 다시 센서를 연다.
  @objc private func enterForeground() {
    appForeground = true
    refreshCapture()
  }

  // 배터리·발열 알림은 메인 스레드에서 상태 변경으로 반영한다.
  @objc nonisolated private func refreshFromNotification() {
    DispatchQueue.main.async { [weak self] in self?.refreshCapture() }
  }

  // 다른 시스템 활동이 카메라를 사용하면 센서 수집을 잠시 중단한다.
  @objc nonisolated private func interruptCapture() {
    DispatchQueue.main.async { [weak self] in
      self?.captureInterrupted = true
      self?.refreshCapture()
    }
  }

  // 센서 점유가 풀려도 전면·권한 조건을 다시 확인한다.
  @objc nonisolated private func resumeInterruptedCapture() {
    DispatchQueue.main.async { [weak self] in
      self?.captureInterrupted = false
      self?.refreshCapture()
    }
  }

  // 치명적 런타임 오류를 새 상태에 반영해 예전 프레임을 폐기한다.
  @objc nonisolated private func reportCaptureError() {
    DispatchQueue.main.async { [weak self] in
      self?.captureFailed = true
      self?.refreshCapture()
    }
  }
}
