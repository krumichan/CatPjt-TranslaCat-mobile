import type { AccountBookReceiptAnalysisResponse } from "../types.ts";
import type { ReceiptReviewItem } from "./types.ts";

export const CONVERSION_WARNING_CODES = new Set([
  "PREVIOUS_PUBLISHED_RATE",
  "RATE_UNAVAILABLE",
  "CURRENCY_REQUIRES_REVIEW",
  "AMOUNT_REQUIRES_REVIEW",
  "DATE_REQUIRES_REVIEW",
]);

/** 분석 응답을 원본 이미지·분석 리비전에 연결한 검토 초안으로 만든다. 보조 검토 모드에서는 명시적 승인 리비전을 아직 저장하지 않는다. */
export function createReceiptReview(
  response: AccountBookReceiptAnalysisResponse,
  sourceImageId = "legacy-source",
  analysisRevision = 1,
  sourceFileName = "receipt",
  reviewAssisted = false
): ReceiptReviewItem[] {
  return response.receipts.map((item, index) => {
    // 같은 사진을 다시 분석해도 이전 초안과 섞이지 않도록 행 식별자와 등록 ID를 먼저 고정한다.
    const review: ReceiptReviewItem = {
      clientId: `${sourceImageId}:${analysisRevision}:${item.receiptId}`,
      registrationReceiptId: `${sourceImageId}:${analysisRevision}:${index + 1}`,
      receiptId: item.receiptId,
      sourceImageId,
      analysisRevision,
      sourceFileName,
      title: item.title ?? item.storeName ?? "",
      storeName: item.storeName ?? "",
      branchName: item.branchName ?? null,
      categoryName: item.categoryName ?? "",
      categorySource: item.categorySource ?? (item.categoryName ? "EXISTING" : "FALLBACK"),
      categoryReason: item.categoryReason ?? null,
      categorySelection: item.categoryName ?? "",
      directCategoryName: "",
      purchaseTotal: item.purchaseTotal ?? item.originalAmount ?? "",
      paymentBreakdown: item.paymentBreakdown ?? [],
      cashTendered: item.cashTendered ?? null,
      change: item.change ?? null,
      originalAmount: item.bookAmount ?? item.originalAmount ?? "",
      amountPolicyVersion: item.amountPolicyVersion ?? "receipt-book-amount-v1",
      amountReason: item.amountReason ?? "PURCHASE_TOTAL_NO_PAYMENT_ALLOCATION",
      reviewStatus: item.reviewStatus ?? (item.originalAmount ? "READY" : "NEEDS_REVIEW"),
      originalCurrencyCode: item.detectedCurrencyCode ?? "",
      transactionDate: item.transactionDate ?? "",
      transactionTime: item.transactionTime ?? null,
      memo: item.memo ?? "",
      conversionQuoteId: item.conversionQuoteId,
      selected: true,
      confidence: item.confidence,
      detectedLanguage: item.detectedLanguage,
      status: item.status,
      analysisWarnings: (item.warnings ?? []).filter((warning) => !CONVERSION_WARNING_CODES.has(warning)),
      conversion: { ...item, warnings: item.warnings ?? [] },
      conversionStale: false,
      draftRevision: 0,
      reviewMode: reviewAssisted ? "ASSISTED" : "AUTOMATIC",
      reviewedRevision: reviewAssisted ? null : 0,
      sourceRegion: item.boundingBox ?? item.identitySourceBox ?? null,
      branchOmittedByUser: false,
      manuallyAdded: false,
      amountCorrection: null,
      analysisTraceId: response.analysisTraceId ?? null,
    };
    // 선택은 검토 완료와 별개다. 미완료 항목은 공통 검증이 전체 등록을 차단한다.
    return review;
  });
}

/** 선택한 원본 사진 영역에 빈 수동 검토 항목을 만든다. 금액과 환산은 사용자가 입력하고 확인해야 한다. */
export function createManualReceiptReview(
  sourceImageId: string,
  analysisRevision: number,
  sourceFileName: string,
  sourceRegion: number[],
  accountBookCurrencyCode: string,
  receiptId = `manual-${crypto.randomUUID()}`
): ReceiptReviewItem {
  return {
    clientId: `${sourceImageId}:${analysisRevision}:${receiptId}`,
    registrationReceiptId: receiptId,
    receiptId,
    sourceImageId,
    analysisRevision,
    sourceFileName,
    title: "",
    storeName: "",
    branchName: null,
    categoryName: "",
    categorySource: "USER",
    categoryReason: "USER_ADDED_FROM_SOURCE_REGION",
    categorySelection: "",
    directCategoryName: "",
    purchaseTotal: "",
    paymentBreakdown: [],
    cashTendered: null,
    change: null,
    originalAmount: "",
    amountPolicyVersion: "receipt-book-amount-v1",
    amountReason: "MISSING_OR_INVALID_PURCHASE_TOTAL",
    reviewStatus: "NEEDS_REVIEW",
    originalCurrencyCode: "",
    transactionDate: "",
    transactionTime: null,
    memo: null,
    conversionQuoteId: null,
    selected: true,
    confidence: null,
    detectedLanguage: null,
    status: "NEEDS_REVIEW",
    analysisWarnings: ["USER_ADDED_RECEIPT_REGION"],
    // 기존 분석에서 환율을 가져오지 않고 장부 통화와 새 환율 조회에 필요한 초기 상태만 저장한다.
    conversion: {
      accountBookCurrencyCode,
      convertedAmount: null,
      exchangeRate: null,
      requestedRateDate: null,
      effectiveRateDate: null,
      exchangeRateProvider: null,
      rateFetchedAt: null,
      convertedAt: null,
      roundingPrecision: 0,
      roundingMode: "HALF_UP",
      conversionPolicyVersion: "receipt-fx-v1",
      conversionQuoteId: null,
      conversionStatus: "NEEDS_REVIEW",
      rateDateFallback: false,
      warnings: [],
    },
    conversionStale: true,
    draftRevision: 0,
    reviewMode: "ASSISTED",
    reviewedRevision: null,
    sourceRegion,
    branchOmittedByUser: false,
    manuallyAdded: true,
    amountCorrection: null,
    analysisTraceId: null,
  };
}
