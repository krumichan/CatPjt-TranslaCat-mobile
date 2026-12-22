import type { ReceiptRegistrationCandidate } from "../types.ts";
import { isPositiveDecimal } from "../decimalInput.ts";
import type {
  ReceiptReviewItem,
  ReceiptRegistrationValidation,
  ReceiptBlockingIssue,
  ReceiptBlockingField
} from "./types.ts";
import { isValidPositiveMoney } from "./money.ts";
import { conversionMatchesReceiptSource } from "./conversion.ts";

export function isValidSourceRegion(value: number[] | null): value is [
  number,
  number,
  number,
  number
] {
  return Boolean(value && value.length === 4
    && value.every((part) => Number.isFinite(part) && part >= 0 && part <= 1)
    && value[0] < value[2] && value[1] < value[3]);
}

/** 등록 후보가 원문 이미지, 분석 버전, 결제액, 통화와 달력 날짜의 서버 제출 계약을 만족하는지 검사한다. */
export function hasValidReceiptSource(item: ReceiptRegistrationCandidate): boolean {
  const date = item.transactionDate;
  const [integerPart, fractionPart = ""] = item.originalAmount.trim().split(".");
  return isPositiveDecimal(item.originalAmount) &&
    isPositiveDecimal(item.purchaseTotal) &&
    item.paymentBreakdown.every((payment) => isPositiveDecimal(payment.amount)) &&
    item.reviewStatus === "READY" &&
    item.amountPolicyVersion === "receipt-book-amount-v1" &&
    item.sourceImageId.trim().length > 0 &&
    item.analysisRevision > 0 &&
    integerPart.replace(/^0+/, "").length <= 20 &&
    fractionPart.length <= 8 &&
    /^[A-Z]{3}$/.test(item.originalCurrencyCode) &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    (!item.transactionTime || /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(item.transactionTime)) &&
    // 표준 형식과 파싱 성공을 먼저 검사해야 보정된 달력 날짜를 원문과 안전하게 비교할 수 있다.
    Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}

export function hasValidReceiptFields(item: ReceiptRegistrationCandidate): boolean {
  return hasValidReceiptSource(item)
    && item.title.trim().length > 0 && item.title.trim().length <= 100
    && item.categoryName.trim().length > 0 && item.categoryName.trim().length <= 50
    && (item.storeName?.trim().length ?? 0) <= 100
    && (item.branchName?.trim().length ?? 0) <= 100
    && (item.memo?.trim().length ?? 0) <= 500;
}

export function canRegisterReceipt(item: ReceiptReviewItem): boolean {
  return validateReceiptForRegistration(item).registrable;
}

/** 현재 초안의 장부 등록 가능 여부와 필드별 차단 코드, 중복을 제거한 안내를 돌려준다. 저장은 호출자가 수행한다. */
export function validateReceiptForRegistration(item: ReceiptReviewItem): ReceiptRegistrationValidation {
  const blockingIssues: ReceiptBlockingIssue[] = [];
  const add = (code: ReceiptBlockingIssue["code"], field: ReceiptBlockingField) => blockingIssues.push({ code, field });
  const title = item.title.trim();
  const category = item.categoryName.trim();
  if (!title)
    add("TITLE_REQUIRED", "title");
  else if (title.length > 100)
    add("TITLE_TOO_LONG", "title");
  if (!category)
    add("CATEGORY_REQUIRED", "categoryName");
  else if (category.length > 50)
    add("CATEGORY_TOO_LONG", "categoryName");
  if ((item.storeName?.trim().length ?? 0) > 100)
    add("STORE_TOO_LONG", "storeName");
  if ((item.branchName?.trim().length ?? 0) > 100)
    add("BRANCH_TOO_LONG", "branchName");
  if ((item.memo?.trim().length ?? 0) > 500)
    add("MEMO_TOO_LONG", "memo");

  // 표시용 입력 길이에 이어 원본 결제 사실과 산출 금액의 계약을 확인해 실제 고칠 위치를 표시한다.
  if (!isValidPositiveMoney(item.purchaseTotal))
    add("PURCHASE_TOTAL_INVALID", "purchaseTotal");
  if (item.paymentBreakdown.some((payment) => !isValidPositiveMoney(payment.amount)))
    add("PAYMENT_INVALID", "paymentBreakdown");
  if (item.reviewStatus !== "READY" && item.amountReason === "PAYMENT_TOTAL_MISMATCH")
    add("PAYMENT_TOTAL_MISMATCH", "paymentBreakdown");
  else if (!isValidPositiveMoney(item.originalAmount) || item.reviewStatus !== "READY")
    add("BOOK_AMOUNT_INVALID", "originalAmount");
  if (item.amountPolicyVersion !== "receipt-book-amount-v1")
    add("AMOUNT_POLICY_INVALID", "originalAmount");
  if (!/^[A-Z]{3}$/.test(item.originalCurrencyCode))
    add("CURRENCY_INVALID", "originalCurrencyCode");

  // 문자열 형식만 맞춘 날짜를 받아들이지 않고 원본 분석의 추적 가능성도 점검한다.
  const date = item.transactionDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))
    || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)
    add("DATE_INVALID", "transactionDate");
  if (item.transactionTime && !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(item.transactionTime))
    add("TIME_INVALID", "transactionTime");
  if (!item.sourceImageId.trim() || item.analysisRevision <= 0)
    add("SOURCE_INVALID", "source");
  else if (item.reviewMode === "ASSISTED" && !isValidSourceRegion(item.sourceRegion))
    add("SOURCE_INVALID", "source");
  // 행 상태·모달 적용·선택 요약·batch 모두 같은 quote 검증을 사용한다.
  const conversionStale = item.conversionStale || !conversionMatchesReceiptSource(item);
  if (conversionStale)
    add("QUOTE_STALE", "conversion");
  else if (!["CONVERTED", "NOT_REQUIRED"].includes(item.conversion.conversionStatus)
    || typeof item.conversion.convertedAmount !== "string"
    || !isValidPositiveMoney(item.conversion.convertedAmount))
    add("CONVERSION_UNAVAILABLE", "conversion");
  if (!conversionStale && !/^[a-f0-9]{64}$/.test(item.conversion.conversionQuoteId ?? ""))
    add("QUOTE_MISSING", "conversion");

  // 금액과 환산이 유효해도 현재 초안에 대한 사용자 확인은 별도의 등록 조건이다.
  if (item.reviewMode === "ASSISTED" && item.reviewedRevision !== item.draftRevision)
    add("REVIEW_CONFIRMATION_REQUIRED", "review");

  return {
    registrable: blockingIssues.length === 0,
    blockingIssues,
    advisoryWarnings: [...new Set([...item.analysisWarnings, ...(item.conversion.warnings ?? [])])],
  };
}

/** 선택된 행 기준으로 등록 가능 건수와 막힌 건수를 집계한다. 실제 등록과 같은 검증 함수를 사용한다. */
export function summarizeReceiptSelection(items: ReceiptReviewItem[]) {
  const selected = items.filter((item) => item.selected);
  const registrableCount = selected.filter((item) => validateReceiptForRegistration(item).registrable).length;

  return {
    selectedCount: selected.length,
    registrableCount,
    blockedCount: selected.length - registrableCount
  };
}

export function selectRegisterableReceiptReviews(items: ReceiptReviewItem[]): ReceiptReviewItem[] {
  return items.map((item) => ({ ...item, selected: validateReceiptForRegistration(item).registrable }));
}

export function selectReceiptReview(items: ReceiptReviewItem[], clientId: string, selected: boolean): ReceiptReviewItem[] {
  return items.map((item) => item.clientId === clientId ? { ...item, selected } : item);
}
