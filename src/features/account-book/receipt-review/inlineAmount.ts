import type { ReceiptReviewItem, ReceiptInlineAmountEditPolicy } from "./types.ts";
import { decimalUnits, ZERO, PAID_TYPES, recalculateAmountFacts } from "./money.ts";
import { staleConversion } from "./conversion.ts";

/** 구매 총액을 바로 편집할 수 있는지 결제 근거로 판단한다. 포인트·복수 결제·현금 변경은 상세 편집만 허용한다. */
export function classifyReceiptInlineAmountEdit(item: ReceiptReviewItem): ReceiptInlineAmountEditPolicy {
  if (!item.paymentBreakdown.length)
    return {
      mode: "SIMPLE_TOTAL",
      paymentIndex: null,
      reason: null
    };
  if (item.paymentBreakdown.some((payment) => payment.paymentType === "LOYALTY_POINTS"))
    return {
      mode: "DETAILS_REQUIRED",
      paymentIndex: null,
      reason: "POINTS"
    };
  if (item.paymentBreakdown.length !== 1)
    return {
      mode: "DETAILS_REQUIRED",
      paymentIndex: null,
      reason: "MULTIPLE_PAYMENTS"
    };

  // 결제가 한 건으로 좁혀진 뒤 실제 현금 교환 사실과 허용 가능한 결제 유형을 구분한다.
  const [payment] = item.paymentBreakdown;
  const hasCashFacts = payment.paymentType === "CASH"
    && (Boolean(item.cashTendered?.trim()) || Boolean(item.change?.trim()) && decimalUnits(item.change) !== ZERO);
  if (hasCashFacts)
    return {
      mode: "DETAILS_REQUIRED",
      paymentIndex: null,
      reason: "CASH_CHANGE"
    };
  if (!PAID_TYPES.has(payment.paymentType))
    return {
      mode: "DETAILS_REQUIRED",
      paymentIndex: null,
      reason: "AMBIGUOUS_PAYMENT"
    };

  return {
    mode: "SINGLE_PAYMENT",
    paymentIndex: 0,
    reason: null
  };
}

/** 인라인으로 변경할 수 있는 합계를 정정한다. 자세한 결제 근거가 필요한 항목은 null이고 기존 관측은 보존한다. */
export function applyReceiptInlineAmountCorrection(item: ReceiptReviewItem, value: string): ReceiptReviewItem | null {
  const policy = classifyReceiptInlineAmountEdit(item);
  if (policy.mode === "DETAILS_REQUIRED")
    return null;

  // 처음 수정하기 전의 구매 총액과 결제 사실을 보존해 이후 정정에 새 값이 원관측으로 덮이지 않게 한다.
  const observed = item.amountCorrection ?? {
    observedPurchaseTotal: item.purchaseTotal,
    observedOriginalAmount: item.originalAmount,
    observedPaymentAmount: policy.mode === "SINGLE_PAYMENT"
      ? item.paymentBreakdown[policy.paymentIndex]?.amount ?? null : null,
    paymentIndex: policy.paymentIndex,
    correctedAmount: value,
  };
  // 모달/인라인이 같은 사실을 정정한다. 관측 기록과 결제 배열은 보존한다.
  const paymentBreakdown = policy.mode === "SINGLE_PAYMENT"
    ? item.paymentBreakdown.map((payment, index) => index === policy.paymentIndex ? { ...payment, amount: value } : payment)
    : item.paymentBreakdown;
  const next = recalculateAmountFacts({ ...item, purchaseTotal: value, paymentBreakdown });

  return {
    ...next,
    conversionStale: true,
    conversion: staleConversion(next),
    reviewedRevision: null,
    // 이전 환율과 검토 승인을 재사용하지 않도록 최신 수정액을 별도로 기록한다.
    amountCorrection: { ...observed, correctedAmount: value },
  };
}
