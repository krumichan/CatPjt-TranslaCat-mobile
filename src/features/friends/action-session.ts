import { ApiError } from "../../api/client.ts";
import { ChatContractError } from "../../domain/chat/contracts.ts";

/** 같은 대상·그룹의 생성 응답을 잃으면 목록 확인 전까지 해당 작업만 차단한다. */
export function groupKey(name: string, ids: string[]) {
  return JSON.stringify(["group", name.trim(), [...new Set(ids)].sort()]);
}

/** 한 계정에서만 요청을 직렬화한다. 방별 미확인 결과는 친구 요청·수락·거절과 분리한다. */
export function createFriendActionSession(isCurrent: () => boolean) {
  let disposed = false;
  let busy = false;
  const pending = new Set<string>();
  const cancellation = new AbortController();
  return {
    get busy() { return busy; },
    get uncertainRoom() { return pending.size > 0; },
    get pendingRooms() { return Array.from(pending); },
    // 현재 세션에서 사용자가 검토한 항목만 해제한다. 검토 중 새로 추가된 요청에는 영향을 주지 않는다.
    reviewed(keys: string[]) {
      if (disposed || !isCurrent() || busy) return;
      keys.forEach(key => pending.delete(key));
    },
    // 제공한 요청을 추적해 성공·실패·무시를 반환한다. 화면을 떠나면 늦은 응답을 무시한다.
    async run<T>(action: (signal: AbortSignal) => Promise<T>, createsRoom: boolean | string) {
      // 같은 화면에서 빠른 두 번 탭과 계정 전환 뒤 늦은 결과를 동기적으로 차단한다.
      const key = typeof createsRoom === "string" ? createsRoom : createsRoom ? "room" : null;
      if (disposed || !isCurrent() || busy || (key && pending.has(key))) return { kind: "ignored" as const };

      busy = true;
      try {
        const value = await action(cancellation.signal);
        if (disposed || !isCurrent()) return { kind: "ignored" as const };
        return { kind: "success" as const, value };
      } catch (error) {
        if (disposed || !isCurrent()) return { kind: "ignored" as const };
        // 비멱등 방 생성의 응답을 잃으면 자동 재전송하지 않고 기존 채팅 목록에서 확인하게 한다.
        const unknown = !!key && (
          error instanceof ChatContractError
          || !(error instanceof ApiError)
          || error.status === 0
          || error.status >= 500
          || error.status === 408
          || error.code === "INVALID_API_RESPONSE"
          || (error.status >= 200 && error.status < 300)
        );
        if (unknown && key) pending.add(key);
        return { kind: "failure" as const, error, uncertainRoom: unknown };
      } finally { busy = false; }
    },
    dispose() { disposed = true; cancellation.abort(); },
  };
}
