import { parseNotification } from "./intent.ts";

export function isFreshNotificationPreference(confirmedAt: number, now = Date.now()) {
  // 발송 직전 서버 정책이 기준이다. 로컬 설정 변경과 이미 전송 중인 알림의 짧은 경쟁만 막는다.
  return Number.isFinite(confirmedAt) && now >= confirmedAt && now - confirmedAt < 5000;
}

/** 현재 설치·세션으로 온 알림을 설정에 맞게 표시한다. 개발 빌드의 지정된 로컬 진단 알림도 허용한다. */
export function shouldPresentNotification(input: {
  data: unknown; title: unknown; trigger: unknown; development: boolean;
  signedIn: boolean; sessionKey: string | null; registeredSessionKey: string | null; accountBindingId: string | null;
  pushEnabled?: boolean; muted?: boolean;
}): boolean {
  const intent = parseNotification(input.data);

  // 서버 바인딩이 현재 계정에 속할 때만 해당 계정의 설정과 채팅방 음소거를 적용한다.
  if (
    input.signedIn
    && input.sessionKey !== null
    && input.sessionKey === input.registeredSessionKey
    && intent !== null
    && intent.accountBindingId === input.accountBindingId
  ) {
    return input.pushEnabled !== false && (intent.schemaVersion !== 1 || input.muted !== true);
  }
  // scheduleNotificationAsync({ trigger: null })만 진단 예외다. 원격 push trigger는 제목을 같게 해도 예외가 아니다.
  return input.development && input.trigger === null && input.title === "TranslaCat 알림 표시 테스트";
}
