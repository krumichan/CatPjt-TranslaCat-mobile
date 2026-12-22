import type { ChatLanguageSettings, ChatMessage } from "../../domain/chat/types.ts";
import type { RubyRun } from "../../ui/RubyText.tsx";

const maxTexts = 12;
const maxTextLength = 3000;
const maxTotalLength = 8000;

export function preferredChatTranslation(message: ChatMessage, language: ChatLanguageSettings | null) {
  if (message.contentVisibility !== undefined && message.contentVisibility !== "VISIBLE") return undefined;
  return message.translations.find(item => item.languageCode === language?.translationLanguageCode) ?? message.translations[0];
}

/** 읽기 표시를 만들 수 있는 공개된 일본어 번역을 반환한다. 삭제·시스템 메시지, 미완료 및 길이 초과는 제외한다. */
export function japaneseTranslationText(message: ChatMessage, language: ChatLanguageSettings | null) {
  if (
    language?.showTranslation === false
    || message.status === "DELETED"
    || message.messageType === "SYSTEM"
    || message.senderType === "SYSTEM"
  ) return null;

  // 콘텐츠 공개와 선택 언어를 확인한 다음, 완료된 번역 본문만 서버 요청의 후보로 삼는다.
  const translation = preferredChatTranslation(message, language);
  const text = translation?.translatedContent;
  return translation?.status === "COMPLETED" && /^ja(?:-[a-z0-9]+)*$/.test(translation.languageCode)
    && text && text.length <= maxTextLength && text.trim() ? text : null;
}

/** 검증된 번역을 처음 본 순서로 중복 제거하고 서버당 건수·문자 수 예산에 맞춰 나눈다. */
export function batchReadingTexts(texts: string[]): string[][] {
  // 뷰포트 안에서 같은 번역은 한 번만 보내고 서버의 건수·UTF-16 예산을 지킨다.
  const batches: string[][] = [];
  let batch: string[] = [];
  let total = 0;
  for (const text of new Set(texts)) {
    // 새 본문을 넣기 전에 남은 예산을 확인해 전체 요청이 제한을 넘지 않게 한다.
    if (batch.length === maxTexts || total + text.length > maxTotalLength) {
      batches.push(batch);
      batch = [];
      total = 0;
    }
    batch.push(text);
    total += text.length;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

/** 서버의 읽기 위치를 원래 번역과 대조해 표시 구간을 반환한다. 겹치거나 본문과 다른 위치는 응답 전체를 거절한다. */
export function translationRubyRuns(text: string, spans: unknown): RubyRun[] | undefined {
  if (!Array.isArray(spans) || !spans.length || spans.length > text.length) return undefined;

  // 서버가 돌려준 위치와 표면형을 원래 번역과 대조하고 태그 해석 없이 렌더링한다.
  const runs: RubyRun[] = [];
  let offset = 0;
  for (const span of spans) {
    const { startOffset, surface, reading } = span ?? {};
    if (
      !Number.isSafeInteger(startOffset)
      || startOffset < offset
      || typeof surface !== "string"
      || !surface.length
      || typeof reading !== "string"
      || !reading.trim()
      || !text.startsWith(surface, startOffset)
    ) return undefined;

    // 주석이 없는 원문의 앞부분도 남겨 읽기 표시가 원래 번역의 문자와 순서를 바꾸지 않게 한다.
    if (startOffset > offset) runs.push({ text: text.slice(offset, startOffset) });
    runs.push({ text: surface, reading });
    offset = startOffset + surface.length;
  }
  if (offset < text.length) runs.push({ text: text.slice(offset) });
  return runs;
}
