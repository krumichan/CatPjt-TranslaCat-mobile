import { useCallback, useRef, useState } from "react";
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder,
} from "expo-audio";
import { File } from "expo-file-system";
import { useFocusEffect } from "expo-router";
import { AppState, Platform } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/ui/components";
import { ServiceText } from "./ServicePage";
import { playServiceAudio } from "./serviceAudio";

/**
 * 지정한 서비스 음원의 재생 버튼과 선택적인 재생 횟수를 표시한다.
 * 횟수는 실제 재생 시작 이벤트에서 증가하고, 화면을 떠나면 진행 중 요청을 취소한다.
 */
export function AudioClip({ path, label, limit }: { path: string; label: string; limit?: number | null }) {
  const { api } = useAuth();
  const pending = useRef<AbortController | null>(null);
  const [playing, setPlaying] = useState(false);
  const [count, setCount] = useState(0);
  const [error, setError] = useState(false);
  useFocusEffect(useCallback(() => () => {
    pending.current?.abort();
    pending.current = null;
    setPlaying(false);
  }, []));

  // 진행 중인 재생이나 횟수 한도에 걸리면 아무 요청도 보내지 않는다.
  async function play() {
    if (pending.current || (limit != null && count >= limit)) return;

    const controller = new AbortController();
    pending.current = controller;
    setPlaying(true);
    setError(false);
    // 다운로드와 재생에 같은 제한 시간을 적용하고 성공 여부와 무관하게 타이머를 해제한다.
    const timeout = setTimeout(() => controller.abort(), 45_000);
    try {
      const clip = await api.requestAudio(path, controller.signal);
      await playServiceAudio(clip, controller.signal, 1, () => setCount(current => current + 1));
    } catch {
      if (pending.current === controller) setError(true);
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        setPlaying(false);
      }
    }
  }

  return (
    <>
      {playing ? <Button secondary label="재생 중지" onPress={() => {
        pending.current?.abort();
        pending.current = null;
        setPlaying(false);
      }} /> : <Button secondary label={label} disabled={limit != null && count >= limit} onPress={() => { void play(); }} />}
      {limit != null && <ServiceText>재생 {count}/{limit}회</ServiceText>}
      {error && <ServiceText>음원을 재생하지 못했어요.</ServiceText>}
    </>
  );
}

export type VoiceRecording = { uri: string; durationMs: number };

// 웹 객체 URL을 해제하거나 단말 파일을 삭제한다. 전달된 리소스가 없으면 종료한다.
function discard(uri: string | null | undefined) {
  if (!uri) return;
  if (Platform.OS === "web") {
    if (uri.startsWith("blob:")) URL.revokeObjectURL(uri);
  } else {
    const file = new File(uri);
    if (file.exists) file.delete();
  }
}

/**
 * 형식과 크기를 확인한 녹음 파일을 audio 필드에 추가한다.
 * 유효하지 않은 웹 URI, 지원하지 않는 형식 또는 크기 한도 초과가 발견되면 예외를 던진다.
 */
export async function appendRecording(form: FormData, recording: VoiceRecording) {
  const maxBytes = 12 * 1024 * 1024;
  // 웹에서는 blob의 MIME 타입을 확인하고 단말에서는 존재하는 M4A 파일의 URI를 보낸다.
  if (Platform.OS === "web") {
    if (!recording.uri.startsWith("blob:")) throw new Error("INVALID_RECORDING_URI");

    const clip = await (await fetch(recording.uri)).blob();
    if (!clip.size || clip.size > maxBytes || !/^audio\/(webm|ogg|mp4)(?:;|$)/.test(clip.type)) {
      throw new Error("INVALID_RECORDING_SIZE_OR_FORMAT");
    }

    form.append("audio", clip, "answer." + (/ogg/.test(clip.type) ? "ogg" : /mp4/.test(clip.type) ? "m4a" : "webm"));
  } else {
    const file = new File(recording.uri);
    if (!file.exists || !file.size || file.size > maxBytes || !recording.uri.toLowerCase().endsWith(".m4a")) {
      throw new Error("INVALID_RECORDING_SIZE_OR_FORMAT");
    }

    form.append("audio", { uri: recording.uri, type: "audio/mp4", name: "answer.m4a" } as unknown as Blob);
  }
}

/**
 * 녹음 권한과 화면 수명을 관리하고 준비된 녹음 또는 해제 상태를 onChange로 전달한다.
 * 재녹음, 화면 이탈, 백그라운드 전환 시 기존 녹음 리소스를 정리한다.
 */
export function VoiceAnswer({ onChange, disabled, maxSeconds = 60 }: {
  onChange: (recording: VoiceRecording | null) => void; disabled: boolean; maxSeconds?: number;
}) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const owner = useRef<symbol | null>(null);
  const clip = useRef<VoiceRecording | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const begun = useRef<number | null>(null);
  const callback = useRef(onChange);
  const [phase, setPhase] = useState<"idle" | "opening" | "recording" | "stopping" | "ready">("idle");
  const [error, setError] = useState("");
  useFocusEffect(useCallback(() => {
    callback.current = onChange;
  }, [onChange]));

  // 현재 녹음 소유권을 먼저 해제해 아직 끝나지 않은 권한 요청이나 종료 작업이 녹음을 게시하지 않게 한다.
  const abandon = useCallback(async () => {
    owner.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    try {
      if (begun.current !== null) {
        begun.current = null;
        await recorder.stop().catch(() => { });
        discard(recorder.uri);
      }
      // 보유한 녹음을 폐기한 다음 상위 화면에서도 전송할 첨부가 없도록 알린다.
      discard(clip.current?.uri);
      clip.current = null;
      callback.current(null);
    } finally {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => { });
    }
  }, [recorder]);

  useFocusEffect(useCallback(() => {
    const subscription = AppState.addEventListener("change", next => {
      if (next === "background" && owner.current) {
        void abandon().finally(() => setPhase("idle"));
      }
    });
    return () => {
      subscription.remove();
      void abandon().catch(() => { });
    };
  }, [abandon]));

  // 지정한 녹음이 여전히 진행 중이면 종료하고, 현재 요청이 보유한 녹음만 결과로 전달한다.
  async function stop(token: symbol) {
    if (owner.current !== token || begun.current === null) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // 비동기 종료 전에 녹음 시간이 확정돼야 두 번째 종료 요청이 같은 녹음을 다시 멈추지 않는다.
    const durationMs = Math.max(1, Math.min(Date.now() - begun.current, maxSeconds * 1000));
    begun.current = null;
    setPhase("stopping");
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (owner.current !== token) {
        discard(uri);
        return;
      }
      if (!uri) throw new Error("MISSING_RECORDING");

      // 종료 후에도 같은 요청이 파일을 보유한 경우에만 제출할 녹음으로 확정한다.
      const recording = { uri, durationMs };
      clip.current = recording;
      onChange(recording);
      setPhase("ready");
    } catch {
      if (owner.current === token) {
        setPhase("idle");
        setError("녹음을 저장하지 못했어요.");
      }
    } finally {
      if (owner.current === token) owner.current = null;
      await setAudioModeAsync({ allowsRecording: false }).catch(() => { });
    }
  }

  // 사용자 요청으로 녹음을 준비한다. 준비 중 화면의 녹음 소유권이 바뀌면 시작하지 않는다.
  async function start() {
    if (owner.current || disabled) return;

    const token = Symbol();
    owner.current = token;
    setPhase("opening");
    setError("");
    discard(clip.current?.uri);
    clip.current = null;
    onChange(null);
    try {
      // 사용자 동작에서 권한을 요청하고 화면이 닫혔으면 늦은 응답으로 녹음을 시작하지 않는다.
      if (!(await requestRecordingPermissionsAsync()).granted) throw new Error("MIC_DENIED");
      if (owner.current !== token) return;

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      if (owner.current !== token) return;

      await recorder.prepareToRecordAsync();
      if (owner.current !== token) {
        await recorder.stop().catch(() => { });
        discard(recorder.uri);
        return;
      }

      // 권한과 녹음 장치 준비가 끝난 뒤 실제 시작 시각을 기록하고 상한 타이머를 등록한다.
      recorder.record();
      begun.current = Date.now();
      setPhase("recording");
      timer.current = setTimeout(() => { void stop(token); }, maxSeconds * 1000);
    } catch {
      if (owner.current === token) {
        owner.current = null;
        setPhase("idle");
        setError("마이크 권한과 연결 상태를 확인해 주세요.");
      }
      await setAudioModeAsync({ allowsRecording: false }).catch(() => { });
    }
  }

  return (
    <>
      {phase === "recording" ? <Button label="녹음 종료" onPress={() => { if (owner.current) void stop(owner.current); }} />
        : <Button secondary label={phase === "ready" ? "다시 녹음" : "녹음 시작"}
          disabled={disabled || phase === "opening" || phase === "stopping"} onPress={() => { void start(); }} />}
      {phase === "ready" && <ServiceText>녹음 준비 완료</ServiceText>}
      {error ? <ServiceText>{error}</ServiceText> : null}
    </>
  );
}
