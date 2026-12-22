import { runtime } from "@/config/runtime";
import type { VoiceChannel } from "./contracts";

/** 공개 API 주소와 발급받은 티켓으로 음성 채널의 WebSocket 접속 URL을 만든다. */
export function getVoiceWebSocketUrl(
  sessionId: string,
  channel: VoiceChannel,
  ticket: string
) {
  // 앱에 설정된 동일 공개 API에서 발급한 일회성 ticket만 WSS에 보낸다.
  if (!runtime.apiBaseUrl || !/^[a-zA-Z0-9_-]{1,160}$/.test(sessionId) || !ticket || ticket.length > 4096) {
    throw new Error("INVALID_VOICE_STREAM");
  }

  // 기본 주소에 자격 증명이나 쿼리가 있으면 티켓을 포함한 접속 주소를 만들지 않는다.
  const url = new URL(runtime.apiBaseUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) {
    throw new Error("VOICE_REQUIRES_HTTPS");
  }

  // 호출자가 준 티켓을 쿼리 값으로 인코딩하고 같은 호스트의 WSS 주소를 사용한다.
  const base = runtime.apiBaseUrl.replace(/^https:/, "wss:").replace(/\/$/, "");
  return base +
    "/voice/sessions/" + sessionId +
    "/channels/" + channel +
    "/stream?ticket=" + encodeURIComponent(ticket);
}
