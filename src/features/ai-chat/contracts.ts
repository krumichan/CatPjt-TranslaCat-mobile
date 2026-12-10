import { ChatContractError, count, flag, record, safeId, text } from "../../domain/chat/contracts.ts";

export interface AiProfileInput {
  nickname: string;
  bio: string | null;
  originalLanguageCode: string;
  personaPrompt: string;
}

export interface AiSafeProfile {
  aiMemberId: string;
  nickname: string;
  bio: string | null;
  originalLanguageCode: string;
  active: boolean;
  joinedAt: string;
}

export interface AiMember extends AiSafeProfile {
  aiAgentId: string;
  chatRoomId: string;
  personaPrompt: string;
}

export interface AiSettings {
  chatRoomId: string;
  aiEnabled: boolean;
  currentAiMemberCount: number;
  maxAiMembersPerRoom: number;
  disclosureType: "PUBLIC" | "PRIVATE";
  mentionPermission: "ALL_MEMBERS" | "OWNER_ADMIN_ONLY";
  conversationEnabled: boolean;
  revivalEnabled: boolean;
}

export type AiSettingsPatch = Partial<Pick<AiSettings,
  "disclosureType" | "mentionPermission" | "conversationEnabled" | "revivalEnabled">>;

export class AiInputError extends Error {
  constructor() { super("AI_INPUT_INVALID"); }
}

/** 사용자 입력을 서버에 보낼 프로필로 정규화한다. 필수 값이 비거나 길이 제한을 넘으면 AiInputError를 던진다. */
export function validateAiProfile(input: AiProfileInput): AiProfileInput {
  // HTTP DTO도 trim 이전 길이를 검사하므로 공백으로 제한을 우회하지 않는다.
  if (
    typeof input.nickname !== "string"
    || !input.nickname.trim()
    || input.nickname.length > 50
    || (input.bio !== null && (typeof input.bio !== "string" || input.bio.length > 200))
    || typeof input.originalLanguageCode !== "string"
    || !input.originalLanguageCode.trim()
    || input.originalLanguageCode.length > 10
    || typeof input.personaPrompt !== "string"
    || !input.personaPrompt.trim()
    || input.personaPrompt.length > 4000
  ) {
    throw new AiInputError();
  }

  // 원래 입력 길이를 확인한 뒤 전송 값을 정규화한다. 소개가 비면 null, 언어 코드는 소문자를 전달한다.
  return {
    nickname: input.nickname.trim(), bio: input.bio?.trim() || null,
    originalLanguageCode: input.originalLanguageCode.trim().toLowerCase(), personaPrompt: input.personaPrompt.trim(),
  };
}

export function parseAiSafeProfile(value: unknown): AiSafeProfile {
  const dto = record(value);
  // 안전 프로필에 추가 필드가 오더라도 persona/agent ID를 복사하지 않는다.
  return {
    aiMemberId: safeId(dto.aiMemberId), nickname: text(dto.nickname),
    bio: dto.bio == null ? null : text(dto.bio), originalLanguageCode: text(dto.originalLanguageCode),
    active: flag(dto.active), joinedAt: text(dto.joinedAt),
  };
}

/** 관리 응답의 AI 상세 모델을 해석한다. 응답 방이 요청한 roomId와 다르면 ChatContractError를 던진다. */
export function parseAiMember(value: unknown, roomId: string): AiMember {
  const dto = record(value);
  const member = {
    ...parseAiSafeProfile(dto), aiAgentId: safeId(dto.aiAgentId),
    chatRoomId: safeId(dto.chatRoomId), personaPrompt: text(dto.personaPrompt)
  };

  // 공용 프로필과 관리 전용 필드를 해석한 뒤 요청한 방에 해당하는 결과만 화면에 넘긴다.
  if (member.chatRoomId !== roomId) throw new ChatContractError();
  return member;
}

/** 요청한 방의 AI 설정으로 응답을 변환한다. 방이나 공개 방식·멘션 정책이 예상과 다르면 계약 오류다. */
export function parseAiSettings(value: unknown, roomId: string): AiSettings {
  const dto = record(value);
  if (
    safeId(dto.chatRoomId) !== roomId
    || !["PUBLIC", "PRIVATE"].includes(text(dto.disclosureType))
    || !["ALL_MEMBERS", "OWNER_ADMIN_ONLY"].includes(text(dto.mentionPermission))
  ) throw new ChatContractError();

  // 방과 정책 열거값을 먼저 검증한 뒤 서버가 공개하는 수치와 플래그를 각각 확인해 모델을 구성한다.
  return {
    chatRoomId: roomId, aiEnabled: flag(dto.aiEnabled), currentAiMemberCount: count(dto.currentAiMemberCount),
    maxAiMembersPerRoom: count(dto.maxAiMembersPerRoom), disclosureType: dto.disclosureType as AiSettings["disclosureType"],
    mentionPermission: dto.mentionPermission as AiSettings["mentionPermission"],
    conversationEnabled: flag(dto.conversationEnabled), revivalEnabled: flag(dto.revivalEnabled),
  };
}

/** 편집 가능한 AI 설정만 포함하는 비어 있지 않은 변경을 반환한다. 알 수 없는 속성이나 값은 AiInputError다. */
export function validateAiSettings(patch: AiSettingsPatch): AiSettingsPatch {
  const keys = Object.keys(patch);
  if (
    keys.length === 0
    || keys.some(key =>
      !["disclosureType", "mentionPermission", "conversationEnabled", "revivalEnabled"].includes(key))
    || (patch.disclosureType !== undefined && !["PUBLIC", "PRIVATE"].includes(patch.disclosureType))
    || (patch.mentionPermission !== undefined && !["ALL_MEMBERS", "OWNER_ADMIN_ONLY"].includes(patch.mentionPermission))
    || (patch.conversationEnabled !== undefined && typeof patch.conversationEnabled !== "boolean")
    || (patch.revivalEnabled !== undefined && typeof patch.revivalEnabled !== "boolean")
  ) throw new AiInputError();

  // 유효한 값과 명시적인 false를 유지하되 호출자 객체와 공유하지 않는 사본을 전송한다.
  return { ...patch };
}
