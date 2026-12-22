import type { ReceiptReviewItem, ReceiptBatchAttempt } from "./types.ts";
import type { ReceiptRegistrationCandidate, ReceiptBatchRegistrationRequest } from "../types.ts";
import { canRegisterReceipt } from "./validation.ts";

/** 검토 초안을 일괄 등록의 단일 항목으로 만든다. 원본 분석과 견적은 서버 계약의 식별자로 연결한다. */
export function toReceiptCandidate(item: ReceiptReviewItem): ReceiptRegistrationCandidate {
  const candidate: ReceiptRegistrationCandidate = {
    receiptId: item.registrationReceiptId,
    title: item.title.trim(),
    storeName: item.storeName?.trim() || null,
    branchName: item.branchName?.trim() || null,
    categoryName: item.categoryName.trim(),
    categorySource: item.categorySource,
    categoryReason: item.categoryReason?.trim() || null,
    purchaseTotal: item.purchaseTotal.trim(),
    paymentBreakdown: item.paymentBreakdown.map((payment) => ({ ...payment, amount: payment.amount.trim() })),
    cashTendered: item.cashTendered?.trim() || null,
    change: item.change?.trim() || null,
    originalAmount: item.originalAmount.trim(),
    originalCurrencyCode: item.originalCurrencyCode.trim().toUpperCase(),
    transactionDate: item.transactionDate,
    transactionTime: item.transactionTime?.trim() || null,
    memo: item.memo?.trim() || null,
    conversionQuoteId: item.conversion.conversionQuoteId,
    // The provider trace is the durable source link stored by BE. Queue ids remain
    // local UI identities and continue to drive retry/removal/revision handling.
    sourceImageId: item.analysisTraceId ?? item.sourceImageId,
    analysisRevision: item.analysisRevision,
    amountPolicyVersion: item.amountPolicyVersion,
    amountReason: item.amountReason,
    reviewStatus: item.reviewStatus,
  };

  // 보조 검토에는 제출 리비전과 원본 영역을 포함해 서버가 검토 동의를 다시 확인할 수 있게 한다.
  if (item.reviewMode === "ASSISTED")
    Object.assign(
      candidate,
      {
        reviewMode: item.reviewMode,
        draftRevision: item.draftRevision,
        reviewedRevision: item.reviewedRevision,
        sourceRegion: item.sourceRegion,
        branchOmittedByUser: item.branchOmittedByUser,
      }
    );
  return candidate;
}

/** 선택된 영수증을 일괄 등록하려고 묶는다. 선택이 없거나 한 건이라도 최신 검토·환산이 없으면 요청을 만들지 않는다. */
export function buildReceiptBatch(items: ReceiptReviewItem[]): ReceiptBatchRegistrationRequest {
  const selected = items.filter((item) => item.selected);
  if (!selected.length || selected.some((item) => !canRegisterReceipt(item)))
    throw new Error("Selected receipts require review and a current conversion preview.");

  // 선택한 항목 전체를 먼저 확인한 뒤 서버 형식으로 바꿔 일부만 등록되는 입력을 만들지 않는다.
  return { receipts: selected.map(toReceiptCandidate) };
}

export function getOrCreateReceiptBatchAttempt(
  previous: ReceiptBatchAttempt | null,
  request: ReceiptBatchRegistrationRequest,
  createKey: () => string = () => `receipt-${crypto.randomUUID()}`
): ReceiptBatchAttempt {
  const signature = JSON.stringify(request.receipts);
  return previous?.signature === signature ? previous : { signature, idempotencyKey: createKey() };
}
