import { createAudioPlayer } from "expo-audio";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

export type ServiceAudio = { data: ArrayBuffer; extension: string; contentType: string };

/**
 * 이미 받은 음원 바이트를 로컬에서 재생한다. 첫 재생 이벤트에 onStarted를 한 번 호출한다.
 * 정상 재생이 끝나면 완료하고, 취소·시간 초과·재생 실패는 오류로 전달한다. 재생 후 임시 리소스를 정리한다.
 */
export async function playServiceAudio(audio: ServiceAudio, signal: AbortSignal, rate = 1, onStarted?: () => void) {
  if (signal.aborted) throw new Error("AUDIO_CANCELLED");

  let file: File | undefined;
  let uri: string | undefined;
  let player: ReturnType<typeof createAudioPlayer> | undefined;
  try {
    // 오디오는 이번 재생에만 사용할 로컬 리소스로 만들고 인증 URL을 플레이어에 넘기지 않는다.
    if (Platform.OS === "web") {
      uri = URL.createObjectURL(new Blob([audio.data], { type: audio.contentType }));
    } else {
      file = new File(Paths.cache, "service-audio-" + randomUUID() + "." + audio.extension);
      file.create();
      file.write(new Uint8Array(audio.data));
      uri = file.uri;
    }

    // 플랫폼별 음원을 준비한 다음 재생 상태를 구독한다.
    player = createAudioPlayer(uri);
    const current = player;
    await new Promise<void>((resolve, reject) => {
      let started = false;
      const timer = setTimeout(() => finish(new Error("AUDIO_PLAYBACK_TIMEOUT")), 120_000);
      const subscription = current.addListener("playbackStatusUpdate", status => {
        if (status.error) {
          finish(new Error("AUDIO_PLAYBACK_FAILED"));
        } else if (status.didJustFinish) {
          finish();
        } else if (status.playing && !started) {
          started = true;
          onStarted?.();
        }
      });
      const abort = () => finish(new Error("AUDIO_CANCELLED"));

      // 종료 경로를 한곳에 모아 다음 재생까지 구독이나 취소 처리기가 남지 않게 한다.
      function finish(error?: Error) {
        // 재생 구독과 타임아웃을 해제한 뒤 호출자에게 성공 또는 오류를 반환한다.
        clearTimeout(timer);
        subscription.remove();
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve();
      }

      // 리스너를 설치한 직후 다시 취소를 확인해 설치 전에 들어온 취소를 놓치지 않는다.
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) {
        abort();
        return;
      }

      try {
        if (rate !== 1) current.setPlaybackRate(rate);
        current.play();
      } catch {
        finish(new Error("AUDIO_PLAYBACK_FAILED"));
      }
    });
  } finally {
    // 재생 완료·취소·실패에서 동일하게 플레이어와 앱 전용 임시 파일을 반납한다.
    try {
      player?.remove();
    } finally {
      if (file?.exists) file.delete();
      else if (uri && Platform.OS === "web") URL.revokeObjectURL(uri);
    }
  }
}
