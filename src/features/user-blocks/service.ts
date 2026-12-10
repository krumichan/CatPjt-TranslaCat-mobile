import type { createApiClient } from "../../api/client.ts";
import { ChatContractError, record, safeId, text, wireId } from "../../domain/chat/contracts.ts";
import { createFriendService, type FriendPerson } from "../friends/service.ts";

export interface UserBlock { id: string; user: FriendPerson; createdAt: string }

/** 차단 행과 대상 계정의 식별자를 검사하고 공개 ID·닉네임·생성 시각만 화면 모델로 반환한다. */
export function parseUserBlock(value: unknown): UserBlock {
  const dto = record(value);
  const user = record(dto.blockedUser);
  return {
    id: safeId(dto.id), user: { userId: safeId(user.userId), publicId: text(user.publicId), nickname: text(user.nickname) },
    createdAt: text(dto.createdAt)
  };
}

/** 동일한 계정 API를 사용해 차단 대상 검색·목록과 차단·해제 요청을 제공한다. */
export function createUserBlockService(api: ReturnType<typeof createApiClient>) {
  return {
    search: createFriendService(api).search,
    /** 현재 차단 목록을 읽는다. 배열 형식 또는 차단 행·대상의 고유성이 맞지 않으면 오류로 처리한다. */
    async list(signal?: AbortSignal) {
      const value = await api.request("/blocks", { signal });
      if (!Array.isArray(value)) throw new ChatContractError();
      const blocks = value.map(parseUserBlock);
      // 파싱된 안전한 ID로 중복을 확인해야 여러 행이 하나의 대상으로 보이거나 차단 대상이 갈리는 것을 막는다.
      if (new Set(blocks.map(block => block.id)).size !== blocks.length
        || new Set(blocks.map(block => block.user.userId)).size !== blocks.length) throw new ChatContractError();
      return blocks;
    },
    /** 확인한 공개 ID를 차단하고 응답이 선택한 계정과 동일할 때만 차단 행을 반환한다. */
    async block(target: FriendPerson, signal?: AbortSignal) {
      // 확인한 공개 ID만 전송하고 응답의 계정 ID와 공개 ID가 같은 대상인지 대조한다.
      wireId(target.userId);
      if (!target.publicId.trim()) throw new ChatContractError();
      const block = parseUserBlock(await api.request("/blocks", {
        method: "POST", body: { blockedPublicId: target.publicId }, signal,
      }));

      // 서버 응답의 두 계정 식별자가 모두 일치해야 현재 화면의 해당 대상을 바꿀 수 있다.
      if (block.user.userId !== target.userId || block.user.publicId !== target.publicId) throw new ChatContractError();
      return block;
    },
    async unblock(userId: string, signal?: AbortSignal) {
      // DELETE 경로는 차단 행 ID가 아니라 대상 사용자 ID다.
      const result = await api.request(`/blocks/${wireId(userId)}`, { method: "DELETE", signal });
      if (result !== true) throw new ChatContractError();
    },
  };
}
export type UserBlockService = ReturnType<typeof createUserBlockService>;

