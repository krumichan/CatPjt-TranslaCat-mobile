import { requireOptionalNativeModule, type EventSubscription } from "expo";
import { Platform } from "react-native";

import type { VoiceChannel } from "./contracts";

type PlaybackEvents = {
  audioFrame: (event: { id: string; channel: VoiceChannel; base64: string }) => void;
  captureEnded: (event: { id: string; reason: string }) => void;
};
type VoicePlayback = {
  addListener<K extends keyof PlaybackEvents>(event: K, listener: PlaybackEvents[K]): EventSubscription;
  isSupported(): boolean;
  start(id: string, microphone: boolean): Promise<void>;
  stop(id: string): Promise<void>;
};

export const devicePlayback = Platform.OS === "android" ? requireOptionalNativeModule<VoicePlayback>("VoicePlayback") : null;

/** 네이티브가 보낸 Base64에서 PCM 프레임 하나를 만든다. 인코딩이나 바이트 수가 잘못되면 null이다. */
export function playbackFrame(value: string): ArrayBuffer | null {
  // Android 모듈은 3,200바이트의 16kHz PCM 한 프레임만 보낸다.
  if (typeof value !== "string" || value.length !== 4268) return null;

  try {
    // 예상 인코딩 길이를 먼저 제한하고 실제 바이트 수를 확인한 뒤에만 전송용 버퍼를 만든다.
    const binary = atob(value);
    if (binary.length !== 3200) return null;
    return Uint8Array.from(binary, character => character.charCodeAt(0)).buffer;
  } catch {
    return null;
  }
}
