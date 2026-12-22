const messages: Record<string, string> = {
  PREVIOUS_PUBLISHED_RATE: "요청일 이전에 공시된 환율을 사용했어요.",
  RATE_UNAVAILABLE: "환율을 구하지 못했어요. 잠시 후 다시 확인해 주세요.",
  CURRENCY_REQUIRES_REVIEW: "영수증의 통화를 확인해 주세요.",
  AMOUNT_REQUIRES_REVIEW: "구매 총액과 결제 금액을 확인해 주세요.",
  DATE_REQUIRES_REVIEW: "영수증의 실제 거래 날짜를 확인해 주세요.",
  PURCHASE_TOTAL_NO_PAYMENT_ALLOCATION: "별도 결제 내역이 없어 구매 총액을 반영해요.",
  SETTLED_PAYMENT_EXCLUDING_LOYALTY_POINTS: "포인트를 제외한 실제 결제액을 반영해요.",
  FULL_LOYALTY_REDEMPTION: "전액 포인트 결제라 가계부 지출에서 제외돼요.",
  MISSING_OR_INVALID_PURCHASE_TOTAL: "구매 총액을 확인해 주세요.",
  INVALID_PAYMENT_ALLOCATION: "결제 수단과 금액을 확인해 주세요.",
  PAYMENT_TOTAL_MISMATCH: "구매 총액과 결제 내역의 합계가 맞지 않아요.",
  PAYMENT_DUPLICATE_CONFLICT: "같은 결제 내역의 금액이 서로 달라요. 원본을 확인해 주세요.",
  INVALID_CASH_FACTS: "받은 현금과 거스름돈을 확인해 주세요.",
  USER_ADDED_RECEIPT_REGION: "직접 추가한 영수증이에요. 원본과 입력 내용을 확인해 주세요.",
  READY: "확인 완료", NEEDS_REVIEW: "추가 확인 필요", EXCLUDED: "등록 제외",
};

export function receiptMessage(value: string) {
  return messages[value] ?? (/^[A-Z][A-Z0-9_]+$/.test(value) ? "자동 분석에서 추가 확인이 필요한 항목이 있어요. 원본과 입력 내용을 비교해 주세요." : value);
}

export function roundingLabel(value: string) {
  return ({ HALF_UP: "반올림", HALF_EVEN: "가장 가까운 짝수로 반올림", DOWN: "버림", UP: "올림" } as Record<string, string>)[value] ?? value;
}
