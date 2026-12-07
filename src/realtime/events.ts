import { optionalId, parseMessage, parseTranslation, record, safeId, text } from "../domain/chat/contracts.ts";
import type { ChatMessage, ChatTranslation } from "../domain/chat/types.ts";

export type RoomEvent =
  | { kind: "message"; roomId: string; message: ChatMessage }
  | { kind: "translation"; roomId: string; messageId: string; translation: ChatTranslation }
  | { kind: "read"; roomId: string; last: string | null }
  | { kind: "memberRead"; roomId: string; readerUserId: string | null; readerOpenChatMemberId: string | null; previous: string | null; last: string }
  | { kind: "refresh"; roomId: string };

/** STOMP 프레임의 기존·현재 JSON 봉투를 해석해 검증한 방 이벤트를 반환한다. 알 수 없는 타입은 null이며 손상된 데이터는 검증 오류가 발생한다. */
export function parseRoomEvent(raw: string): RoomEvent | null {
  const envelope = record(JSON.parse(raw));
  const type = envelope.eventType ?? envelope.type;
  const dto = record(envelope.payload ?? envelope.data ?? envelope);
  if (type === "chat.message.created") {
    const message = parseMessage(envelope.message ?? dto.message ?? dto);
    return { kind: "message", roomId: message.chatRoomId, message };
  }

  // 번역 결과는 신구 필드 이름을 같은 모델로 통합한다. 이 결과가 가리키는 방·메시지 ID는 별도로 검증한다.
  if (type === "chat.translation.completed" || type === "chat.translation.failed") {
    const translation = parseTranslation(dto.translation ?? {
      id: dto.translationId, languageCode: dto.languageCode, status: dto.status,
      translatedContent: dto.translatedContent ?? dto.translatedText ?? null,
      completedAt: dto.completedAt ?? dto.occurredAt ?? null,
    });
    return { kind: "translation", roomId: safeId(dto.chatRoomId ?? dto.roomId), messageId: safeId(dto.messageId), translation };
  }

  // 읽음 커서는 작성 메시지와 다른 종류로 유지한다. 상대 멤버의 진행 이벤트는 마지막 읽음 ID가 있을 때만 만든다.
  if (type === "chat.read.updated") {
    return { kind: "read", roomId: safeId(dto.chatRoomId), last: optionalId(dto.lastReadMessageId) };
  }
  if (type === "chat.member.read.updated" && dto.lastReadMessageId != null) {
    return {
      kind: "memberRead", roomId: safeId(dto.chatRoomId), last: safeId(dto.lastReadMessageId),
      previous: optionalId(dto.previousLastReadMessageId), readerUserId: optionalId(dto.readerUserId),
      readerOpenChatMemberId: optionalId(dto.readerOpenChatMemberId),
    };
  }

  // 멤버·권한·방 종료는 페이로드를 상태에 직접 적용하지 않고 현재 자격으로 다시 읽게 하는 이벤트만 전달한다.
  if ([
    "chat.members.changed",
    "chat.open-profile.updated",
    "chat.member.role.updated",
    "chat.member.banned",
    "chat.room.closed"
  ].includes(String(type))) {
    return { kind: "refresh", roomId: safeId(dto.roomId ?? dto.chatRoomId) };
  }
  if (typeof type === "string") text(type);
  return null;
}
