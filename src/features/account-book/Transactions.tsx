import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { AccountBook, AccountBookTransaction, AccountBookTransactionCreateRequest, AccountBookTransactionListRequest, TransactionType } from "./types";
import { confirmBookAction, useBookAction, useBookQuery } from "./hooks";
import { formatLedgerAmount, moneyInput, requiredText, today, validDate } from "./model";
import { filterLedgerTransactions } from "./ledgerPeriod";
import { Button, Card, Choices, DateField, ErrorBox, Field, Loading, Sheet, useLedgerStyles } from "./ui";

export type LocalTransactionSource = {
  data: readonly AccountBookTransaction[] | undefined;
  error: unknown;
  isLoading: boolean;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
};

const TRANSACTIONS_PER_PAGE = 20;

/** 지정 기간·유형·차트 조건의 거래를 표시한다. 로컬 범위가 있으면 같은 필터로 검색하고, 읽기 전용일 때 편집 동작을 숨긴다. */
export function TransactionList({ book, year, month, chartFilter, readOnly = false, view = "cards", onViewChange, local }: {
  book: AccountBook; year?: number; month?: number; chartFilter?: AccountBookTransactionListRequest["chartFilter"]; readOnly?: boolean;
  view?: "cards" | "table"; onViewChange?: (value: "cards" | "table") => void; local?: LocalTransactionSource;
}) {
  const styles = useLedgerStyles();
  const [keyword, setKeyword] = useState(""), [search, setSearch] = useState(""), [type, setType] = useState<"ALL" | TransactionType>("ALL"), [page, setPage] = useState(0);
  const [selected, setSelected] = useState<AccountBookTransaction | null>(null), [editing, setEditing] = useState<AccountBookTransaction | null>(null);
  const filters = { year, month, page, size: TRANSACTIONS_PER_PAGE, keyword: search, type: type === "ALL" ? undefined : type, chartFilter };
  // 이미 기간 자료가 있으면 서버 페이지를 요청하지 않고 동일 필터를 로컬 거래에 적용한다.
  const remote = useBookQuery([book.id, "transactions", filters], (s, signal) => s.transactions(book.id, filters, signal), !local);
  const query = local ?? remote;
  const matching = local?.data && filterLedgerTransactions(local.data, filters);
  const pageCount = local ? matching && Math.ceil(matching.length / TRANSACTIONS_PER_PAGE) : remote.data?.page.page.totalPages;
  const totalCount = local ? matching?.length : remote.data?.page.page.totalElements;
  const currentPage = Math.min(page, Math.max(0, (pageCount ?? page + 1) - 1));
  const rows = local ? matching?.slice(currentPage * TRANSACTIONS_PER_PAGE, (currentPage + 1) * TRANSACTIONS_PER_PAGE) : remote.data?.page.content;
  const action = useBookAction();

  // 웹과 같이 검색 입력 중에는 한꺼번에 요청하지 않고 조건이 바뀌면 첫 페이지부터 보여준다.
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(keyword.trim()); setPage(0); }, 300);
    return () => clearTimeout(timer);
  }, [keyword]);

  // 삭제나 갱신으로 페이지가 줄면 현재 조건의 마지막 페이지를 다시 읽는다.
  if (page !== currentPage) setPage(currentPage);

  // 같은 날짜의 거래는 서버가 반환한 순서로 유지한다.
  const byDate = new Map<string, AccountBookTransaction[]>();
  for (const tx of rows ?? []) {
    const group = byDate.get(tx.transactionDate) ?? [];
    group.push(tx);
    byDate.set(tx.transactionDate, group);
  }

  // 고정비에서 생성된 거래도 이 내역 한 건만 삭제한다. 확인과 서버 성공을 거친 뒤에만 상세를 닫는다.
  const remove = (tx: AccountBookTransaction) => confirmBookAction(
    "거래 삭제",
    tx.sourceType === "FIXED_COST" ? "고정비에서 생성된 이 거래만 삭제할까요?" : "선택한 거래를 삭제할까요?",
    () => { void action.run((service, signal) => service.deleteTransaction(book.id, tx.id, signal), () => setSelected(null)); },
  );

  return <>
    <Card>
      <Field label="제목·상점·메모 검색" placeholder="제목·상점·메모 검색" value={keyword} onChange={setKeyword} maxLength={100} />
      <Choices equalWidth value={type} values={[{ value: "ALL", label: "전체" }, { value: "INCOME", label: "수입" }, { value: "EXPENSE", label: "지출" }]} onChange={v => { setType(v); setPage(0); }} />
      {onViewChange && <Choices equalWidth label="내역 표시 방식" value={view} values={[{ value: "cards", label: "카드 보기" }, { value: "table", label: "표 보기" }]} onChange={onViewChange} />}
      <Button label="내역 새로고침" secondary disabled={query.isFetching} onPress={() => { void query.refetch(); }} />
    </Card>
    <ErrorBox error={query.error} onRetry={() => { void query.refetch(); }} />{query.isLoading && <Loading />}
    {rows?.length === 0 && <Card><Text style={styles.hint}>조건에 맞는 내역이 없어요.</Text></Card>}
    {view === "table" && !!rows?.length && <TransactionTable rows={rows} book={book} onSelect={setSelected} />}
    {view === "cards" && Array.from(byDate).map(([date, transactions]) => <Card key={date}>
      <Text accessibilityRole="header" style={styles.hint}>{date}</Text>
      {transactions.map(tx => <View key={tx.id} style={styles.item}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${tx.title} 상세 보기`} onPress={() => setSelected(tx)} style={styles.field}>
          <View style={styles.row}><Text style={styles.title}>{tx.title}</Text><Text style={styles.pill}>{tx.category}</Text>
            {tx.sourceType === "FIXED_COST" && <Text style={styles.pill}>고정비</Text>}
          </View>
          {!!tx.storeName && <Text style={styles.hint}>{tx.type === "INCOME" ? "수입처" : "상점"}: {tx.storeName}</Text>}
          {!!tx.memo && <Text style={styles.hint} numberOfLines={2}>{tx.memo}</Text>}
          <Text style={[styles.amount, tx.type === "INCOME" ? styles.income : styles.expense, { textAlign: "right" }]}>
            {tx.type === "INCOME" ? "+" : "−"}{formatLedgerAmount(tx.amount, book)}
          </Text>
        </Pressable>
        {!readOnly && <View style={styles.row}>
          <Button label="수정" secondary disabled={action.busy} onPress={() => setEditing(tx)} />
          <Button label="삭제" secondary disabled={action.busy} onPress={() => remove(tx)} />
        </View>}
      </View>)}
    </Card>)}
    {pageCount !== undefined && <Pagination page={currentPage} pageCount={pageCount} totalCount={totalCount ?? 0} loading={query.isFetching} onPageChange={setPage} />}
    {selected && <Sheet title="거래 상세" onClose={() => setSelected(null)} busy={action.busy}><TransactionDetails transaction={selected} currency={book} />
      {!readOnly && <><Button label="수정" disabled={action.busy} onPress={() => { setEditing(selected); setSelected(null); }} />
        <Button label="삭제" secondary disabled={action.busy} onPress={() => remove(selected)} /></>}
      <ErrorBox message={action.error} /></Sheet>}
    {editing && <TransactionForm key={editing.id} book={book} transaction={editing} onClose={() => setEditing(null)} />}
  </>;
}

export function Pagination({ page, pageCount, totalCount, loading, onPageChange }: {
  page: number; pageCount: number; totalCount: number; loading: boolean; onPageChange: (page: number) => void;
}) {
  const styles = useLedgerStyles();
  return <View style={[styles.row, styles.pagination]}>
    <Button label="이전 페이지" secondary disabled={page === 0 || loading} onPress={() => onPageChange(page - 1)} />
    <Text style={styles.text}>{page + 1} / {Math.max(1, pageCount)} · 총 {totalCount}건</Text>
    <Button label="다음 페이지" secondary disabled={page + 1 >= pageCount || loading} onPress={() => onPageChange(page + 1)} />
  </View>;
}

// 현재 페이지의 거래를 전달받은 순서로 표시한다. 행을 선택하면 편집 상태를 만들지 않고 원래 거래를 넘긴다.
function TransactionTable({ rows, book, onSelect }: { rows: readonly AccountBookTransaction[]; book: AccountBook; onSelect: (tx: AccountBookTransaction) => void }) {
  const styles = useLedgerStyles();
  return <Card>
    <Text style={styles.hint}>옆으로 밀어 전체 열을 보고, 행을 눌러 거래 상세를 열 수 있어요.</Text>
    <ScrollView horizontal nestedScrollEnabled>
      <View>
        <View style={[styles.tableRow, styles.tableHeader]}>
          <Text style={[styles.text, styles.tableDate]}>날짜</Text>
          <Text style={[styles.text, styles.tableTitle]}>제목</Text>
          <Text style={[styles.text, styles.tableAmount]}>금액</Text>
          <Text style={[styles.text, styles.tableCell]}>분류</Text>
          <Text style={[styles.text, styles.tableCell]}>상점·수입처</Text>
        </View>
        {rows.map(tx => <Pressable key={tx.id} accessibilityRole="button" accessibilityLabel={`${tx.title} 상세 보기`} onPress={() => onSelect(tx)} style={styles.tableRow}>
          <Text style={[styles.text, styles.tableDate]}>{tx.transactionDate}</Text>
          <Text style={[styles.text, styles.tableTitle]}>{tx.title}</Text>
          <Text style={[styles.text, styles.tableAmount, tx.type === "INCOME" ? styles.income : styles.expense]}>
            {tx.type === "INCOME" ? "+" : "−"}{formatLedgerAmount(tx.amount, book)}
          </Text>
          <Text style={[styles.text, styles.tableCell]}>{tx.category}</Text>
          <Text style={[styles.text, styles.tableCell]}>{tx.storeName || "—"}</Text>
        </Pressable>)}
      </View>
    </ScrollView>
  </Card>;
}

/** 장부 통화 금액과 가능한 환산·영수증·고정비 원본 정보를 표시한다. 빠진 부가 필드는 생략한다. */
export function TransactionDetails({ transaction: tx, currency }: { transaction: AccountBookTransaction; currency: Pick<AccountBook, "currencyCode" | "currencySymbol" | "currencyDecimalPlaces"> }) {
  const styles = useLedgerStyles();
  // 원금액에는 원래 통화를, 장부에 반영한 금액에는 장부 통화를 사용해 서로 다른 값을 혼동하지 않게 한다.
  const originalCurrency = tx.originalCurrencyCode === currency.currencyCode ? currency : { currencyCode: tx.originalCurrencyCode };
  const extra: [string, unknown][] = [["원래 금액", tx.originalAmount && formatLedgerAmount(tx.originalAmount, originalCurrency)], ["원래 통화", tx.originalCurrencyCode], ["환율", tx.exchangeRate], ["요청 환율일", tx.requestedRateDate],
  ["적용 환율일", tx.effectiveRateDate], ["환율 제공처", tx.exchangeRateProvider], ["환율 조회 시각", tx.rateFetchedAt], ["환산 시각", tx.convertedAt],
  ["반올림 자릿수", tx.roundingPrecision], ["반올림 방식", tx.roundingMode], ["환산 정책", tx.conversionPolicyVersion], ["구매 총액", tx.purchaseTotal && formatLedgerAmount(tx.purchaseTotal, originalCurrency)],
  ["가계부 반영액", tx.bookAmount && formatLedgerAmount(tx.bookAmount, currency)], ["결제 내역", tx.receiptPaymentBreakdownJson],
  ["받은 현금", tx.cashTendered && formatLedgerAmount(tx.cashTendered, originalCurrency)], ["거스름돈", tx.changeAmount && formatLedgerAmount(tx.changeAmount, originalCurrency)],
  ["금액 산정 근거", tx.amountReason], ["검토 상태", tx.amountReviewStatus], ["지점", tx.receiptBranchName], ["영수증 시각", tx.receiptTransactionTime],
  ["고정비 원본 번호", tx.sourceId], ["고정비 생성 연도", tx.sourceYear], ["고정비 생성 월", tx.sourceMonth]];
  return <Card title={tx.title}><Text style={styles.amount}>{formatLedgerAmount(tx.amount, currency)}</Text><Text style={styles.text}>{tx.type === "INCOME" ? "수입" : "지출"} · {tx.transactionDate}</Text>
    <Text style={styles.text}>분류: {tx.category}</Text><Text style={styles.text}>상점: {tx.storeName || "—"}</Text><Text style={styles.text}>메모: {tx.memo || "—"}</Text>
    {extra.filter(([, value]) => value !== null && value !== undefined && value !== "").map(([label, value]) => <Text key={label} selectable style={styles.hint}>{label}: {String(value)}</Text>)}</Card>;
}

/** 직접 입력 거래를 만들거나 수정한다. 영수증 분석 화면은 새 거래에서 사용자 선택 시 연다. */
export function TransactionForm({ book, transaction: tx, onClose, renderReceipt }: {
  book: AccountBook; transaction?: AccountBookTransaction; onClose: () => void; renderReceipt?: (active: boolean) => ReactNode;
}) {
  const [mode, setMode] = useState("manual");
  const [receiptOpened, setReceiptOpened] = useState(false);
  const [type, setType] = useState<TransactionType>(tx?.type ?? "EXPENSE"), [title, setTitle] = useState(tx?.title ?? ""), [store, setStore] = useState(tx?.storeName ?? "");
  const [category, setCategory] = useState(tx?.category ?? ""), [amount, setAmount] = useState(tx ? String(tx.amount) : ""), [date, setDate] = useState(tx?.transactionDate ?? today()), [memo, setMemo] = useState(tx?.memo ?? "");
  const [error, setError] = useState<string | null>(null), [lookup, setLookup] = useState<string | null>(null);
  const categories = useBookQuery([book.id, "categories"], (s, signal) => s.categories(book.id, signal));
  const stores = useBookQuery([book.id, "stores", type, lookup], (s, signal) => s.stores(book.id, type, lookup ?? "", signal), lookup !== null);
  const action = useBookAction();

  // 직접 입력의 금액과 날짜를 검증한 뒤 대상 ID가 있으면 수정하고 없으면 신규로 등록한다.
  const save = () => {
    try {
      const body: AccountBookTransactionCreateRequest = {
        type, title: requiredText(title, "제목"), storeName: store.trim() || null,
        category: requiredText(category, "분류", 50), amount: moneyInput(amount), transactionDate: validDate(date), memo: memo.trim() || null
      };

      // 서버에 반영된 뒤에만 폼을 닫는다. 입력 또는 서버 오류에서는 화면을 남겨 다시 확인할 수 있다.
      void action.run((s, signal) => tx ? s.updateTransaction(book.id, tx.id, body, signal) : s.createTransaction(book.id, body, signal), onClose);
    } catch (e) { setError(e instanceof Error ? e.message : "입력을 확인해 주세요."); }
  };
  return <Sheet title={tx ? "거래 수정" : "수입·지출 등록"} onClose={onClose} busy={action.busy}>
    {!tx && renderReceipt && <Choices equalWidth value={mode} values={[{ value: "manual", label: "직접 입력" }, { value: "receipt", label: "영수증 분석" }]}
      disabled={action.busy} onChange={value => { setMode(value); if (value === "receipt") setReceiptOpened(true); }} />}
    {mode === "manual" && <>
      <Choices value={type} values={[{ value: "EXPENSE", label: "지출" }, { value: "INCOME", label: "수입" }]} onChange={setType} />
      <Field label="제목" value={title} onChange={setTitle} maxLength={100} /><Field label={`금액 (${book.currencyCode})`} value={amount} onChange={setAmount} numeric maxLength={29} />
      <DateField label="거래 날짜" value={date} onChange={setDate} /><Field label="상점" value={store} onChange={setStore} maxLength={100} />
      <Button label="기존 상점 찾기" secondary onPress={() => setLookup(store)} />
      <ErrorBox error={stores.error} />{stores.data && <Choices value={store} values={stores.data.map(item => ({ value: item.storeName, label: item.storeName }))} onChange={setStore} />}
      <ErrorBox error={categories.error} onRetry={() => { void categories.refetch(); }} />
      <Choices label="기존 분류" value={category} values={(categories.data ?? []).filter(c => c.active).map(c => ({ value: c.name, label: c.name }))} onChange={setCategory} />
      <Field label="분류 (직접 입력 가능)" value={category} onChange={setCategory} maxLength={50} /><Field label="메모" value={memo} onChange={setMemo} multiline />
      <ErrorBox message={error ?? action.error} /><Button label={action.busy ? "저장 중…" : "저장"} disabled={action.busy} onPress={save} />
    </>}
    {receiptOpened && <View style={{ display: mode === "receipt" ? "flex" : "none" }}>{renderReceipt?.(mode === "receipt")}</View>}
  </Sheet>;
}
