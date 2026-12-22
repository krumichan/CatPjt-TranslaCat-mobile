import type { WordDraft } from "./contracts.ts";

/** NFC와 양끝 공백 처리를 적용한 뒤 API가 비교하는 유니코드 코드 포인트 수를 반환한다. */
export function textLength(value: string) {
  return Array.from(value.normalize("NFC").trim()).length;
}

/** 편집 필드의 공백은 API에서 이해하는 빈 선택 값으로 보낸다. */
export function normalizeWord(draft: WordDraft): WordDraft {
  return {
    ...draft,
    sourceText: draft.sourceText.normalize("NFC").trim(),
    targetText: draft.targetText.normalize("NFC").trim(),
    context: draft.context?.normalize("NFC").trim() || null,
    sourceLabel: draft.sourceLabel?.normalize("NFC").trim() || null,
  };
}

/** BE의 저장 한도에 맞는 확인 문구와 선택 필드인지 판정한다. */
export function validWord(draft: WordDraft) {
  const original = textLength(draft.sourceText);
  const translation = textLength(draft.targetText);

  // 필수 입력의 길이를 먼저 확인한다. 설명과 출처는 생략할 수 있으므로 각 최대 길이만 적용한다.
  return original >= 1 && original <= 200
    && translation >= 1 && translation <= 500
    && textLength(draft.context ?? "") <= 500
    && textLength(draft.sourceLabel ?? "") <= 80;
}
