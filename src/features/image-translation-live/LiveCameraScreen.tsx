import { randomUUID } from "expo-crypto";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, Text, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ServiceCard, ServicePage, ServiceText } from "@/features/services/ServicePage";
import { pairText } from "@/features/services/image-translation/WordFields";
import { languagePairs, type LanguagePair } from "@/features/services/image-translation/contracts";
import { translateExpression } from "@/features/services/image-translation/serviceApi";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { Button } from "@/ui/components";

import {
  LiveFramePolicy, type LiveDisplay, type LiveObservation, type LiveTranslationRequest,
} from "./frame-policy";
import {
  isLiveCameraAvailable, LiveCameraView, liveCameraPermission, requestLiveCameraPermission,
  type LiveCameraStatus,
} from "./native-camera";

type PendingTranslation = {
  request: LiveTranslationRequest;
  abort: AbortController;
};

/** 경로의 원문 언어로 실시간 번역 세션을 연다. 지원되는 언어가 아니면 기본 방향을 사용한다. */
export default function LiveCameraScreen() {
  const { t } = useAppLanguage();
  const { sourceLanguage } = useLocalSearchParams<{ sourceLanguage?: string }>();
  const pair = languagePairs.find(item => item.sourceLanguage === sourceLanguage) ?? languagePairs[0];
  return (
    <ServicePage
      title={t("실시간 카메라 번역", "リアルタイムカメラ翻訳")}
      description={t("가이드 안에 읽고 싶은 글자를 맞춰 주세요.", "読みたい文字をガイドに合わせてください。")}
    >
      <LiveCameraSession key={pair.sourceLanguage} pair={pair} />
    </ServicePage>
  );
}

// 한 로그인 세션과 언어 방향에서만 카메라·원문·번역을 유지한다.
function LiveCameraSession({ pair }: { pair: LanguagePair }) {
  const { api, isCurrentSession, sessionKey } = useAuth();
  const { t } = useAppLanguage();
  const router = useRouter();
  const [policy] = useState(() => new LiveFramePolicy());
  const [display, setDisplay] = useState<LiveDisplay>(() => policy.display(performance.now()));
  const [permission, setPermission] = useState(liveCameraPermission);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [focused, setFocused] = useState(false);
  const [started, setStarted] = useState(false);
  const [requestingPermission, setRequestingPermission] = useState(false);
  const [cameraState, setCameraState] = useState<LiveCameraStatus["state"]>("paused");
  const pending = useRef<PendingTranslation | null>(null);
  const nativeEpoch = useRef(-1);
  const readyEpoch = useRef<number | null>(null);
  const available = isLiveCameraAvailable();
  const active = available && started && focused && foreground && permission === "granted";

  // 화면을 나가거나 백그라운드에 진입하면 진행 중인 요청과 프레임을 함께 폐기한다.
  const clearScope = useCallback(() => {
    policy.reset();
    readyEpoch.current = null;
    nativeEpoch.current = -1;
    pending.current?.abort.abort();
  }, [policy]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setPermission(liveCameraPermission());
    return () => {
      clearScope();
      setCameraState("paused");
      setFocused(false);
    };
  }, [clearScope]));

  useEffect(() => {
    const listener = AppState.addEventListener("change", state => {
      if (state === "active") {
        setPermission(liveCameraPermission());
      } else {
        clearScope();
        setCameraState("paused");
      }
      setForeground(state === "active");
    });
    return () => listener.remove();
  }, [clearScope]);

  // 프레임이 끊겨도 유효 시간이 지나면 오버레이를 표시하지 않는다.
  const refreshDisplay = useCallback(() => {
    const next = policy.display(performance.now());
    const running = pending.current;
    if (running && !policy.isCurrent(running.request)) running.abort.abort();
    setDisplay(before => before.source === next.source && before.translation === next.translation
      && before.status === next.status ? before : next);
  }, [policy]);

  useEffect(() => {
    if (!active) return;

    // 첫 표시는 현재 세대의 카메라 상태 이벤트가 맡고 타이머는 이후 만료만 확인한다.
    const expiryTimer = setInterval(refreshDisplay, 100);
    return () => {
      clearInterval(expiryTimer);
      clearScope();
    };
  }, [active, clearScope, refreshDisplay]);

  // 사용자 동작으로 카메라 권한을 요청한다. 허가되면 이전 관측을 폐기한 뒤 새 미리보기를 준비한다.
  async function start(): Promise<void> {
    setRequestingPermission(true);
    try {
      const next = await requestLiveCameraPermission();
      setPermission(next);
      if (next === "granted") {
        // 새 카메라가 열리기 전에 이전 안정 영역과 취소 가능한 번역 요청을 초기화한다.
        clearScope();
        setCameraState("paused");
        setStarted(true);
      }
    } catch {
      setPermission(liveCameraPermission());
    } finally {
      setRequestingPermission(false);
    }
  }

  // 현재 카메라의 상태 이벤트를 반영한다. 비활성 화면이나 더 오래된 실행 세대의 이벤트는 버린다.
  function acceptStatus(event: LiveCameraStatus): void {
    if (!active || event.epoch < nativeEpoch.current) return;

    nativeEpoch.current = event.epoch;
    // 실제 프레임을 받는 상태와 세대를 함께 기록해 새 미리보기의 프레임만 번역 후보로 받는다.
    readyEpoch.current = event.state === "ready" || event.state === "limited" ? event.epoch : null;
    policy.changeEpoch(event.epoch);
    setCameraState(event.state);
    refreshDisplay();
  }

  // 최신 안정 프레임을 번역하되 이전 요청이 끝나기 전에는 새 요청을 보내지 않는다.
  function acceptFrame(frame: LiveObservation): void {
    if (!active || readyEpoch.current !== frame.epoch || !isCurrentSession(sessionKey)) return;

    policy.observe(frame, performance.now());
    refreshDisplay();
    if (pending.current) return;

    // 서비스 API가 응답 요청 ID를 검증하고 화면 정책이 관측 세대와 수명을 추가로 검증한다.
    const request = policy.begin(randomUUID(), performance.now());
    if (!request) return;

    const job = { request, abort: new AbortController() };
    pending.current = job;
    refreshDisplay();
    void translateExpression(api, job.abort.signal, request.requestId, pair, request.text, "PREVIEW")
      .then(translation => {
        if (!job.abort.signal.aborted && isCurrentSession(sessionKey)) {
          policy.complete(request, translation, performance.now());
          refreshDisplay();
        }
      })
      .catch(() => {
        if (!job.abort.signal.aborted && isCurrentSession(sessionKey)) {
          policy.fail(request, performance.now());
          refreshDisplay();
        }
      })
      .finally(() => {
        if (pending.current === job) pending.current = null;
      });
  }

  // 사진 촬영은 별도 정지 이미지 화면에서 새 인식 세션으로 시작한다.
  function openStillImage(): void {
    clearScope();
    router.replace("/image-translation");
  }

  const cameraReady = cameraState === "ready" || cameraState === "limited";
  const visible = active && cameraReady ? display : null;
  return (
    <ServiceCard>
      <ServiceText heading>{pairText(pair, t)}</ServiceText>
      {!available && (
        <ServiceText>{t("이 기기에서는 실시간 카메라를 이용할 수 없어요.", "この端末ではリアルタイムカメラを利用できません。")}</ServiceText>
      )}
      {available && !started && permission !== "denied" && (
        <>
          <ServiceText>{t("기기에서 읽은 글자만 번역 서버로 전송해요.", "端末が認識した文字だけを翻訳サーバーへ送信します。")}</ServiceText>
          <Button label={t("실시간 보기 시작", "リアルタイム表示を開始")} disabled={requestingPermission}
            onPress={() => void start()} />
        </>
      )}
      {permission === "denied" && available && (
        <>
          <ServiceText>{t("카메라 권한을 허용하거나 촬영한 사진을 선택해 주세요.", "カメラを許可するか、撮影済みの写真を選んでください。")}</ServiceText>
          <Button label={t("설정 열기", "設定を開く")} secondary onPress={() => void Linking.openSettings().catch(() => {})} />
        </>
      )}
      {active && LiveCameraView && (
        <>
          <View style={styles.preview} accessibilityLabel={t("후면 카메라 미리보기", "背面カメラのプレビュー")}>
            <LiveCameraView style={StyleSheet.absoluteFill} active={active} language={pair.sourceLanguage}
              onObservation={event => acceptFrame(event.nativeEvent)}
              onCameraStatus={event => acceptStatus(event.nativeEvent)} />
            <View pointerEvents="none" style={styles.guide} />
            {visible?.source && <LiveHighlight region={visible.source} />}
          </View>
          <LiveStatus cameraState={cameraState} display={visible} />
          {visible?.source && <ServiceText>{visible.source.text}</ServiceText>}
          {visible?.translation && (
            <Text accessibilityLiveRegion="polite" style={styles.translation}>{visible.translation}</Text>
          )}
        </>
      )}
      <Button label={t("사진 번역으로 이동", "写真翻訳へ移動")} secondary onPress={openStillImage} />
    </ServiceCard>
  );
}

// 카메라 수명과 번역 상태의 현재 안내를 표시한다. 장치 중단·권한 관련 메시지를 번역 진행 상태보다 우선한다.
function LiveStatus({ cameraState, display }: { cameraState: LiveCameraStatus["state"]; display: LiveDisplay | null }) {
  const { t } = useAppLanguage();
  if (cameraState === "heat") return <ServiceText>{t("기기가 뜨거워 미리보기를 잠시 중지했어요.", "端末が熱いため一時停止しました。")}</ServiceText>;
  if (cameraState === "unsupportedLanguage") return <ServiceText>{t("이 기기의 실시간 OCR이 이 언어를 지원하지 않아요.", "この端末のリアルタイムOCRはこの言語に対応していません。")}</ServiceText>;
  if (cameraState === "failed" || cameraState === "unavailable") return <ServiceText>{t("카메라를 열 수 없어요. 사진 번역을 이용해 주세요.", "カメラを開けません。写真翻訳をご利用ください。")}</ServiceText>;
  if (cameraState === "paused") return <ServiceText>{t("카메라를 준비하고 있어요.", "カメラを準備しています。")}</ServiceText>;

  // 카메라가 사용 가능할 때는 현재 글자와 함께 보여 줄 번역 진행·네트워크 상태를 선택한다.
  if (display?.status === "network") return <ServiceText>{t("연결을 확인해 주세요. 원문은 계속 볼 수 있어요.", "接続を確認してください。原文は引き続き確認できます。")}</ServiceText>;
  if (display?.status === "working") return <ServiceText>{t("번역하는 중", "翻訳中")}</ServiceText>;
  if (display?.status === "steady") return <ServiceText>{t("글자에 초점을 맞추고 잠시 멈춰 주세요.", "文字にピントを合わせて少し止めてください。")}</ServiceText>;
  if (cameraState === "limited") return <ServiceText>{t("기기 상태에 맞춰 갱신 속도를 줄였어요.", "端末の状態に合わせて更新頻度を下げています。")}</ServiceText>;
  return null;
}

// 현재 안정 영역의 위치를 카메라 표시와 같은 퍼센트 좌표로 그린다.
function LiveHighlight({ region }: { region: NonNullable<LiveDisplay["source"]> }) {
  const { x, y, width, height } = region.rect;
  return <View pointerEvents="none" style={[styles.highlight, {
    left: `${x * 100}%`,
    top: `${y * 100}%`,
    width: `${width * 100}%`,
    height: `${height * 100}%`,
  }]} />;
}

const styles = StyleSheet.create({
  preview: { height: 320, borderRadius: 12, overflow: "hidden", backgroundColor: "#10171e" },
  guide: {
    position: "absolute", left: "7%", top: "28%", width: "86%", height: "44%",
    borderWidth: 2, borderRadius: 10, borderColor: "#ffffff",
  },
  highlight: { position: "absolute", borderWidth: 2, borderRadius: 4, borderColor: "#80f0c6" },
  translation: { fontSize: 16, fontWeight: "700", color: "#ffffff", backgroundColor: "#1a3241", padding: 10, borderRadius: 8 },
});
