import type { ReceiptCategorySource, ReceiptCategoryOption } from "../types.ts";
import type { ReceiptReviewItem } from "./types.ts";

export const RECEIPT_DIRECT_CATEGORY = "__DIRECT_INPUT__";

export const CATEGORY_SOURCE_PRIORITY: Record<ReceiptCategorySource, number> = {
  EXISTING: 0,
  DEFAULT: 1,
  NEW: 2,
  FALLBACK: 3,
  USER: 4,
};

/** 기존 카테고리·추천·검토 항목에서 이름 목록을 만든다. 유효한 이름만 남기고 중복은 출처 우선순위로 결정한다. */
export function buildReceiptCategoryOptions(
  existingNames: string[],
  suggested: ReceiptCategoryOption[] = [],
  items: ReceiptReviewItem[] = []
): ReceiptCategoryOption[] {
  const options = new Map<string, ReceiptCategoryOption>();

  const add = (name: string, source: ReceiptCategorySource) => {
    const clean = name.trim();
    if (
      !clean
      || clean.length > 50
      || /[\u0000-\u001f\u007f]/.test(clean)
    ) return;


    // 정리한 이름의 대소문자를 무시해 묶는다. 기존 이름과 충돌하면 추천 값으로 덮지 않는다.
    const key = clean.toLocaleLowerCase();
    const previous = options.get(key);
    if (!previous || CATEGORY_SOURCE_PRIORITY[source] < CATEGORY_SOURCE_PRIORITY[previous.source])
      options.set(key, { name: clean, source });
  };

  existingNames.forEach((name) => add(name, "EXISTING"));
  suggested.forEach((option) => add(option.name, option.source));
  items.forEach((item) => add(item.categoryName, item.categorySource));
  return [...options.values()];
}

/** 직접 입력 모드 또는 선택한 카테고리를 적용한다. 종류가 달라지면 검토 승인을 다시 받도록 리비전을 비운다. */
export function editReceiptCategorySelection(item: ReceiptReviewItem, value: string, source: ReceiptCategorySource = "USER"): ReceiptReviewItem {
  // 직접 입력으로 돌아갈 때 기존에 작성한 이름을 복원한다. 목록 값이 선택된 경우에는 직접 입력을 비운다.
  if (value === RECEIPT_DIRECT_CATEGORY) {
    return {
      ...item,
      categorySelection: value,
      categoryName: item.directCategoryName,
      reviewedRevision: null
    };
  }

  return {
    ...item,
    categorySelection: value,
    categoryName: value,
    directCategoryName: "",
    categorySource: source,
    categoryReason: source === "USER" ? "USER_EDITED" : item.categoryReason,
    reviewedRevision: null,
  };
}

/** 사용자가 직접 적은 이름을 적용하고, 이전 카테고리의 검토 승인은 초기화한다. */
export function editReceiptDirectCategory(item: ReceiptReviewItem, value: string): ReceiptReviewItem {
  return {
    ...item,
    categorySelection: RECEIPT_DIRECT_CATEGORY,
    directCategoryName: value,
    categoryName: value,
    categorySource: "USER",
    categoryReason: "USER_EDITED",
    reviewedRevision: null,
  };
}
