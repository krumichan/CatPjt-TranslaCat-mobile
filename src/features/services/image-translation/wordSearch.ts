import type { WordDraft } from "./contracts";

// 원본과 의미를 변경하지 않고 일본어 전각 문자와 결합 문자의 검색 차이를 줄인다.
function normalized(value: string) {
  return value.normalize("NFKC").toLowerCase();
}

/** 이미 받은 목록에서만 검색한다. 페이지 순서·커서·복습 위치와 원본 객체를 보존한다. */
export function matchingWords<T extends Pick<WordDraft, "sourceText" | "targetText" | "context">>(items: T[], keyword: string) {
  const term = normalized(keyword.trim());
  if (!term) return items;

  return items.filter(item => [item.sourceText, item.targetText, item.context].some(text => text && normalized(text).includes(term)));
}
