import AVFoundation
import CoreImage
import QuartzCore
import Vision

enum CameraState: String, Sendable {
  case ready, limited, paused, heat, unavailable, unsupportedLanguage, failed

  var samplesFrames: Bool { self == .ready || self == .limited }
}

struct CapturePlan: Equatable, Sendable {
  var state: CameraState = .paused
  var viewport: CGSize = .zero
  var language = "ja"
}

/// 화면에 표시할 문자열과 화면의 정규화 좌표.
struct CameraLiveRegion: Sendable {
  let text: String
  let rect: CGRect
}

/// 인식 문자열과 위치만 전달하는 불변 사본.
struct CameraLiveObservation: Sendable {
  let epoch: Int
  let sequence: Int
  let sampledAt: CFTimeInterval
  let steady: Bool
  let regions: [CameraLiveRegion]
}

/// 카메라와 Vision을 전용 큐에서 직렬화한다. UIKit 표시 상태는 다루지 않는다.
final class CameraLiveCapture: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
  let session = AVCaptureSession()

  private let output = AVCaptureVideoDataOutput()
  private let captureQueue = DispatchQueue(label: "translacat.camera-live.capture", qos: .userInitiated)
  private let imageContext = CIContext(options: [.cacheIntermediates: false])
  private let onStatus: @MainActor (CameraState, Int) -> Void
  private let onObservation: @MainActor (CameraLiveObservation) -> Void

  private let stateLock = NSLock()
  private var epoch = 0
  private var plan = CapturePlan()
  private var device: AVCaptureDevice?
  private var configured = false
  private var recognitionRequest: VNRecognizeTextRequest?
  private var recognitionEpoch = -1
  private var frameSequence = 0
  private var lastSampleAt: CFTimeInterval = -1

  /// 변경된 카메라 상태와 관측 값은 메인 스레드에서만 소비한다.
  init(
    onStatus: @escaping @MainActor (CameraState, Int) -> Void,
    onObservation: @escaping @MainActor (CameraLiveObservation) -> Void
  ) {
    self.onStatus = onStatus
    self.onObservation = onObservation
    super.init()
  }

  deinit {
    let session = self.session
    let output = self.output
    captureQueue.async {
      output.setSampleBufferDelegate(nil, queue: nil)
      if session.isRunning { session.stopRunning() }
    }
  }

  // 새 세대를 즉시 고정해 이전 화면으로 처리한 프레임의 전달을 막는다.
  func apply(_ next: CapturePlan, epoch nextEpoch: Int) {
    stateLock.lock()
    plan = next
    epoch = nextEpoch
    stateLock.unlock()
    captureQueue.async { [weak self] in self?.synchronizeSession(next, epoch: nextEpoch) }
  }

  // 메인 스레드가 교체한 설정을 캡처 큐에서 일관되게 읽는다.
  private func snapshot() -> (CapturePlan, Int) {
    stateLock.lock()
    defer { stateLock.unlock() }
    return (plan, epoch)
  }

  // 카메라 경합을 피하도록 상태 변경과 Vision 요청 생성을 캡처 큐에서 직렬화한다.
  private func synchronizeSession(_ next: CapturePlan, epoch: Int) {
    guard snapshot().1 == epoch else { return }
    guard next.state.samplesFrames else {
      recognitionRequest = nil
      recognitionEpoch = -1
      if session.isRunning { session.stopRunning() }
      return
    }

    // 언어 미지원과 카메라 설정 실패를 각각 화면에 알려준다.
    guard let request = requestForLanguage(next.language) else {
      recognitionRequest = nil
      recognitionEpoch = -1
      if session.isRunning { session.stopRunning() }
      emitStatus(.unsupportedLanguage, epoch: epoch)
      return
    }
    guard configured || configureSession() else {
      recognitionRequest = nil
      recognitionEpoch = -1
      emitStatus(.failed, epoch: epoch)
      return
    }
    recognitionRequest = request
    recognitionEpoch = epoch
    lastSampleAt = -1
    if !session.isRunning { session.startRunning() }
    emitStatus(session.isRunning ? next.state : .failed, epoch: epoch)
  }

  // 후면 영상만 열고 지원하는 720p 이내 영상 프리셋을 선택한다.
  private func configureSession() -> Bool {
    guard let backCamera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
          let input = try? AVCaptureDeviceInput(device: backCamera) else { return false }

    session.beginConfiguration()
    defer { session.commitConfiguration() }
    guard session.canAddInput(input), session.canAddOutput(output) else { return false }
    if session.canSetSessionPreset(.hd1280x720) {
      session.sessionPreset = .hd1280x720
    } else if session.canSetSessionPreset(.medium) {
      session.sessionPreset = .medium
    } else {
      return false
    }

    // 늦은 프레임은 이전 관측에 쌓지 않으며 촬영/음성 파일도 생성하지 않는다.
    session.addInput(input)
    output.alwaysDiscardsLateVideoFrames = true
    output.setSampleBufferDelegate(self, queue: captureQueue)
    session.addOutput(output)
    if let connection = output.connection(with: .video) {
      Self.setPortrait(connection)
    }
    setContinuousFocus(backCamera)
    device = backCamera
    configured = true
    return true
  }

  // 현재 OS에서 이 언어를 지원하는 가장 빠른 Vision 모드를 선택한다.
  private func requestForLanguage(_ language: String) -> VNRecognizeTextRequest? {
    guard ["ja", "ko", "en"].contains(language) else { return nil }
    let request = VNRecognizeTextRequest()
    let levels: [VNRequestTextRecognitionLevel] = [.fast, .accurate]
    for level in levels {
      request.recognitionLevel = level
      if let supported = try? request.supportedRecognitionLanguages(),
         let code = supported.first(where: { $0 == language || $0.hasPrefix(language + "-") }) {
        request.recognitionLanguages = [code]
        request.usesLanguageCorrection = false
        return request
      }
    }
    return nil
  }

  // 중앙 가이드의 대상이 달라질 때 연속 초점과 노출이 지원되면 센서에 적용한다.
  private func setContinuousFocus(_ device: AVCaptureDevice) {
    do {
      try device.lockForConfiguration()
    } catch {
      return
    }
    defer { device.unlockForConfiguration() }
    if device.isFocusModeSupported(.continuousAutoFocus) {
      device.focusMode = .continuousAutoFocus
    }
    if device.isExposureModeSupported(.continuousAutoExposure) {
      device.exposureMode = .continuousAutoExposure
    }
  }

  // 프로젝트의 portrait 설정에 맞게 버퍼와 미리보기에 같은 회전을 적용한다.
  static func setPortrait(_ connection: AVCaptureConnection) {
    if #available(iOS 17.0, *), connection.isVideoRotationAngleSupported(90) {
      connection.videoRotationAngle = 90
    } else if connection.isVideoOrientationSupported {
      connection.videoOrientation = .portrait
    }
    if connection.isVideoMirroringSupported {
      connection.automaticallyAdjustsVideoMirroring = false
      connection.isVideoMirrored = false
    }
  }

  /// 유효한 새 프레임에서만 중앙 가이드의 글자 영역을 인식한다.
  func captureOutput(
    _ output: AVCaptureOutput,
    didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    let (current, epoch) = snapshot()
    let sampledAt = CACurrentMediaTime()
    let interval = current.state == .limited ? 1.0 : 0.5
    guard current.state.samplesFrames, epoch == recognitionEpoch, let request = recognitionRequest,
          sampledAt - lastSampleAt >= interval,
          let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    lastSampleAt = sampledAt
    frameSequence += 1
    let sequence = frameSequence

    // 센서가 초점이나 노출을 조정하는 동안에는 이전 영역과 안정 판정을 중지한다.
    if let device, device.isAdjustingFocus || device.isAdjustingExposure {
      emitObservation([], steady: false, epoch: epoch, sequence: sequence, sampledAt: sampledAt)
      return
    }
    autoreleasepool {
      let source = CIImage(cvPixelBuffer: pixelBuffer)
      let frame = source.extent.size
      guard frame.width <= frame.height, max(frame.width, frame.height) <= 1_280,
            let geometry = CameraLiveGeometry(frame: frame, viewport: current.viewport),
            let crop = imageContext.createCGImage(source, from: geometry.crop) else {
        emitObservation([], steady: false, epoch: epoch, sequence: sequence, sampledAt: sampledAt)
        return
      }

      // 이미 잘라낸 upright 영상에서만 OCR을 수행해 Vision 좌표의 기준을 고정한다.
      do {
        try VNImageRequestHandler(cgImage: crop, orientation: .up).perform([request])
        let regions = regionsForPreview(request.results ?? [], geometry: geometry)
        emitObservation(regions, steady: true, epoch: epoch, sequence: sequence, sampledAt: sampledAt)
      } catch {
        emitObservation([], steady: false, epoch: epoch, sequence: sequence, sampledAt: sampledAt)
      }
    }
  }

  // 영역은 화면 중앙에 가까운 순으로 최대 열두 개만 전송한다.
  private func regionsForPreview(
    _ observations: [VNRecognizedTextObservation],
    geometry: CameraLiveGeometry
  ) -> [CameraLiveRegion] {
    let regions = observations.compactMap { observation -> CameraLiveRegion? in
      guard let text = observation.topCandidates(1).first?.string, !text.isEmpty else { return nil }
      let rect = geometry.rectangleOnPreview(observation.boundingBox)
      return rect.isNull || rect.isEmpty ? nil : CameraLiveRegion(text: text, rect: rect)
    }.sorted { left, right in
      hypot(left.rect.midX - 0.5, left.rect.midY - 0.5)
        < hypot(right.rect.midX - 0.5, right.rect.midY - 0.5)
    }
    return Array(regions.prefix(12))
  }

  // 관측 값은 사본으로 전달하고 픽셀 버퍼는 큐 밖으로 넘기지 않는다.
  private func emitObservation(
    _ regions: [CameraLiveRegion], steady: Bool, epoch: Int, sequence: Int, sampledAt: CFTimeInterval
  ) {
    let observation = CameraLiveObservation(
      epoch: epoch, sequence: sequence, sampledAt: sampledAt, steady: steady, regions: regions
    )
    DispatchQueue.main.async { [weak self] in
      guard let self, snapshot().1 == epoch else { return }
      onObservation(observation)
    }
  }

  // 현재 세대의 실행 상태만 표시 스레드로 전달한다.
  private func emitStatus(_ state: CameraState, epoch: Int) {
    DispatchQueue.main.async { [weak self] in
      guard let self, snapshot().1 == epoch else { return }
      onStatus(state, epoch)
    }
  }
}
