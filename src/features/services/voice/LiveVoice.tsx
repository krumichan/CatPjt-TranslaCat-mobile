import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioStream } from "expo-audio";
import { randomUUID } from "expo-crypto";
import { AppState, Switch, View } from "react-native";

import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { Button, Screen } from "@/ui/components";
import { ServiceCard, ServiceText } from "../ServicePage";
import { devicePlayback, playbackFrame } from "./devicePlayback";
import { VoiceChannelSocket } from "./VoiceChannelSocket";
import { VoicePcmFrameEncoder } from "./voicePcm";
import type {
  VoiceChannel, VoiceChannelStatus, VoiceLanguage, VoiceMode, VoicePublicEvent, VoiceSessionResponse, VoiceWebSocketTicketResponse,
} from "./contracts";

const labels: Record<VoiceLanguage, string> = { ko: "한국어", ja: "일본어", en: "영어" };
const modes: Record<VoiceMode, string> = { MIC: "마이크", MEDIA: "미디어", MEETING: "회의" };
const channels: Record<VoiceMode, VoiceChannel[]> = { MIC: ["SELF"], MEDIA: ["REMOTE"], MEETING: ["SELF", "REMOTE"] };
const channelLabel: Record<VoiceChannel, string> = { SELF: "내 마이크", REMOTE: "재생 중인 소리" };
const statusLabels: Record<VoiceChannelStatus, string> = {
  DISCONNECTED: "대기 중", CONNECTING: "연결 중", STREAMING: "듣는 중",
  BACKPRESSURED: "앞선 음성 처리 중", RECONNECTING: "다시 연결 중", ERROR: "연결 오류",
};
type Utterance = {
  key: string;
  channel: VoiceChannel;
  source: string;
  translation: string;
  pending: boolean;
  failed: boolean;
};
type Run = {
  mode: VoiceMode;
  nativeId: string;
  abort: AbortController;
  sockets: Partial<Record<VoiceChannel, VoiceChannelSocket>>;
  removeListeners: (() => void)[];
  id: string | null;
  stopping: boolean;
  waitingForMicForeground: boolean;
  finish: Promise<void> | null;
  encoder: VoicePcmFrameEncoder;
};
const initialState: Record<VoiceChannel, VoiceChannelStatus> = { SELF: "DISCONNECTED", REMOTE: "DISCONNECTED" };

/** 권한 화면에서 복귀할 때까지 기다린다. 사용자가 종료하거나 화면을 닫으면 false를 반환한다. */
function waitForMicForeground(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (AppState.currentState === "active" || AppState.currentState == null) return Promise.resolve(true);

  // 이미 앱이 활성 상태면 기다리지 않는다. 권한 화면에 머물면 복귀와 취소를 함께 구독한다.
  return new Promise(resolve => {
    const subscription = AppState.addEventListener("change", next => {
      if (next === "active") settle(true);
    });
    function onAbort() {
      settle(false);
    }
    // 두 구독을 먼저 해제하고 결과를 반환해 다음 앱 상태 이벤트가 현재 요청을 다시 완료하지 못하게 한다.
    function settle(foreground: boolean) {
      subscription.remove();
      signal.removeEventListener("abort", onAbort);
      resolve(foreground);
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** 서버 원문을 노출하지 않고 시작 실패에 대한 조치 안내를 고른다. */
function voiceStartProblem(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  // 이미 사용 중인 세션, 할당 시간과 권한 문제를 정해진 메시지로 구분한다.
  if (error.status === 401) return "로그인 상태를 확인한 뒤 음성 번역을 다시 시작해 주세요.";
  if (error.serverCode === "VOICE_ACTIVE_SESSION_EXISTS") {
    return "이미 실행 중인 음성 번역이 있어요. 다른 기기나 웹에서 번역을 종료한 뒤 다시 시작해 주세요.";
  }
  if (error.serverCode === "VOICE_DAILY_LIMIT_EXCEEDED") return "오늘 사용할 수 있는 음성 번역 시간을 모두 썼어요.";
  if (error.status === 403 || error.serverCode === "VOICE_ROLE_NOT_ALLOWED") {
    return "이 계정에서는 음성 번역을 사용할 수 없어요.";
  }
  return fallback;
}

/** 입력 옵션과 최신 발화를 표시하는 실시간 번역 세션을 관리한다. */
export function LiveVoice({ setupHeader }: { setupHeader: ReactNode }) {
  const { api, isCurrentSession, sessionKey } = useAuth();
  const client = useQueryClient();
  const [mode, setMode] = useState<VoiceMode>("MIC");
  const [target, setTarget] = useState<VoiceLanguage>("ko");
  const [source, setSource] = useState<Record<VoiceChannel, VoiceLanguage | null>>({ SELF: null, REMOTE: null });
  const [manual, setManual] = useState(false);
  const [saveTranscript, setSaveTranscript] = useState(false);
  const [state, setState] = useState(initialState);
  const [phase, setPhase] = useState<"idle" | "preparing" | "live" | "finishing">("idle");
  const [problem, setProblem] = useState("");
  const [segments, setSegments] = useState<Utterance[]>([]);
  const run = useRef<Run | null>(null);
  const alive = useRef(false);
  const active = phase !== "idle";
  const hasPlayback = devicePlayback?.isSupported() ?? false;
  const validSources = !manual || channels[mode].every(channel => source[channel]);

  const { stream } = useAudioStream({
    sampleRate: 16000, channels: 1, encoding: "float32",
    // 준비된 마이크 채널에 대해서만 기기 버퍼를 읽는다. 세션 종료 중과 스테레오 입력은 보내지 않는다.
    onBuffer(buffer) {
      const current = run.current;
      if (!current
        || current.mode !== "MIC"
        || current.stopping
        || !current.sockets.SELF
        || buffer.channels !== 1) return;
      // 하드웨어 sample rate가 달라도 서버에는 16kHz PCM 100ms 단위만 보낸다.
      for (const frame of current.encoder.push(new Float32Array(buffer.data), buffer.sampleRate)) current.sockets.SELF.sendAudio(frame);
    },
  });

  const finish = useCallback((current: Run) => {
    if (current.finish) return current.finish;

    current.stopping = true;
    current.abort.abort();
    if (alive.current) setPhase("finishing");
    current.finish = (async () => {
      const sockets = Object.values(current.sockets);
      try {
        // 입력을 먼저 끊은 뒤 이미 보낸 발화의 종료 응답을 채널별로 기다린다.
        if (current.mode === "MIC") {
          try { stream.stop(); } catch { /* 네이티브 객체가 먼저 해제돼도 서버 세션은 마무리한다. */ }
        } else {
          await devicePlayback?.stop(current.nativeId).catch(() => { });
        }
        await Promise.allSettled(sockets.map(socket => socket.closeGracefully()));
        if (current.id && isCurrentSession(sessionKey)) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 35_000);
          try {
            await api.request("/voice/sessions/" + current.id + "/complete", { method: "POST", signal: controller.signal });
            await client.invalidateQueries({ queryKey: ["services", sessionKey, "voice", "history"] });
          } finally {
            clearTimeout(timer);
          }
        }
      } catch {
        if (alive.current) setProblem(previous => previous || "세션 종료 결과를 확인하지 못했어요.");
      } finally {
        sockets.forEach(socket => socket.closeLocal());
        current.removeListeners.forEach(remove => remove());
        current.encoder.reset();
        if (current.mode === "MIC") await setAudioModeAsync({ allowsRecording: false }).catch(() => { });
        if (run.current === current) run.current = null;
        if (alive.current) {
          setPhase("idle");
          setSegments(previous => previous.filter(item => !item.pending));
          setState(initialState);
        }
      }
    })();
    return current.finish;
  }, [api, client, isCurrentSession, sessionKey, stream]);

  useEffect(() => {
    alive.current = true;
    // 마이크만 쓰는 모드는 앱이 보일 때만 켜 둔다. 미디어 모드는 시스템 알림에서 종료할 수 있다.
    const subscription = AppState.addEventListener("change", next => {
      const current = run.current;
      // Android 권한 활동으로 잠시 앱을 벗어나는 동안에는 마이크나 서버 세션을 시작하지 않는다.
      if (next === "background" && current?.mode === "MIC" && !current.waitingForMicForeground) {
        void finish(current);
      }
    });
    return () => {
      alive.current = false;
      subscription.remove();
      const current = run.current;
      if (current) {
        Object.values(current.sockets).forEach(socket => socket.closeLocal());
        void finish(current);
      }
    };
  }, [finish]);

  // 새 발화를 위에 넣고, 같은 발화의 중간 인식과 번역 결과는 그 자리에서 갱신한다.
  function handleEvent(channel: VoiceChannel, event: VoicePublicEvent) {
    const pending = event.type === "TRANSCRIPT_PARTIAL";
    if (
      !pending
      && event.type !== "NO_SPEECH"
      && event.type !== "TRANSCRIPT_FINAL"
      && event.type !== "VOICE_PIPELINE_COMPLETED"
      && event.type !== "VOICE_PIPELINE_FAILED"
    ) return;
    if (!event.utteranceKey) return;

    // 같은 발화 키라도 채널을 구분한다. 완료된 발화에는 늦게 도착한 중간 인식을 적용하지 않는다.
    const key = channel + ":" + event.utteranceKey;
    setSegments(previous => {
      const old = previous.find(item => item.key === key);
      if (event.type === "NO_SPEECH") {
        return old?.pending ? previous.filter(item => item.key !== key) : previous;
      }
      if (pending && (old?.pending === false || !event.sourceText)) return previous;

      const next = {
        key, channel, source: event.sourceText ?? old?.source ?? "",
        translation: pending ? "" : (event.translatedText ?? old?.translation ?? ""),
        pending, failed: event.type === "VOICE_PIPELINE_FAILED",
      };
      return old ? previous.map(item => item.key === key ? next : item) : [next, ...previous.slice(0, 99)];
    });
  }

  // 현재 입력 모드의 권한·소켓·오디오를 연결하고 준비가 끝나면 실시간 화면을 연다.
  // 사용자가 중단하거나 준비 중 실패하면 이 실행이 확보한 장치와 서버 세션을 정리한다.
  async function start() {
    if (run.current || !validSources || (mode !== "MIC" && !hasPlayback)) return;

    // 권한 창을 열기 전 실행을 등록해 중복 시작을 막고, 늦게 돌아온 동의가 현재 실행인지 확인한다.
    const current: Run = {
      mode, nativeId: randomUUID(), abort: new AbortController(), sockets: {}, removeListeners: [],
      id: null, stopping: false, waitingForMicForeground: mode === "MIC", finish: null,
      encoder: new VoicePcmFrameEncoder(),
    };
    run.current = current;
    const isCurrent = () => alive.current && run.current === current && !current.stopping && isCurrentSession(sessionKey);
    setProblem("");
    setSegments([]);
    setPhase("preparing");
    setState(initialState);
    let startFailure = "마이크 권한을 확인하지 못했어요.";

    try {
      // AudioRecord에는 미디어 캡처도 RECORD_AUDIO 권한이 필요하다. 서버 세션보다 먼저 확인한다.
      const permission = await requestRecordingPermissionsAsync();
      if (!isCurrent()) return;
      if (!permission.granted) {
        setProblem("마이크 권한을 허용하면 음성 번역을 시작할 수 있어요.");
        await finish(current);
        return;
      }
      if (mode === "MIC") {
        if (!await waitForMicForeground(current.abort.signal) || !isCurrent()) return;

        current.waitingForMicForeground = false;
      }
      // 기기 재생 입력은 종료와 프레임을 수신할 콜백을 먼저 연결한 뒤 권한을 요청한다.
      if (mode !== "MIC" && devicePlayback) {
        startFailure = "재생 소리 캡처를 시작하지 못했어요. 화면 공유 허용 여부를 확인해 주세요.";
        const audio = devicePlayback.addListener("audioFrame", event => {
          if (!isCurrent() || event.id !== current.nativeId) return;

          const frame = playbackFrame(event.base64);
          if (frame) current.sockets[event.channel]?.sendAudio(frame);
        });
        const ended = devicePlayback.addListener("captureEnded", event => {
          if (!isCurrent() || event.id !== current.nativeId) return;
          if (event.reason === "CAPTURE_INPUT_FAILED") setProblem("기기의 음원 캡처가 중단됐어요.");
          void finish(current);
        });
        current.removeListeners.push(() => audio.remove(), () => ended.remove());
        await devicePlayback.start(current.nativeId, mode === "MEETING");
        if (!isCurrent()) {
          await devicePlayback.stop(current.nativeId);
          return;
        }
      }

      // 참가 채널별로만 언어와 일회용 WebSocket ticket을 지정한다.
      startFailure = "음성 번역 세션을 만들지 못했어요. 연결 상태를 확인한 뒤 다시 시작해 주세요.";
      const manualSourceLanguages: Partial<Record<VoiceChannel, VoiceLanguage>> = {};
      if (manual) for (const channel of channels[mode]) {
        const value = source[channel];
        if (value) manualSourceLanguages[channel] = value;
      }
      const session = await api.request<VoiceSessionResponse>("/voice/sessions", {
        method: "POST", body: {
          mode, sourceLanguageMode: manual ? "MANUAL" : "AUTO",
          targetLanguage: target, saveTranscript, manualSourceLanguages
        },
        signal: current.abort.signal,
      });
      if (!/^[a-zA-Z0-9_-]{1,160}$/.test(session.id)) throw new Error("INVALID_VOICE_SESSION");


      // 취소와 경합해 세션이 생성되면 새 오디오를 시작하지 않고, 같은 계정의 세션만 종료한다.
      current.id = session.id;
      if (!isCurrent()) {
        if (isCurrentSession(sessionKey)) {
          await api.request("/voice/sessions/" + session.id + "/complete", { method: "POST" }).catch(() => { });
        }
        return;
      }

      for (const channel of channels[mode]) {
        current.sockets[channel] = new VoiceChannelSocket({
          sessionId: session.id, channel,
          ticketProvider: async () => {
            const response = await api.request<VoiceWebSocketTicketResponse>(
              "/voice/sessions/" + session.id + "/channels/" + channel + "/ticket", { method: "POST", signal: current.abort.signal });
            return response.ticket;
          },
          onEvent: event => { if (alive.current && run.current === current) handleEvent(channel, event); },
          onStateChange: next => {
            if (!isCurrent()) return;

            setState(previous => ({ ...previous, [channel]: next }));
            if (next === "ERROR") {
              setProblem("음성 번역 연결이 종료됐어요.");
              void finish(current);
            }
          },
        });
      }
      // 모든 참가 채널이 연결된 뒤 마이크를 켜서 소켓이 아직 없는 상태에서 오디오를 읽지 않는다.
      startFailure = "음성 번역 서버에 연결하지 못했어요. 연결 상태를 확인한 뒤 다시 시작해 주세요.";
      await Promise.all(Object.values(current.sockets).map(socket => socket.connect()));
      if (!isCurrent()) return;
      if (mode === "MIC") {
        startFailure = "마이크를 켜지 못했어요. 마이크를 사용하는 다른 앱을 닫은 뒤 다시 시작해 주세요.";
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        if (!isCurrent()) {
          await setAudioModeAsync({ allowsRecording: false });
          return;
        }

        await stream.start();
        if (!isCurrent()) {
          stream.stop();
          return;
        }
      }
      setPhase("live");
    } catch (error) {
      if (isCurrent()) setProblem(voiceStartProblem(error, startFailure));
      await finish(current);
    }
  }

  // 설정과 대화 화면을 오갈 때 스크롤만 초기화하고 오디오 세션과 설정은 유지한다.
  return (
    <Screen key={active ? "session" : "setup"} fixedHeader={active ? (
      <Button label={phase === "finishing" ? "번역 종료 중…" : "번역 종료"} disabled={phase === "finishing"}
        onPress={() => { if (run.current) void finish(run.current); }} />
    ) : undefined}>
      <View style={{ gap: 12 }}>
        {!active && (
          <>
            {setupHeader}
            <ServiceCard>
              <ServiceText heading>실시간 음성 번역</ServiceText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {(Object.keys(modes) as VoiceMode[]).map(value => <Button key={value} label={modes[value]} secondary={mode !== value}
                  disabled={value !== "MIC" && !hasPlayback} onPress={() => setMode(value)} />)}
              </View>
              {hasPlayback && mode !== "MIC" && <ServiceText>Android에서 캡처를 허용한 앱의 재생 소리를 번역해요. 회의 모드는 마이크도 함께 사용해요.</ServiceText>}
              {!hasPlayback && <ServiceText>미디어·회의 입력은 재생 소리 캡처가 지원되는 Android에서 사용할 수 있어요.</ServiceText>}
              <ServiceText>번역할 언어</ServiceText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {(Object.keys(labels) as VoiceLanguage[]).map(language => <Button key={language} label={labels[language]}
                  secondary={target !== language} onPress={() => setTarget(language)} />)}
              </View>
              <Button secondary label={manual ? "입력 언어 직접 선택" : "입력 언어 자동 감지"} onPress={() => setManual(!manual)} />
              {manual && channels[mode].map(channel => <View key={channel} style={{ gap: 6 }}>
                <ServiceText>{channelLabel[channel]}</ServiceText>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {(Object.keys(labels) as VoiceLanguage[]).map(language => <Button key={language} label={labels[language]}
                    secondary={source[channel] !== language} onPress={() => setSource({ ...source, [channel]: language })} />)}
                </View>
              </View>)}
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <ServiceText>대화 내용 저장</ServiceText>
                <Switch accessibilityLabel="대화 내용 저장" value={saveTranscript} onValueChange={setSaveTranscript} />
              </View>
              <Button label={modes[mode] + " 번역 시작"} disabled={!validSources} onPress={() => { void start(); }} />
            </ServiceCard>
          </>
        )}
        {problem ? <View accessibilityRole="alert"><ServiceText>{problem}</ServiceText></View> : null}
        {phase === "preparing" && <ServiceText>번역을 준비하고 있어요.</ServiceText>}
        {phase === "live" && channels[mode].map(channel => (
          <ServiceText key={channel}>{channelLabel[channel]} · {statusLabels[state[channel]]}</ServiceText>
        ))}
        {segments.map(item => (
          <ServiceCard key={item.key}>
            <ServiceText>{channelLabel[item.channel]} · {item.source}</ServiceText>
            {item.translation ? <ServiceText>{item.translation}</ServiceText> : null}
            {item.failed && <ServiceText>이 발화를 번역하지 못했어요.</ServiceText>}
          </ServiceCard>
        ))}
      </View>
    </Screen>
  );
}
