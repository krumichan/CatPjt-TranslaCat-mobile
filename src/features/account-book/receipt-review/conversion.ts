import { decimalUnits } from "./money.ts";
import type { ReceiptReviewItem } from "./types.ts";
import type { ReceiptConversion, ReceiptRegistrationCandidate } from "../types.ts";

/** 기존 변환에서 확정 환율·견적·시각을 비운다. 입력을 다시 확인한 뒤 새로운 환율을 구할 수 있다. */
export function staleConversion(item: ReceiptReviewItem): ReceiptConversion {
  return {
    ...item.conversion,
    convertedAmount: null,
    exchangeRate: null,
    requestedRateDate: null,
    effectiveRateDate: null,
    exchangeRateProvider: null,
    rateFetchedAt: null,
    convertedAt: null,
    conversionQuoteId: null,
    rateDateFallback: false,
    conversionStatus: "NEEDS_REVIEW",
    warnings: [],
  };
}

/** 변환 시점의 금액·통화·거래일과 검토 상태를 고정된 배열 순서의 비교 키로 만든다. */
export function receiptSourceKey(item: ReceiptRegistrationCandidate): string {
  return JSON.stringify([
    item.purchaseTotal,
    item.paymentBreakdown,
    item.cashTendered,
    item.change,
    item.originalAmount,
    item.originalCurrencyCode,
    item.transactionDate,
    item.transactionTime,
    item.amountPolicyVersion,
    item.amountReason,
    item.reviewStatus
  ]);
}

/**
 * 환율 조회를 시작한 시점의 영수증과 현재 편집 상태가 일치할 때만 응답을 반영한다.
 * 편집이 진행된 응답은 폐기하고, 성공 응답의 금융 필드가 맞지 않으면 재검토 상태로 돌린다.
 */
export function applyReceiptConversion(
  item: ReceiptReviewItem,
  sourceKey: string,
  conversion: ReceiptConversion
): ReceiptReviewItem {
  // 조회 중 바뀐 초안에는 이전 입력으로 요청한 환율을 적용하지 않는다.
  if (receiptSourceKey(item) !== sourceKey)
    return item;

  // 응답의 원금액·통화·요청일이 현재 draft와 다르면 이전 quote를 붙이지 않는다.
  const successful = ["CONVERTED", "NOT_REQUIRED"].includes(conversion.conversionStatus);
  if (successful && !conversionMatchesReceiptSource(item, conversion)) {
    return { ...item, conversion: staleConversion(item), conversionStale: true };
  }

  // 현재 입력에 대한 서버 결과를 그대로 반영하고 stale 표시를 해제한다.
  return { ...item, conversion, conversionStale: false };
}

/** 상태 플래그와 별개로 서버가 계산한 원본과 현재 금융 필드의 일치를 검사한다. */
export function conversionMatchesReceiptSource(item: ReceiptReviewItem, conversion = item.conversion): boolean {
  const amountMatches = conversion.originalAmount === undefined
    || decimalUnits(conversion.originalAmount) === decimalUnits(item.originalAmount);
  const currencyMatches = conversion.originalCurrencyCode === undefined
    || conversion.originalCurrencyCode === item.originalCurrencyCode;

  // 이전 응답에서 원금액·통화가 생략될 수 있어 해당 필드가 있을 때만 맞춰 본다. 요청 날짜와 장부 통화는 항상 비교한다.
  return amountMatches
    && currencyMatches
    && conversion.requestedRateDate === item.transactionDate
    && conversion.accountBookCurrencyCode === item.conversion.accountBookCurrencyCode;
}
