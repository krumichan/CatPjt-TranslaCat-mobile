import { decimalToUnits, unitsToDecimal } from "./decimalMoney.ts";
import { calculatePercentage } from "./expenseRanking.ts";
import { period, validDate } from "./model.ts";
import type { AccountBookRankingChartResponse, AccountBookTransaction, AccountBookTransactionListRequest } from "./types.ts";

export type LedgerPeriod =
  | { kind: "month"; year: number; month: number }
  | { kind: "year"; year: number }
  | { kind: "range"; start: string; end: string };

export type LedgerDateRange = { start: string; end: string };

export function monthBounds(year: number, month: number): LedgerDateRange {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return { start: `${prefix}-01`, end: `${prefix}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}` };
}

/** 달력 기간을 양끝 포함 날짜 범위로 바꾼다. 직접 지정한 범위는 전달된 시작과 종료일을 유지한다. */
export function periodBounds(value: LedgerPeriod): LedgerDateRange {
  if (value.kind === "range") return { start: value.start, end: value.end };
  if (value.kind === "month") return monthBounds(value.year, value.month);
  return { start: `${value.year}-01-01`, end: `${value.year}-12-31` };
}

/** 기간 입력을 형식별로 검증한다. 날짜 범위의 시작이 종료 이후면 화면용 오류를 던진다. */
export function parseLedgerPeriod(
  kind: LedgerPeriod["kind"],
  year: string,
  month: string,
  start: string,
  end: string
): LedgerPeriod {
  if (kind === "range") {
    if (validDate(start) > validDate(end)) throw new Error("종료일은 시작일과 같거나 이후여야 해요.");
    return { kind, start, end };
  }

  // 연간 선택은 월을 입력받지 않으므로 고정 1월로 공용 검증만 거친다.
  const selected = period(year, kind === "year" ? 1 : month);
  return kind === "year" ? { kind, year: selected.year } : { kind, ...selected };
}

export function periodLabel(value: LedgerPeriod): string {
  if (value.kind === "range") return `${value.start} ~ ${value.end}`;
  return value.kind === "month" ? `${value.year}년 ${value.month}월` : `${value.year}년`;
}

export function overlapsMonth(range: LedgerDateRange, year: number, month: number) {
  const bounds = monthBounds(year, month);
  return range.start <= bounds.end && range.end >= bounds.start;
}

export function inLedgerRange(date: string, range: LedgerDateRange) {
  return date >= range.start && date <= range.end;
}

/** 선택된 거래의 소수 금액을 정수 정밀도로 합산해 수입·지출·잔액과 건수를 돌려준다. */
export function ledgerTotals(transactions: readonly AccountBookTransaction[]) {
  let income = BigInt(0), expense = BigInt(0);
  for (const tx of transactions) {
    if (tx.type === "INCOME") income += decimalToUnits(tx.amount);
    else expense += decimalToUnits(tx.amount);
  }

  // 잔액도 정수 단위에서 계산한 다음 각 결과를 화면 모델의 소수 형식으로 변환한다.
  return {
    incomeAmount: unitsToDecimal(income),
    expenseAmount: unitsToDecimal(expense),
    balance: unitsToDecimal(income - expense),
    transactionCount: transactions.length
  };
}

/** 거래의 분류 또는 정규화된 상점 키를 반환한다. 상점이 없는 경우 순위 집계에서 제외할 수 있도록 null을 반환한다. */
function rankingKey(tx: AccountBookTransaction, type: "CATEGORY" | "STORE") {
  if (type === "CATEGORY") return tx.category;
  if (!tx.storeName) return null;
  // 서버 상점 집계와 같은 방식으로 전각 문자·대소문자·대시 표기를 합친다.
  return tx.storeName.normalize("NFKC").toLowerCase().replace(/[\s\p{Pd}]+/gu, " ").trim() || tx.storeName.toLowerCase();
}

/** 지출 거래에서 그룹별 합계와 비중을 계산한다. 반환 순위는 금액 내림차순이고 상점 미지정 거래는 상점 순위에서 제외한다. */
export function ledgerRanking(
  transactions: readonly AccountBookTransaction[],
  type: "CATEGORY" | "STORE"
): AccountBookRankingChartResponse {
  const groups = new Map<string | null, { name: string; amount: bigint; count: number }>();
  let total = BigInt(0);
  for (const tx of transactions) {
    if (tx.type !== "EXPENSE") continue;

    const key = rankingKey(tx, type);
    if (type === "STORE" && key === null) continue;

    const group = groups.get(key) ?? { name: (type === "STORE" ? tx.storeName : key) ?? "미지정", amount: BigInt(0), count: 0 };
    const amount = decimalToUnits(tx.amount);
    group.amount += amount;
    group.count++;
    groups.set(key, group);
    total += amount;
  }

  // 같은 기준으로 지출 전체를 집계한 후 그 합계를 분모로 사용해 각 그룹의 비중을 계산한다.
  const totalAmount = unitsToDecimal(total);
  const items = Array.from(groups).sort(([, a], [, b]) => a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1)
    .map(([groupKey, group]) => {
      const amount = unitsToDecimal(group.amount);
      return {
        groupKey,
        name: group.name,
        amount,
        transactionCount: group.count,
        percentage: calculatePercentage(amount, totalAmount)
      };
    });
  return { year: null, month: null, totalAmount, items };
}

/** 거래 유형·순위 필터와 제목 등 검색어를 모두 적용한다. 같은 배열 순서를 유지하고 기준에 맞는 거래만 반환한다. */
export function filterLedgerTransactions(
  transactions: readonly AccountBookTransaction[],
  filters: Pick<AccountBookTransactionListRequest, "keyword" | "type" | "chartFilter">
) {
  const { keyword, type, chartFilter } = filters;
  const term = keyword?.toLowerCase();
  const keys = new Set(chartFilter?.keys);
  return transactions.filter(tx => {
    if (type && tx.type !== type) return false;

    // 순위는 지출로만 계산하므로 순위 선택 기준도 검색 전에 동일하게 적용한다.
    if (chartFilter) {
      const key = rankingKey(tx, chartFilter.type);
      if (tx.type !== "EXPENSE"
        || (chartFilter.type === "STORE" && key === null)
        || keys.has(key) === !!chartFilter.exclude) return false;
    }

    return !term || [tx.title, tx.storeName, tx.category, tx.memo]
      .some(value => value?.toLowerCase().includes(term));
  });
}
