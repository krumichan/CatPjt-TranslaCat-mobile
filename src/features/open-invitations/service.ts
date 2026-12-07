import type { createApiClient } from "../../api/client.ts";
import { ChatContractError, wireId } from "../../domain/chat/contracts.ts";
import { invitationInput, parseInvitationPage, parseInvitationSent, parseInvitationSummary, parseOpenInvitation } from "./contracts.ts";

/** 현재 계정의 공개 채팅 초대를 조회·읽음 처리·발송한다. 응답이 지정한 초대와 방에 해당하는지 먼저 검사한다. */
export function createOpenInvitationService(api: ReturnType<typeof createApiClient>) {
  const detail = async (id: string, signal?: AbortSignal) => {
    const invitation = parseOpenInvitation(await api.request(`/chat/open-invitations/${wireId(id)}`, { signal }));
    if (invitation.id !== id) throw new ChatContractError();
    return invitation;
  };
  return {
    detail,
    // 초대를 최대 20건 조회한다. 페이지 경계를 응답과 대조할 수 있도록 요청 커서도 파서에 전달한다.
    async list(cursor: string | null, signal?: AbortSignal) {
      const query = new URLSearchParams({ size: "20" });
      if (cursor) query.set("cursorId", String(wireId(cursor)));
      return parseInvitationPage(await api.request(`/chat/open-invitations?${query}`, { signal }), cursor);
    },
    async summary(signal?: AbortSignal) {
      return parseInvitationSummary(await api.request("/chat/open-invitations/summary", { signal }));
    },
    // 지정 초대가 읽음으로 바뀌었는지 확인한다. 응답의 초대나 방이 다르면 목록에 적용하지 않는다.
    async read(id: string, roomId: string, signal?: AbortSignal) {
      const result = parseOpenInvitation(await api.request(`/chat/open-invitations/${wireId(id)}/read`, { method: "PATCH", signal }));

      // 응답 전체를 먼저 해석하고 대상과 상태를 대조해 다른 초대를 읽음으로 오인하지 않는다.
      if (
        result.id !== id
        || result.roomId !== roomId
        || !result.isRead
      ) throw new ChatContractError();
      return result;
    },
    async send(roomId: string, targetPublicId: string, requestId: string, signal?: AbortSignal) {
      const body = invitationInput(targetPublicId, requestId);
      return parseInvitationSent(await api.request(`/chat/open-rooms/${wireId(roomId)}/invitations`, { method: "POST", body, signal }), roomId);
    },
  };
}
export type OpenInvitationService = ReturnType<typeof createOpenInvitationService>;
