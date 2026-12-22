import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { AccountBook, AccountBookTransaction, AccountBookTransactionListRequest } from "./types";
import { useBookQuery } from "./hooks";
import { formatLedgerAmount } from "./model";
import { buildPieChartSelections } from "./expenseRanking";
import { ledgerRanking, ledgerTotals, periodBounds, type LedgerPeriod } from "./ledgerPeriod";
import { TransactionList, type LocalTransactionSource } from "./Transactions";
import { Button, Card, ErrorBox, Loading, Sheet, useLedgerStyles } from "./ui";

type ChartSelection = { name: string; filter?: AccountBookTransactionListRequest["chartFilter"]; year?: number; month?: number };

// 원본 거래를 월별로 합산해 날짜순으로 반환한다. 연간 조회에서는 거래가 없는 월도 12개월 축에 남긴다.
function monthlyTotals(transactions: readonly AccountBookTransaction[], selected: LedgerPeriod) {
  const groups = new Map<string, AccountBookTransaction[]>();
  if (selected.kind === "year") {
    for (let month = 1; month <= 12; month++) groups.set(`${selected.year}-${String(month).padStart(2, "0")}`, []);
  }

  // 선택 기간의 거래를 월에 묶은 뒤 같은 집계 함수를 적용해 다른 장부 요약과 합계 기준을 맞춘다.
  for (const tx of transactions) {
    const key = tx.transactionDate.slice(0, 7);
    const group = groups.get(key) ?? [];
    group.push(tx);
    groups.set(key, group);
  }
  return Array.from(groups).sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => ({
    year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)), ...ledgerTotals(rows), expenseGoalAmount: null,
  }));
}

/** 선택 기간의 수입·지출과 순위를 그린다. 로컬 거래가 전달되면 같은 거래에서 월별 상세 목록을 만든다. */
export function Charts({ book, selected, local }: { book: AccountBook; selected: LedgerPeriod; local?: LocalTransactionSource }) {
  const styles = useLedgerStyles();
  const [selection, setSelection] = useState<ChartSelection | null>(null);
  const year = Number(periodBounds(selected).start.slice(0, 4));
  const month = selected.kind === "month" ? selected.month : undefined;
  // 로컬 집계를 사용하는 기간에는 월별 서버 조회를 끄고, 외부 데이터와 한 화면에 섞지 않는다.
  const monthly = useBookQuery([book.id, "monthly-chart", year], (s, signal) => s.monthlyChart(book.id, year, signal), !local);
  const months = local ? local.data && monthlyTotals(local.data, selected) : monthly.data?.months.filter(item => item.month === month);
  const maximum = Math.max(1, ...(months?.map(item => Math.max(Number(item.incomeAmount), Number(item.expenseAmount))) ?? []));
  const barHeight = (amount: number | string) => Math.max(0, Math.min(96, Number(amount) / maximum * 96));

  // 월 막대를 선택했을 때는 동일 원본에서 해당 연월의 거래만 뽑는다.
  const drilldown = local && selection?.month
    ? {
      ...local,
      data: local.data?.filter(tx =>
        Number(tx.transactionDate.slice(0, 4)) === selection.year
        && Number(tx.transactionDate.slice(5, 7)) === selection.month
      )
    }
    : local;
  return <>
    <Card title={month ? `${year}년 ${month}월 수입·지출` : "기간 내 월별 수입·지출"}>
      <View style={styles.row}><Text style={[styles.text, styles.income]}>● 수입</Text><Text style={[styles.text, styles.expense]}>● 지출</Text></View>
      {!local && <><ErrorBox error={monthly.error} onRetry={() => { void monthly.refetch(); }} />{monthly.isLoading && <Loading />}</>}
      {!!months?.length && <ScrollView horizontal nestedScrollEnabled contentContainerStyle={styles.chartMonths}>
        {months.map(item => <Pressable key={`${item.year}-${item.month}`} accessibilityRole="button"
          accessibilityLabel={`${selected.kind === "range" ? `${item.year}년 ` : ""}${item.month}월 거래 내역`}
          accessibilityHint={`수입 ${formatLedgerAmount(item.incomeAmount, book)}, 지출 ${formatLedgerAmount(item.expenseAmount, book)}, 잔액 ${formatLedgerAmount(item.balance, book)}, 목표 ${formatLedgerAmount(item.expenseGoalAmount, book)}`}
          onPress={() => setSelection({ name: `${item.year}년 ${item.month}월`, year: item.year, month: item.month })} style={styles.chartMonth}>
          <View style={styles.monthBars}>
            <View style={[styles.chartBar, styles.monthBar, { height: barHeight(item.incomeAmount) }]} />
            <View style={[styles.chartBar, styles.monthBar, styles.chartExpense, { height: barHeight(item.expenseAmount) }]} />
          </View>
          <Text style={styles.hint}>{selected.kind === "range" ? `${item.year}.${item.month}` : `${item.month}월`}</Text>
        </Pressable>)}
      </ScrollView>}
      {months && <Text style={styles.hint}>{months.length ? "월을 눌러 거래 내역을 확인할 수 있어요." : "표시할 거래가 없어요."}</Text>}
    </Card>
    <RankingCard book={book} selected={selected} local={local} kind="categories" onSelect={setSelection} />
    <RankingCard book={book} selected={selected} local={local} kind="stores" onSelect={setSelection} />
    {selection && <Sheet title={`${selection.name} 내역`} onClose={() => setSelection(null)}><TransactionList book={book} year={selection.year} month={selection.month} chartFilter={selection.filter} local={drilldown} readOnly /></Sheet>}
  </>;
}

// 분류 또는 상점별 지출 순위를 표시한다. 선택 시 일반 그룹은 포함 조건으로, 나머지 합계는 제외 조건으로 넘긴다.
function RankingCard({ book, selected, local, kind, onSelect }: {
  book: AccountBook; selected: LedgerPeriod; local?: LocalTransactionSource; kind: "categories" | "stores"; onSelect: (selection: ChartSelection) => void;
}) {
  const styles = useLedgerStyles();
  const [expanded, setExpanded] = useState(false);
  const p = selected.kind === "month" ? { year: selected.year, month: selected.month } : undefined;
  const type = kind === "categories" ? "CATEGORY" : "STORE";
  const ranking = useBookQuery([book.id, "ranking", kind, p], (s, signal) => s.rankingChart(book.id, kind, p, signal), !local);
  const data = local ? local.data && ledgerRanking(local.data, type) : ranking.data;
  // 상위 항목과 나머지 항목을 같은 전체 지출의 비율로 계산한다. 전체 펼치기를 택하면 요약 개수 제한을 해제한다.
  const rows = data ? buildPieChartSelections(data.items, data.totalAmount, expanded ? Math.max(1, data.items.length) : 8, "기타 합계") : [];
  return <Card title={kind === "categories" ? "분류별 지출" : "상점별 지출"}>
    {!local && <><ErrorBox error={ranking.error} onRetry={() => { void ranking.refetch(); }} />{ranking.isLoading && <Loading />}</>}
    {data && <Text style={styles.amount}>{formatLedgerAmount(data.totalAmount, book)}</Text>}
    {data && rows.length === 0 && <Text style={styles.hint}>표시할 지출이 없어요.</Text>}
    {rows.map((item, index) => <Pressable key={index} accessibilityRole="button" accessibilityLabel={`${item.name} 거래 내역`} style={styles.field} onPress={() => {
      onSelect({ name: item.name, ...p, filter: { type, keys: item.excludedGroupKeys ?? item.groupKeys, exclude: !!item.excludedGroupKeys } });
    }}><Text style={styles.text}>{item.name || "미지정"} · {formatLedgerAmount(item.amount, book)}</Text><Text style={styles.hint}>{item.transactionCount}건 · {item.percentage}%</Text>
      <View style={styles.chartTrack}><View style={[styles.chartBar, { width: `${Math.max(0, Math.min(100, item.percentage))}%` }]} /></View>
    </Pressable>)}
    {!expanded && (data?.items.length ?? 0) > 8 && <Button label={kind === "categories" ? "모든 분류 펼치기" : "모든 상점 펼치기"} secondary onPress={() => setExpanded(true)} />}
  </Card>;
}
