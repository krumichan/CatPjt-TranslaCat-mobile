import type { ReceiptReviewItem } from "./types.ts";
import type { ReceiptPaymentItem } from "../types.ts";

export const PAID_TYPES = new Set([
  "CASH",
  "CREDIT_CARD",
  "DEBIT_CARD",
  "ELECTRONIC_MONEY",
  "GIFT_CARD",
  "VOUCHER",
  "OTHER_PAID",
]);

export const ZERO = BigInt(0);

export const DECIMAL_UNIT = BigInt(100000000);

// 서버가 저장할 수 있는 비음수 Decimal 사실만 허용한다. 누락과 형식 오류는 둘 다 null로 반환한다.
function receiptUnits(value: string | null): bigint | null {
  if (value == null || value.trim().split(".")[0].replace(/^0+/, "").length > 20) return null;
  return decimalUnits(value);
}

/** 양의 금액 문자열이 영수증 저장 범위의 정수 20자리·소수 8자리 이내인지 확인한다. */
export function isValidPositiveMoney(value: string): boolean {
  const units = receiptUnits(value);
  return units != null && units > ZERO;
}

/** 음수가 없는 십진 입력을 10⁸ 고정 소수 단위의 정수로 반환한다. 지원 형식 밖이면 null이다. */
export function decimalUnits(value: string | null): bigint | null {
  if (value == null || !/^\d+(?:\.\d{1,8})?$/.test(value.trim()))
    return null;

  // 소수 자리를 맞춘 정수 곱과 합으로 변환해 결제액 비교에 부동소수점 반올림이 끼지 않게 한다.
  const [whole, fraction = ""] = value.trim().split(".");
  return BigInt(whole) * DECIMAL_UNIT + BigInt(fraction.padEnd(8, "0"));
}

/** 계산된 비음수 고정 소수 값에서 소수부 끝의 0을 제거해 영수증에 저장할 문자열을 반환한다. */
export function decimalText(value: bigint): string {
  const whole = value / DECIMAL_UNIT;
  const fraction = (value % DECIMAL_UNIT).toString().padStart(8, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** 구매 총액·결제수단·거스름돈을 대조해 장부에 기록할 유상 결제액과 검토 상태를 새 항목으로 돌려준다.
 * 사실이 충돌하면 빈 기록 금액과 근거 코드를 주고 전액 포인트 결제는 제외로 분류한다.
 */
export function recalculateAmountFacts(item: ReceiptReviewItem): ReceiptReviewItem {
  // 서버는 결제 배분이 없어도 선택 사항인 현금 원자료의 표기와 범위를 먼저 검증한다.
  const total = receiptUnits(item.purchaseTotal);
  if (total == null || total <= ZERO)
    return {
      ...item,
      originalAmount: "",
      reviewStatus: "NEEDS_REVIEW",
      amountReason: "MISSING_OR_INVALID_PURCHASE_TOTAL",
    };
  const hasTendered = Boolean(item.cashTendered?.trim());
  const hasChange = Boolean(item.change?.trim());
  const tendered = receiptUnits(item.cashTendered);
  const change = receiptUnits(item.change);
  if ((hasTendered && tendered == null) || (hasChange && change == null)) {
    return {
      ...item,
      originalAmount: "",
      reviewStatus: "NEEDS_REVIEW",
      amountReason: "INVALID_CASH_FACTS",
    };
  }
  if (!item.paymentBreakdown.length)
    return {
      ...item,
      originalAmount: decimalText(total),
      reviewStatus: "READY",
      amountPolicyVersion: "receipt-book-amount-v1",
      amountReason: "PURCHASE_TOTAL_NO_PAYMENT_ALLOCATION",
    };

  // 상세 결제 내역이 있으면 유효한 값과 그룹을 먼저 확인해 같은 결제 건을 합계에 두 번 넣지 않는다.
  const groups = new Map<string, ReceiptPaymentItem>();
  const collapsed: ReceiptPaymentItem[] = [];
  for (const payment of item.paymentBreakdown) {
    const amount = payment && receiptUnits(payment.amount);
    if (amount == null || amount <= ZERO
      || !(PAID_TYPES.has(payment.paymentType) || payment.paymentType === "LOYALTY_POINTS"))
      return {
        ...item,
        originalAmount: "",
        reviewStatus: "NEEDS_REVIEW",
        amountReason: "INVALID_PAYMENT_ALLOCATION",
      };
    const group = payment.duplicateGroup?.trim();
    if (!group)
      collapsed.push(payment);
    else {
      const previous = groups.get(group);
      if (!previous) {
        groups.set(group, payment);
        collapsed.push(payment);
      } else if (previous.paymentType !== payment.paymentType || decimalUnits(previous.amount) !== amount)
        return {
          ...item,
          originalAmount: "",
          reviewStatus: "NEEDS_REVIEW",
          amountReason: "PAYMENT_DUPLICATE_CONFLICT",
        };
    }
  }

  // 동일 그룹의 결제 중복이 해소된 뒤 포인트·현금·기타 유상 결제를 나눠 합산한다.
  let points = ZERO;
  let nonCashPaid = ZERO;
  let cashPaid = ZERO;
  for (const payment of collapsed) {
    const amount = decimalUnits(payment.amount)!;
    if (payment.paymentType === "LOYALTY_POINTS")
      points += amount;
    else if (payment.paymentType === "CASH")
      cashPaid += amount;
    else if (PAID_TYPES.has(payment.paymentType))
      nonCashPaid += amount;
  }

  // 받은 현금과 거스름돈이 있다면 인식한 현금 표기와 대조한다. 합계 비교에는 차감 후 금액을 사용한다.
  const hasCash = collapsed.some((payment) => payment.paymentType === "CASH");
  if (tendered != null) {
    if (change == null || tendered < change)
      return {
        ...item,
        originalAmount: "",
        reviewStatus: "NEEDS_REVIEW",
        amountReason: "INVALID_CASH_FACTS",
      };

    const netCash = tendered - change;
    if (hasCash && cashPaid !== tendered && cashPaid !== netCash)
      return {
        ...item,
        originalAmount: "",
        reviewStatus: "NEEDS_REVIEW",
        amountReason: "INVALID_CASH_FACTS",
      };

    cashPaid = netCash;
  } else if (!hasCash && change != null && change !== ZERO) {
    return {
      ...item,
      originalAmount: "",
      reviewStatus: "NEEDS_REVIEW",
      amountReason: "INVALID_CASH_FACTS"
    };
  }

  // 현금을 정산한 뒤 총액과 비교한다. 불일치 때에만 기존 중복 또는 포인트 포함 표기로 설명되는지 검사한다.
  let paid = nonCashPaid + cashPaid;
  if (points + paid !== total) {
    const ungrouped = collapsed.filter((payment) => payment.duplicateGroup == null
      && payment.paymentType !== "CASH" && PAID_TYPES.has(payment.paymentType));
    const unique = new Map(ungrouped.map((payment) => [
      // Java BigDecimal의 추정 중복 비교처럼 소수 자릿수는 유지하고 정수부의 선행 0만 없앤다.
      `${payment.paymentType}:${payment.amount.trim().replace(/^0+(?=\d)/, "")}`, decimalUnits(payment.amount)!,
    ]));
    const fixed = collapsed.filter((payment) => payment.paymentType !== "CASH" && payment.duplicateGroup != null)
      .filter((payment) => PAID_TYPES.has(payment.paymentType))
      .reduce((sum, payment) => sum + decimalUnits(payment.amount)!, cashPaid);
    const deduplicated = [...unique.values()].reduce((sum, amount) => sum + amount, fixed);
    if (unique.size < ungrouped.length && points + deduplicated === total)
      paid = deduplicated;
    else if (points > ZERO && points < total && cashPaid === ZERO && nonCashPaid === total) {
      paid = total - points;
    } else
      return {
        ...item,
        originalAmount: "",
        reviewStatus: "NEEDS_REVIEW",
        amountReason: "PAYMENT_TOTAL_MISMATCH"
      };
  }

  // 합계의 일치가 확인된 전액 포인트 결제는 유상 장부 금액에서 제외한다.
  if (paid === ZERO && points === total)
    return {
      ...item,
      originalAmount: "0",
      reviewStatus: "EXCLUDED",
      amountReason: "FULL_LOYALTY_REDEMPTION",
    };

  return {
    ...item,
    originalAmount: decimalText(paid),
    reviewStatus: "READY",
    amountPolicyVersion: "receipt-book-amount-v1",
    amountReason: "SETTLED_PAYMENT_EXCLUDING_LOYALTY_POINTS",
  };
}
