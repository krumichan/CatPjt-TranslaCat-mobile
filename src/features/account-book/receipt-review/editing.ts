import type { ReceiptPaymentType } from "../types.ts";
import type { ReceiptReviewItem, ReceiptEditableField } from "./types.ts";
import { recalculateAmountFacts } from "./money.ts";
import { staleConversion } from "./conversion.ts";
import { applyReceiptInlineAmountCorrection } from "./inlineAmount.ts";

export function completeReceiptReview(item: ReceiptReviewItem): ReceiptReviewItem {
  return { ...item, reviewedRevision: item.draftRevision };
}

export function omitReceiptBranch(item: ReceiptReviewItem): ReceiptReviewItem {
  return {
    ...item,
    branchName: null,
    branchOmittedByUser: true,
    reviewedRevision: null,
  };
}

/** 검토 필드를 바꿔 새 항목을 반환한다. 금액·통화·날짜의 근거가 달라지면 검토와 환율 확인을 다시 받는다. */
export function editReceiptReview(item: ReceiptReviewItem, field: ReceiptEditableField, value: string): ReceiptReviewItem {
  const nextValue = field === "originalCurrencyCode" ? value.toUpperCase() : value;
  if ((item[field] ?? "") === nextValue)
    return item;
  // 단순 금액 정정은 입력 위치와 관계없이 구매총액·단일 결제 사실을 함께 갱신한다.
  if (field === "originalAmount" || field === "purchaseTotal") {
    const corrected = applyReceiptInlineAmountCorrection(item, nextValue);
    if (corrected) {
      // 소수점 입력 중간값(예: 15.)을 지우지 않는다. 등록 검증은 유효한 Decimal만 허용한다.
      return field === "originalAmount" ? { ...corrected, originalAmount: nextValue } : corrected;
    }
    // 포인트/복수 결제의 반영액은 상세 사실에서만 계산한다.
    if (field === "originalAmount")
      return item;
  }

  // 변경한 값이 합계에 영향을 주는지 먼저 분류하고, 카테고리 변경이면 직접 편집의 근거를 기록한다.
  const amountFactChanged = ["purchaseTotal", "cashTendered", "change"].includes(field);
  const sourceChanged = amountFactChanged
    || ["originalCurrencyCode", "transactionDate"].includes(field);
  let next = { ...item, [field]: nextValue } as ReceiptReviewItem;
  if (field === "categoryName")
    next = {
      ...next,
      categorySelection: nextValue,
      directCategoryName: "",
      categorySource: "USER",
      categoryReason: "USER_EDITED",
    };
  if (amountFactChanged) {
    next = recalculateAmountFacts(next);
    if (next.amountCorrection)
      next = { ...next, amountCorrection: { ...next.amountCorrection, correctedAmount: next.originalAmount } };
  }
  next = { ...next, reviewedRevision: null };
  return sourceChanged ? {
    ...next,
    conversionStale: true,
    conversion: staleConversion(next)
  } : next;
}

/** 지정 결제 항목의 금액·유형을 정정한다. 원관측 유형을 저장하고 변경된 금액의 검토와 환율을 다시 확인한다. */
export function editReceiptPayment(item: ReceiptReviewItem, index: number, amount: string, paymentType?: ReceiptPaymentType): ReceiptReviewItem {
  const current = item.paymentBreakdown[index];
  if (!current)
    return item;

  // 사용자가 정정한 결제 유형과 AI 관측 유형을 구분한다. 원문 근거/중복 그룹은 보존한다.
  const observedPaymentTypes = paymentType && paymentType !== current.paymentType
    ? { ...item.observedPaymentTypes, [index]: item.observedPaymentTypes?.[index] ?? current.paymentType }
    : item.observedPaymentTypes;
  const payments = item.paymentBreakdown.map((payment, paymentIndex) => paymentIndex === index
    ? { ...payment, amount, paymentType: paymentType ?? payment.paymentType } : payment);

  // 모든 결제 수정 값을 반영한 뒤 장부 반영액을 다시 산정해야 이전 견적을 올바르게 무효화할 수 있다.
  const next = recalculateAmountFacts({ ...item, paymentBreakdown: payments, observedPaymentTypes });

  return {
    ...next,
    amountCorrection: next.amountCorrection ? { ...next.amountCorrection, correctedAmount: next.originalAmount } : null,
    conversionStale: true,
    conversion: staleConversion(next),
    reviewedRevision: null
  };
}
