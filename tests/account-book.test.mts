import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, createApiClient } from "../src/api/client.ts";
import { formatLedgerAmount, formatMoney, moneyInput, period, validDate, validId, bookError } from "../src/features/account-book/model.ts";
import { filterLedgerTransactions, ledgerRanking, ledgerTotals, parseLedgerPeriod, periodBounds } from "../src/features/account-book/ledgerPeriod.ts";
import { createAccountBookService, loadLedgerRange } from "../src/features/account-book/service.ts";

test("가계부 금액은 큰 값과 소수를 손실 없이 보존한다", () => {
  assert.equal(moneyInput("99999999999999999999.12345678"), "99999999999999999999.12345678");
  assert.equal(formatMoney("99999999999999999999.12345678", "KRW"), "99,999,999,999,999,999,999.12345678 KRW");
  for (const value of ["0", "-1", "NaN", "1e5", "1.123456789", "123456789012345678901", "1,000"]) assert.throws(() => moneyInput(value));
});

test("가계부 화면은 서버 통화 설정이나 표준 자릿수로만 반올림한다", () => {
  assert.equal(formatLedgerAmount("12345.67", { currencyCode: "KRW", currencySymbol: "₩" }), "₩12,346");
  assert.equal(formatLedgerAmount("-1234.50", { currencyCode: "JPY", currencySymbol: "¥" }), "-¥1,235");
  assert.equal(formatLedgerAmount("-0.49", { currencyCode: "JPY" }), "0 JPY");
  assert.equal(formatLedgerAmount("1200", { currencyCode: "USD", currencySymbol: "$" }), "$1,200.00");
  assert.equal(formatLedgerAmount("99999999999999999999.995", { currencyCode: "USD" }), "100,000,000,000,000,000,000.00 USD");
  assert.equal(formatLedgerAmount("1.2345", { currencyCode: "KWD" }), "1.235 KWD");
  assert.equal(formatLedgerAmount(1e-8, { currencyCode: "USD", currencyDecimalPlaces: 8 }), "0.00000001 USD");
  assert.equal(formatLedgerAmount("1200.50", { currencyCode: "USD", currencyDecimalPlaces: 0 }), "1,201 USD");
  assert.equal(formatLedgerAmount(null, { currencyCode: "KRW" }), "—");
});

test("날짜·기간·리소스 번호는 비정상 값으로 요청하지 않는다", () => {
  assert.equal(validDate("2024-02-29"), "2024-02-29");
  for (const date of ["2025-02-29", "2026-13-01", "2026-1-01", "2026-04-31"]) assert.throws(() => validDate(date));
  assert.deepEqual(period("2026", "11"), { year: 2026, month: 11 });
  assert.throws(() => period(2026, 0)); assert.throws(() => period(2026.5, 1));
  for (const value of [0, -1, 1.1, "../1", "1?x", Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => validId(value));
});

test("일반·차트 거래조회는 모두 BE 1-based 중첩 페이지 계약을 지킨다", async () => {
  const calls: { path: string; options: RequestInit }[] = [];
  const api = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "test", fetcher: async (url, options) => {
    calls.push({ path: String(url), options: options! }); return new Response(JSON.stringify({ body: { page: { content: [], page: { totalPages: 0, totalElements: 0 } } } }), { status: 200 });
  } });
  const service = createAccountBookService(api);
  await service.transactions(7, { page: 2, size: 20, keyword: "a&b", year: 2026, month: 11 });
  assert.equal(calls[0].path, "https://example.test/api/v1/account-books/7/transactions");
  assert.deepEqual(JSON.parse(calls[0].options.body as string), { keyword: "a&b", year: 2026, month: 11, pagination: { page: 3, size: 20, pagingYn: true } });
  const filter = { type: "STORE" as const, keys: [null, "A&B"], exclude: true };
  await service.transactions(7, { page: 0, size: 20, chartFilter: filter });
  assert.deepEqual(JSON.parse(calls[1].options.body as string).chartFilter, filter);
  assert.throws(() => service.transactions(7, { page: -1, size: 20 }));
});

test("가입자 토큰은 공개 BE 안에만 전달하며 영수증 키는 제한된 헤더다", async () => {
  let count = 0; let headers: Headers | undefined;
  const client = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "test", fetcher: async (_url, options) => {
    count++; headers = options?.headers as Headers; return new Response(JSON.stringify({ body: [] }));
  } });
  await client.request("/account-books/7/transactions/receipt-batch", { method: "POST", body: { receipts: [] }, idempotencyKey: "receipt-123" });
  assert.equal(headers?.get("Idempotency-Key"), "receipt-123");
  assert.equal(headers?.get("Authorization"), "Bearer test");
  await assert.rejects(client.request("/account-books", { idempotencyKey: "bad\r\nHeader" }));
  await assert.rejects(client.request("https://evil.test")); assert.equal(count, 1);
});

test("保存不明のエラーは無条件再送を促さず生のレスポンスを表示しない", () => {
  assert.match(bookError(new ApiError(0, "NETWORK_UNAVAILABLE"), true), /保存|저장 여부/);
  assert.match(bookError(new ApiError(403, "HTTP_403")), /권한/);
  assert.match(bookError(new ApiError(404, "HTTP_404")), /기능/);
});

test("연도별·월별·지정 기간은 날짜 경계를 포함한다", () => {
  assert.deepEqual(periodBounds(parseLedgerPeriod("year", "2026", "", "", "")), { start: "2026-01-01", end: "2026-12-31" });
  assert.deepEqual(periodBounds(parseLedgerPeriod("month", "2024", "2", "", "")), { start: "2024-02-01", end: "2024-02-29" });
  assert.deepEqual(periodBounds(parseLedgerPeriod("range", "", "", "2026-10-31", "2026-11-04")), { start: "2026-10-31", end: "2026-11-04" });
  assert.throws(() => parseLedgerPeriod("range", "", "", "2026-11-05", "2026-11-04"), /종료일/);
  assert.throws(() => parseLedgerPeriod("range", "", "", "2026-02-29", "2026-03-01"), /날짜/);
});

test("지정 기간은 겹치는 월의 모든 페이지를 읽고 경계 밖 거래를 제외한다", async () => {
  const calls: [number, number][] = [];
  const tx = (id: number, transactionDate: string, amount: string, storeName: string | null, type: "EXPENSE" | "INCOME" = "EXPENSE") =>
    ({ id, accountBookId: 7, transactionDate, title: "합성 거래", amount, category: "식비", storeName, type });
  const client = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "test", fetcher: async (url, options) => {
    if (String(url).endsWith("/months")) return new Response(JSON.stringify({ body: [{ year: 2026, month: 11 }, { year: 2026, month: 10 }, { year: 2026, month: 9 }] }));
    const { month, pagination: { page, size } } = JSON.parse(options?.body as string);
    assert.equal(size, 100);
    calls.push([month, page]);
    const rows = month === 11 ? (page === 1 ? [tx(5, "2026-11-05", "1", null), tx(4, "2026-11-04", "0.12345678", null)] : [tx(3, "2026-11-01", "1", " 식당 ")])
      : [tx(2, "2026-10-31", "3.25", null, "INCOME"), tx(1, "2026-10-30", "999", null)];
    return new Response(JSON.stringify({ body: { page: { content: rows, page: { totalPages: month === 11 ? 2 : 1, totalElements: month === 11 ? 3 : 2 } } } }));
  } });
  const rows = await loadLedgerRange(createAccountBookService(client), 7, { start: "2026-10-31", end: "2026-11-04" });
  assert.deepEqual(calls, [[11, 1], [11, 2], [10, 1]]);
  assert.deepEqual(rows.map(row => row.id), [4, 3, 2]);
  assert.deepEqual(ledgerTotals(rows), { incomeAmount: "3.25", expenseAmount: "1.12345678", balance: "2.12654322", transactionCount: 3 });
  assert.deepEqual(ledgerRanking(rows, "STORE").items.map(item => item.groupKey), ["식당"]);
  assert.equal(ledgerRanking(rows, "STORE").totalAmount, "1");
  const stores = [{ ...rows[1], storeName: "Ａ—ＣＡＦＥ" }, { ...rows[1], storeName: "a cafe" }];
  assert.deepEqual(ledgerRanking(stores, "STORE").items.map(item => [item.groupKey, item.transactionCount]), [["a cafe", 2]]);
  assert.deepEqual(filterLedgerTransactions(rows, { chartFilter: { type: "STORE", keys: ["식당"] } }).map(row => row.id), [3]);
  assert.deepEqual(filterLedgerTransactions(rows, { chartFilter: { type: "STORE", keys: ["다른 상점"], exclude: true } }).map(row => row.id), [3]);
});

test("저장된 분석 이력과 상세는 읽기 전용 요청으로 가져온다", async () => {
  const calls: [string, string | undefined][] = [];
  const api = createApiClient({ baseUrl: "https://example.test/api/v1", accessToken: async () => "test", fetcher: async (url, options) => {
    calls.push([String(url), options?.method]);
    return new Response(JSON.stringify({ body: {} }));
  } });
  const service = createAccountBookService(api);
  await service.analysisHistory(7, 1);
  await service.savedAnalysis(7, "saved&id");
  const root = "https://example.test/api/v1/account-books/7/spending-analysis/history";
  assert.deepEqual(calls, [[root + "?page=1&size=10", "GET"], [root + "/saved%26id", "GET"]]);
});
