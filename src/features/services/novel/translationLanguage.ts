import type { NovelTargetLanguage } from "./contracts.ts";

export interface NovelTranslationValue {
  ko: string | null;
  translatedText?: string | null;
  targetLanguage?: NovelTargetLanguage;
}

/** 요청 언어에 맞는 번역을 반환한다. 다른 언어의 응답이거나 표시할 번역이 없으면 null을 반환한다. */
export function novelTranslation(value: NovelTranslationValue, target: NovelTargetLanguage = "ko") {
  // 언어가 없는 구 응답은 한국어에서만 허용한다. 영어 화면에 ko 필드를 재사용하지 않는다.
  if (
    (target === "en" && value.targetLanguage !== "en")
    || (value.targetLanguage && value.targetLanguage !== target)
  ) return null;

  // 응답 언어를 확인한 뒤 새 필드를 우선한다. 호환용 ko 필드는 한국어를 요청한 경우에만 읽는다.
  const translated = value.translatedText ?? (target === "ko" ? value.ko : null);
  return translated?.trim() ? translated : null;
}
