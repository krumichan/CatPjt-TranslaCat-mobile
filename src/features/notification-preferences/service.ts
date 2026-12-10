import type { createApiClient } from "../../api/client.ts";
import { ChatContractError, flag, record, safeId, wireId } from "../../domain/chat/contracts.ts";

export interface GlobalNotificationPreference { pushEnabled: boolean }
export interface RoomNotificationPreference { roomId: string; muted: boolean }

/** 계정 전체와 개별 방의 푸시 설정을 조회·변경한다. 응답 값과 대상 방을 확인한 설정만 돌려준다. */
export function createNotificationPreferenceService(api: ReturnType<typeof createApiClient>) {
  const globalPath = "/chat/notifications/preferences";
  const roomPath = (roomId: string) => `/chat/rooms/${wireId(roomId)}/notification-preferences`;
  const parseGlobal = (value: unknown): GlobalNotificationPreference => ({ pushEnabled: flag(record(value).pushEnabled) });
  const parseRoom = (value: unknown, roomId: string): RoomNotificationPreference => {
    const dto = record(value);
    if (safeId(dto.roomId) !== roomId) throw new ChatContractError();
    return { roomId, muted: flag(dto.muted) };
  };
  return {
    async global(signal?: AbortSignal) {
      return parseGlobal(await api.request(globalPath, { signal }));
    },
    // 계정 전체 수신 여부를 저장하고, 서버가 요청한 불리언을 반환했을 때만 성공으로 처리한다.
    async setGlobal(pushEnabled: boolean, signal?: AbortSignal) {
      const expected = flag(pushEnabled);
      const result = parseGlobal(await api.request(globalPath, { method: "PUT", body: { pushEnabled: expected }, signal }));
      if (result.pushEnabled !== expected) throw new ChatContractError();
      return result;
    },
    async room(roomId: string, signal?: AbortSignal) {
      return parseRoom(await api.request(roomPath(roomId), { signal }), roomId);
    },
    // 요청한 방의 음소거를 저장한다. 응답의 방 ID나 적용된 값이 다르면 계약 오류다.
    async setRoom(roomId: string, muted: boolean, signal?: AbortSignal) {
      const expected = flag(muted);
      const result = parseRoom(await api.request(roomPath(roomId), { method: "PUT", body: { muted: expected }, signal }), roomId);
      if (result.muted !== expected) throw new ChatContractError();
      return result;
    },
  };
}
