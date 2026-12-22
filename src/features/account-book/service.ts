import { ApiError, type createApiClient } from "../../api/client.ts";
import { validId } from "./model.ts";
import { inLedgerRange, overlapsMonth, type LedgerDateRange } from "./ledgerPeriod.ts";
import type * as T from "./types.ts";
import type * as A from "./analysis-types.ts";

type Api = ReturnType<typeof createApiClient>;
type Options = Parameters<Api["request"]>[1];
const query = (values: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== undefined
    && value !== null
    && value !== "") params.set(name, String(value));
  return params.size ? "?" + params.toString() : "";
};

function verifiedBook(book: T.AccountBook, expectedId: number) {
  if (!book
    || book.id !== expectedId
    || typeof book.name !== "string"
    || typeof book.currencyCode !== "string") throw new ApiError(0, "INVALID_ACCOUNT_BOOK_RESPONSE");
  return book;
}

// 지정 장부의 거래와 안전한 페이지 정보를 돌려준다. 소유 장부나 필수 필드가 다르면 응답 전체를 거절한다.
function verifiedTransactions(response: T.AccountBookTransactionListResponse, bookId: number) {
  // 타입 단언만 믿지 않고 다른 장부의 거래나 깨진 페이지 응답을 화면에 발행하지 않는다.
  const page = response?.page;
  if (
    !page
    || !Array.isArray(page.content)
    || !page.page
    || !Number.isSafeInteger(page.page.totalPages)
    || page.page.totalPages < 0
    || !Number.isSafeInteger(page.page.totalElements)
    || page.page.totalElements < 0
    || page.content.some(tx =>
      !tx
      || tx.accountBookId !== bookId
      || !Number.isSafeInteger(tx.id)
      || tx.id <= 0
      || typeof tx.title !== "string"
      || typeof tx.transactionDate !== "string"
      || !["INCOME", "EXPENSE"].includes(tx.type)
    )
  ) throw new ApiError(0, "INVALID_ACCOUNT_BOOK_RESPONSE");
  return response;
}

/** 현재 계정의 API 클라이언트로 장부·거래·공유 작업을 연결한다. 취소 신호와 등록 중복 방지 키는 전달받은 값을 사용한다. */
export function createAccountBookService(api: Api) {
  const root = (id: number) => `/account-books/${validId(id)}`;
  const call = <R>(path: string, method: "POST" | "PUT" | "DELETE" | "PATCH", body?: unknown, signal?: AbortSignal, idempotencyKey?: string) => api.request<R>(path, { method, body, signal, idempotencyKey });
  const get = <R>(path: string, signal?: AbortSignal) => api.request<R>(path, { signal });
  return {
    books: (filters: T.AccountBookSearchCondition = {}, signal?: AbortSignal) => get<T.AccountBook[]>("/account-books" + query(filters), signal),
    book: async (id: number, signal?: AbortSignal) => verifiedBook(await get<T.AccountBook>(root(id), signal), id),
    currencies: (signal?: AbortSignal) => get<T.Currency[]>("/currencies", signal),
    createBook: (body: T.CreateAccountBookRequest, signal?: AbortSignal) => call<T.AccountBook>("/account-books", "POST", body, signal),
    updateBook: (id: number, body: T.AccountBookUpdateRequest, signal?: AbortSignal) => call<T.AccountBook>(root(id), "PUT", body, signal),
    deleteBook: (id: number, signal?: AbortSignal) => call<boolean>(root(id), "DELETE", undefined, signal),
    summary: (id: number, p: { year: number; month: number }, signal?: AbortSignal) => get<T.AccountBookSummaryResponse>(root(id) + "/summary" + query(p), signal),
    categories: (id: number, signal?: AbortSignal) => get<T.AccountBookCategory[]>(root(id) + "/categories", signal),
    createCategory: (id: number, name: string, signal?: AbortSignal) => call<T.AccountBookCategory>(root(id) + "/categories", "POST", { name }, signal),
    transactions: (id: number, filters: T.AccountBookTransactionListRequest, signal?: AbortSignal) => {
      // BE의 PageableDto는 1-based 중첩 pagination만 읽는다. 일반 내역에도 같은 계약을 사용한다.
      const { page, size, ...rest } = filters;
      if (!Number.isInteger(page)
        || page < 0
        || !Number.isInteger(size)
        || size < 1
        || size > 100) throw new Error("잘못된 페이지예요.");
      return call<T.AccountBookTransactionListResponse>(root(id) + "/transactions", "POST", { ...rest, pagination: { page: page + 1, size, pagingYn: true } }, signal).then(response => verifiedTransactions(response, id));
    },

    // 거래 목록 검색과 등록·수정·삭제를 각각 서버의 기존 경로에 연결한다.
    months: (id: number, signal?: AbortSignal) => get<T.AccountBookTransactionMonthOption[]>(root(id) + "/transactions/months", signal),
    stores: (id: number, type: T.TransactionType, keyword: string, signal?: AbortSignal) => get<T.AccountBookStoreSuggestion[]>(root(id) + "/transactions/stores/suggestions" + query({ type, keyword }), signal),
    createTransaction: (id: number, body: T.AccountBookTransactionCreateRequest, signal?: AbortSignal) => call<T.AccountBookTransaction>(root(id) + "/transactions/register", "POST", body, signal),
    updateTransaction: (id: number, tx: number, body: T.AccountBookTransactionUpdateRequest, signal?: AbortSignal) => call<T.AccountBookTransaction>(root(id) + `/transactions/${validId(tx)}`, "PUT", body, signal),
    deleteTransaction: (id: number, tx: number, signal?: AbortSignal) => call<boolean>(root(id) + `/transactions/${validId(tx)}`, "DELETE", undefined, signal),

    // 목표와 고정비는 기간 및 장부 ID로 조회하며, 반복 거래 생성은 별도 명령에 맡긴다.
    goals: (id: number, signal?: AbortSignal) => get<T.AccountBookMonthlyGoalListResponse>(root(id) + "/monthly-goals/list", signal),
    goal: (id: number, p: { year: number; month: number }, signal?: AbortSignal) => get<T.AccountBookMonthlyGoal>(root(id) + "/monthly-goals" + query(p), signal),
    saveGoal: (id: number, body: T.AccountBookMonthlyGoalRequest, signal?: AbortSignal) => call<T.AccountBookMonthlyGoal>(root(id) + "/monthly-goals", "PUT", body, signal),
    deleteGoal: (id: number, p: { year: number; month: number }, signal?: AbortSignal) => call<void>(root(id) + "/monthly-goals" + query(p), "DELETE", undefined, signal),
    fixedCosts: (id: number, signal?: AbortSignal) => get<T.AccountBookFixedCost[]>(root(id) + "/fixed-costs", signal),
    createFixedCost: (id: number, body: T.AccountBookFixedCostRequest, signal?: AbortSignal) => call<T.AccountBookFixedCost>(root(id) + "/fixed-costs", "POST", body, signal),
    updateFixedCost: (id: number, cost: number, body: T.AccountBookFixedCostRequest, signal?: AbortSignal) => call<T.AccountBookFixedCost>(root(id) + `/fixed-costs/${validId(cost)}`, "PUT", body, signal),
    activateFixedCost: (id: number, cost: number, active: boolean, signal?: AbortSignal) => call<T.AccountBookFixedCost>(root(id) + `/fixed-costs/${validId(cost)}/active`, "PATCH", { active }, signal),
    deleteFixedCost: (id: number, cost: number, signal?: AbortSignal) => call<void>(root(id) + `/fixed-costs/${validId(cost)}`, "DELETE", undefined, signal),
    generationTargets: (id: number, p: { year: number; month: number }, signal?: AbortSignal) => get<T.AccountBookFixedCostGenerationTargetsResponse>(root(id) + "/fixed-costs/generation-targets" + query(p), signal),
    generateFixedCosts: (id: number, p: { year: number; month: number }, signal?: AbortSignal) => call<T.AccountBookFixedCostGenerateResponse>(root(id) + "/fixed-costs/generate-transactions", "POST", p, signal),

    // 공유 변경은 장부의 참여자 ID나 초대 ID를 사용한다. 받은 초대에는 별도의 계정 경로를 쓴다.
    members: (id: number, signal?: AbortSignal) => get<T.AccountBookMember[]>(root(id) + "/members", signal),
    removeMember: (id: number, user: number, signal?: AbortSignal) => call<boolean>(root(id) + `/members/${validId(user)}`, "DELETE", undefined, signal),
    leave: (id: number, signal?: AbortSignal) => call<boolean>(root(id) + "/members/me", "DELETE", undefined, signal),
    invitations: (id: number, signal?: AbortSignal) => get<T.AccountBookInvitation[]>(root(id) + "/invitations", signal),
    receivedInvitations: (signal?: AbortSignal) => get<T.AccountBookInvitation[]>("/account-book-invitations/received", signal),
    invite: (id: number, publicId: string, signal?: AbortSignal) => call<T.AccountBookInvitation>(root(id) + "/invitations", "POST", { publicId }, signal),
    cancelInvitation: (id: number, invitation: number, signal?: AbortSignal) => call<boolean>(root(id) + `/invitations/${validId(invitation)}`, "DELETE", undefined, signal),
    respondInvitation: (invitation: number, accept: boolean, signal?: AbortSignal) => call<T.AccountBookInvitation>(`/account-book-invitations/${validId(invitation)}/${accept ? "accept" : "reject"}`, "POST", undefined, signal),

    // 집계와 영수증 분석을 조회하거나 준비한다. 영수증의 실제 거래 등록은 마지막 일괄 요청에서 수행한다.
    monthlyChart: (id: number, year: number, signal?: AbortSignal) => get<T.AccountBookMonthlyChartResponse>(root(id) + "/charts/monthly" + query({ year }), signal),
    rankingChart: (id: number, kind: "categories" | "stores", p: { year: number; month: number } | undefined, signal?: AbortSignal) => get<T.AccountBookRankingChartResponse>(root(id) + "/charts/" + kind + query(p ?? {}), signal),
    analysisSnapshot: (id: number, p: A.SpendingAnalysisPeriod, signal?: AbortSignal) => get<A.SpendingAnalysisSnapshot>(root(id) + "/spending-analysis/snapshot" + query(p), signal),
    analysisHistory: (id: number, page: number, signal?: AbortSignal) => get<A.SpendingAnalysisHistoryPage>(root(id) + "/spending-analysis/history" + query({ page, size: 10 }), signal),
    savedAnalysis: (id: number, analysisId: string, signal?: AbortSignal) => get<A.SavedSpendingAnalysis>(root(id) + "/spending-analysis/history/" + encodeURIComponent(analysisId), signal),
    analyzeSpending: (id: number, body: A.SpendingAnalysisRequest, signal?: AbortSignal) => call<A.SpendingAnalysisResponse>(root(id) + "/spending-analysis", "POST", body, signal),
    analyzeReceipt: (id: number, formData: FormData, signal?: AbortSignal) => api.request<T.AccountBookReceiptAnalysisResponse>(root(id) + "/transactions/receipt-analysis", { method: "POST", formData, signal } satisfies Options),
    convertReceipt: (id: number, body: T.ReceiptRegistrationCandidate, signal?: AbortSignal) => call<T.ReceiptConversion>(root(id) + "/transactions/receipt-conversion", "POST", body, signal),
    registerReceipts: (id: number, body: T.ReceiptBatchRegistrationRequest, key: string, signal?: AbortSignal) => call<T.AccountBookTransaction[]>(root(id) + "/transactions/receipt-batch", "POST", body, signal, key),
  };
}

export type AccountBookService = ReturnType<typeof createAccountBookService>;

/** 요청 범위와 교차하는 월의 모든 거래를 읽어 날짜 범위로 자른다. 취소는 다음 페이지 진입 전에 확인한다. */
export async function loadLedgerRange(service: AccountBookService, id: number, range: LedgerDateRange, signal?: AbortSignal) {
  // 서버가 지원하는 월 조회를 모아 연도·지정 기간의 양끝 날짜로 자른다.
  const months = (await service.months(id, signal))
    .filter(({ year, month }) => overlapsMonth(range, year, month));

  // 각 월을 끝까지 읽고, 지정한 양끝 날짜 사이에 있는 거래만 ID로 중복을 제거한다.
  const transactions = new Map<number, T.AccountBookTransaction>();
  for (const { year, month } of months) {
    for (let page = 0, pages = 1; page < pages; page++) {
      if (signal?.aborted) throw new Error("거래 조회가 취소됐어요.");

      const response = await service.transactions(id, { year, month, page, size: 100 }, signal);
      pages = response.page.page.totalPages;
      for (const tx of response.page.content) {
        if (inLedgerRange(tx.transactionDate, range)) transactions.set(tx.id, tx);
      }
    }
  }

  // 모든 페이지를 모은 뒤 날짜, 생성 시각, ID의 내림차순으로 표시 순서를 확정한다.
  return Array.from(transactions.values()).sort((a, b) =>
    b.transactionDate.localeCompare(a.transactionDate)
    || (b.createdAt ?? "").localeCompare(a.createdAt ?? "")
    || b.id - a.id
  );
}
