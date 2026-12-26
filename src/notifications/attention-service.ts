import { ApiError, type createApiClient } from "../api/client.ts";
import { ChatContractError, count, record } from "../domain/chat/contracts.ts";

export type NotificationAttention = {
  unreadChatMessageCount: number;
  unreadChatRoomCount: number;
  unreadActivityCount: number;
  totalAttentionCount: number;
};

export const attentionKey = (sessionKey: string | null) => ["notification-attention", sessionKey] as const;

/** 안읽음 집계를 검증한다. 방 수가 메시지 수를 넘거나 전체 수가 메시지와 활동의 합과 다르면 계약 오류를 던진다. */
export function parseNotificationAttention(value: unknown): NotificationAttention {
  const dto = record(value);
  const summary = {
    unreadChatMessageCount: count(dto.unreadChatMessageCount),
    unreadChatRoomCount: count(dto.unreadChatRoomCount),
    unreadActivityCount: count(dto.unreadActivityCount),
    totalAttentionCount: count(dto.totalAttentionCount),
  };

  // 필드별 숫자 검증을 먼저 끝낸 뒤 서로 함께 성립해야 할 합계와 방 수를 확인한다.
  if (summary.unreadChatRoomCount > summary.unreadChatMessageCount
    || summary.unreadChatMessageCount + summary.unreadActivityCount !== summary.totalAttentionCount) {
    throw new ChatContractError();
  }
  return summary;
}

/** 세션 API의 알림 요약 조회를 구성한다. 호출자가 지정한 제한 시간은 자격 복원과 네트워크 대기를 함께 포함한다. */
export function createAttentionService(api: ReturnType<typeof createApiClient>, timeoutMs = 15000) {
  return {
    /** 현재 집계를 검증해 반환한다. 채팅 경로가 없거나 게이트웨이가 응답할 수 없으면 null을 반환한다. */
    async summary(signal?: AbortSignal): Promise<NotificationAttention | null> {
      const cancellation = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abort = () => { };
      // 토큰 복원 대기도 제한하고, 늦게 끝난 이전 요청은 결과로 사용하지 않는다.
      const deadline = new Promise<never>((_, reject) => {
        abort = () => { cancellation.abort(); reject(new ApiError(0, "REQUEST_ABORTED")); };
        if (signal?.aborted) { abort(); return; }
        signal?.addEventListener("abort", abort, { once: true });
        timer = setTimeout(() => { cancellation.abort(); reject(new ApiError(0, "REQUEST_TIMEOUT")); }, timeoutMs);
      });
      try {
        const value = await Promise.race([deadline, Promise.resolve().then(() => {
          if (cancellation.signal.aborted) throw new ApiError(0, "REQUEST_ABORTED");
          return api.request("/chat/notifications/summary", { signal: cancellation.signal });
        })]);

        // 전송이 종료되기 직전에 취소됐을 수 있어 결과를 채택하기 전에 한 번 더 상태를 확인한다.
        if (cancellation.signal.aborted) throw new ApiError(0, "REQUEST_ABORTED");
        return parseNotificationAttention(value);
      } catch (error) {
        // 인증 거절과 요청 취소는 기존 경계의 오류로 남긴다.
        if (!cancellation.signal.aborted && error instanceof ApiError
          && [404, 410, 501, 502, 503, 504].includes(error.status)) return null;
        throw error;
      } finally {
        if (timer) clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      }
    },
  };
}
