import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient, ApiError } from "../src/api/client.ts";
import { createAccountBookService } from "../src/features/account-book/service.ts";
import { buildPieChartSelections } from "../src/features/account-book/expenseRanking.ts";
import { sumDecimalAmounts } from "../src/features/account-book/decimalMoney.ts";
import { getOrCreateReceiptBatchAttempt } from "../src/features/account-book/receipt-review/batch.ts";
import type { ReceiptBatchRegistrationRequest } from "../src/features/account-book/types.ts";
import { createReceiptAttemptStore } from "../src/features/account-book/receipt-attempt-store.ts";

test("분류·통화·고정비·공유·목표·분석은 native JWT 공개 경계를 사용한다", async () => {
  // 준비: 실제 계정·데이터가 없는 공개 경로 모의 전송이다.
  const calls: { url: string; init: RequestInit }[] = [];
  const api = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "fixture-token", fetcher: async (url, init) => {
    calls.push({ url: String(url), init: init! }); return new Response(JSON.stringify({ body: [] }));
  } });
  const s = createAccountBookService(api);
  await s.books({ keyword: "일본 & 생활", category: "가족" }); await s.currencies(); await s.categories(5); await s.createCategory(5, "식비");
  await s.saveGoal(5, { year: 2026, month: 11, goalAmount: "99999999999999999999.12345678" });
  await s.deleteGoal(5, { year: 2026, month: 11 });
  await s.generationTargets(5, { year: 2026, month: 11 }); await s.generateFixedCosts(5, { year: 2026, month: 11 });
  await s.activateFixedCost(5, 8, false); await s.invite(5, "public-id"); await s.removeMember(5, 11); await s.leave(5);
  await s.respondInvitation(7, true); await s.respondInvitation(8, false);
  await s.rankingChart(5, "stores", undefined); await s.analysisSnapshot(5, { periodType: "YEARLY", year: 2026 });
  await s.analyzeSpending(5, { periodType: "MONTHLY", year: 2026, month: 11, locale: "ko", comment: "일시적인 여행 지출" });
  // 검증: BFF URL·쿠키가 아니라 같은 API base와 Bearer를 사용하고 금액은 문자열로 유지한다.
  assert(calls.every(c => c.url.startsWith("https://example.test/api/v1/") && (c.init.headers as Headers).get("Authorization") === "Bearer fixture-token"));
  assert.equal(new URL(calls[0].url).searchParams.get("keyword"), "일본 & 생활");
  assert.equal(JSON.parse(calls[4].init.body as string).goalAmount, "99999999999999999999.12345678");
  assert.equal(calls[5].init.method, "DELETE"); assert(calls[6].url.endsWith("/fixed-costs/generation-targets?year=2026&month=11"));
  assert.equal(calls[8].init.method, "PATCH"); assert.equal(calls[12].url, "https://example.test/api/v1/account-book-invitations/7/accept");
  assert.equal(calls[13].url, "https://example.test/api/v1/account-book-invitations/8/reject");
  assert(!calls[14].url.includes("year=")); assert(!calls[15].url.includes("month="));
  assert.equal(JSON.parse(calls[16].init.body as string).comment, "일시적인 여행 지출");
});

test("요청 취소·계정 전환 뒤의 가계부 응답은 이전 세션으로 발행하지 않는다", async () => {
  let current = true;
  const api = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "fixture", assertCurrentSession: () => { if (!current) throw new ApiError(0, "SESSION_CHANGED"); }, fetcher: async () => {
    current = false; return new Response(JSON.stringify({ body: [{ id: 42 }] }));
  } });
  await assert.rejects(createAccountBookService(api).books(), e => e instanceof ApiError && e.code === "SESSION_CHANGED");
  const controller = new AbortController(); controller.abort();
  const canceled = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "fixture", fetcher: async (_url, init) => {
    assert.equal(init?.signal, controller.signal); throw new Error("aborted");
  } });
  await assert.rejects(createAccountBookService(canceled).book(7, controller.signal), e => e instanceof ApiError && e.code === "REQUEST_ABORTED");
});

test("기타 합계와 실제 기타 상점·null 키를 구분해 차트 상세를 조회한다", () => {
  const rows = [{ name: "기타", groupKey: "literal-other", amount: "20", transactionCount: 1, percentage: 20 },
    { name: "상점 없음", groupKey: null, amount: "30", transactionCount: 2, percentage: 30 },
    { name: "B", groupKey: "B", amount: "50", transactionCount: 3, percentage: 50 }];
  const grouped = buildPieChartSelections(rows, "100", 2, "기타 합계");
  assert.deepEqual(grouped[0].groupKeys, ["literal-other"]);
  assert.equal(grouped[1].amount, "80"); assert.deepEqual(grouped[1].excludedGroupKeys, ["literal-other"]);
  assert.deepEqual(grouped[1].groupKeys, [null, "B"]);
  assert.equal(sumDecimalAmounts(["99999999999999999999.12345678", "0.00000001"]), "99999999999999999999.12345679");
});

test("영수증 재시도는 같은 payload에 같은 키를 유지하고 다른 내용은 구분한다", () => {
  const a = { receipts: [{ receiptId: "fixture", originalAmount: "1.23" }] } as ReceiptBatchRegistrationRequest;
  let keys = 0;
  const first = getOrCreateReceiptBatchAttempt(null, a, () => "receipt-" + ++keys);
  const second = getOrCreateReceiptBatchAttempt(first, structuredClone(a), () => "receipt-" + ++keys);
  assert.equal(first, second); assert.equal(keys, 1);
  const changed = getOrCreateReceiptBatchAttempt(second, { receipts: [{ ...a.receipts[0], originalAmount: "2.34" }] }, () => "receipt-" + ++keys);
  assert.notEqual(changed.idempotencyKey, first.idempotencyKey); assert.equal(keys, 2);
});

test("서버가 다른 가계부의 거래 또는 손상된 페이지를 보내면 표시하지 않는다", async () => {
  const fixture = { page: { content: [{ id: 1, accountBookId: 99, title: "다른 장부", transactionDate: "2026-11-04", type: "EXPENSE" }], page: { totalElements: 1, totalPages: 1 } } };
  const api = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "fixture", fetcher: async () => new Response(JSON.stringify({ body: fixture })) });
  await assert.rejects(createAccountBookService(api).transactions(5, { page: 0, size: 20 }), e => e instanceof ApiError && e.code === "INVALID_ACCOUNT_BOOK_RESPONSE");
});

test("등록 결과 불명 키는 화면 재진입에도 유지하고 계정·장부 경계를 넘지 않는다", () => {
  // 준비: 저장 응답을 잃고 화면을 닫은 상태를 모의한다.
  const memory = createReceiptAttemptStore();
  const request = { receipts: [{ receiptId: "fixture", originalAmount: "12.34" }] } as ReceiptBatchRegistrationRequest;
  const attempt = { signature: JSON.stringify(request.receipts), idempotencyKey: "receipt-fixture", request };
  memory.write("session-a", 5, attempt);
  request.receipts[0].originalAmount = "99";
  // 검증: 재진입은 원래 payload를 읽으며, 다른 사용자·장부와 로그아웃 뒤에는 읽지 못한다.
  assert.equal(memory.read("session-a", 5)?.request.receipts[0].originalAmount, "12.34");
  assert.equal(memory.read("session-b", 5), null); assert.equal(memory.read("session-a", 6), null);
  memory.clearSession("session-a"); assert.equal(memory.read("session-a", 5), null);
  memory.write("session-b", 6, attempt); memory.clearAll(); assert.equal(memory.read("session-b", 6), null);
});
