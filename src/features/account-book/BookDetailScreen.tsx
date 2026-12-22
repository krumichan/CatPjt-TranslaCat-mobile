import { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Text, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { BackButton, EmptyCard } from "@/ui/components";
import { BookForm } from "./BookListScreen";
import { useBookQuery } from "./hooks";
import { formatLedgerAmount } from "./model";
import { ledgerTotals, parseLedgerPeriod, periodBounds, periodLabel, type LedgerPeriod } from "./ledgerPeriod";
import { loadLedgerRange } from "./service";
import { TransactionForm, TransactionList } from "./Transactions";
import { FixedCosts, Goals, Sharing } from "./Management";
import { Charts } from "./Charts";
import { SpendingAnalysis, SpendingAnalysisHistory } from "./SpendingAnalysisPanel";
import { ReceiptPanel } from "./ReceiptPanel";
import { Button, Card, Choices, DateField, ErrorBox, Field, LedgerMetrics, LedgerScreen, Loading, Sheet, useLedgerStyles } from "./ui";

/** 유효한 장부 ID와 로그인 세션을 확인한다. 두 값이 일치하는 장부 화면만 열어 편집 상태를 분리한다. */
export default function BookDetailScreen() {
  const auth = useAuth(); const router = useRouter();
  const params = useLocalSearchParams<{ bookId: string }>();
  const id = Number(params.bookId);
  return <LedgerScreen><BackButton onPress={() => router.canGoBack() ? router.back() : router.replace("/ledger")} />
    {!Number.isSafeInteger(id) || id <= 0 ? <ErrorBox message="가계부 번호를 확인할 수 없어요." /> : auth.status === "restoring" ? <Loading /> : auth.status === "signedIn" && auth.sessionKey ?
      <BookDetail key={`${auth.sessionKey}:${id}`} id={id} /> : <EmptyCard kind="ledger" title="가계부 로그인" description="같은 계정으로 로그인해 주세요." onSignIn={() => router.push("/sign-in")} />}</LedgerScreen>;
}

// 지정 장부의 기간별 요약·거래·목표를 표시한다. 월별과 지정 범위에서 요약과 상세가 같은 자료를 보도록 한다.
function BookDetail({ id }: { id: number }) {
  const styles = useLedgerStyles();
  const now = new Date();
  const [selectedPeriod, setPeriod] = useState<LedgerPeriod>({ kind: "month", year: now.getFullYear(), month: now.getMonth() + 1 });
  const [view, setView] = useState<"cards" | "table">("cards");
  const [sheet, setSheet] = useState<"edit" | "transaction" | "sharing" | "period" | "analysis" | "history" | null>(null);
  const month = selectedPeriod.kind === "month" ? selectedPeriod : null;
  const bounds = periodBounds(selectedPeriod);
  const book = useBookQuery([id, "book"], (s, signal) => s.book(id, signal));
  // 월은 서버 요약을 사용하고 연·지정 범위는 해당 거래를 읽어 집계한다. 두 범위의 요청을 동시에 활성화하지 않는다.
  const summary = useBookQuery([id, "summary", month], (s, signal) => s.summary(id, { year: month!.year, month: month!.month }, signal), !!month);
  const range = useBookQuery([id, "period-transactions", bounds], (s, signal) => loadLedgerRange(s, id, bounds, signal), !month);
  const details = book.data;
  const summaryQuery = month ? summary : range;
  const totals = month ? summary.data : range.data && ledgerTotals(range.data);
  const owner = details?.myRole === "OWNER";
  const label = periodLabel(selectedPeriod);
  const year = Number(bounds.start.slice(0, 4));
  const close = () => setSheet(null);

  // 모바일 웹의 상세 화면처럼 요약·목표·차트·고정비·거래를 위에서부터 차례로 보여준다.
  return <>
    <ErrorBox error={book.error} onRetry={() => { void book.refetch(); }} />{book.isLoading && <Loading />}
    {details && <>
      <View style={styles.stack}>
        <Text style={styles.eyebrow}>가계부 상세</Text>
        <View style={styles.row}><Text accessibilityRole="header" style={styles.detailHeading}>{details.name}</Text><Text style={styles.pill}>{details.currencyCode}</Text></View>
        {!!details.description && <Text style={styles.hint}>{details.description}</Text>}
        <Button label="＋ 수입·지출 등록" onPress={() => setSheet("transaction")} />
        <Button label="공유와 멤버" secondary onPress={() => setSheet("sharing")} />
        <Card title="조회 기간">
          <Button label={label} secondary onPress={() => setSheet("period")} />
        </Card>
        {owner && <Button label="가계부 수정" secondary onPress={() => setSheet("edit")} />}
      </View>
      <Text accessibilityRole="header" style={styles.title}>{label} 요약</Text>
      <ErrorBox error={summaryQuery.error} onRetry={() => { void summaryQuery.refetch(); }} />
      {summaryQuery.isLoading && <Loading />}
      <LedgerMetrics boxed values={[
        ["수입", formatLedgerAmount(totals?.incomeAmount, details), "income"],
        ["지출", formatLedgerAmount(totals?.expenseAmount, details), "expense"],
        ["잔액", formatLedgerAmount(totals?.balance, details)],
        ["거래 수", totals ? `${totals.transactionCount}건` : "—"],
      ]} />
      <Goals key={`goals:${label}`} book={details} selected={selectedPeriod} />
      <Charts key={`charts:${label}`} book={details} selected={selectedPeriod} local={month ? undefined : range} />
      <Card title="월별·연간 지출 분석">
        <Button label="지출 분석 열기" secondary onPress={() => setSheet("analysis")} />
        <Button label="분석 이력" secondary onPress={() => setSheet("history")} />
      </Card>
      <FixedCosts key={`fixed:${label}`} book={details} selected={selectedPeriod} />
      <Text accessibilityRole="header" style={styles.title}>거래 내역</Text>
      <TransactionList key={label} book={details} year={month?.year} month={month?.month} view={view} onViewChange={setView}
        local={month ? undefined : range} />
      {sheet === "edit" && <BookForm book={details} onClose={close} onSaved={close} />}
      {sheet === "sharing" && <Sheet title="공유와 멤버" onClose={close}><Sharing book={details} /></Sheet>}
      {sheet === "analysis" && <Sheet title="지출 분석" onClose={close}><SpendingAnalysis book={details} year={year} month={Number(bounds.start.slice(5, 7))} annual={selectedPeriod.kind === "year"} /></Sheet>}
      {sheet === "history" && <Sheet title="분석 이력" onClose={close}><SpendingAnalysisHistory book={details} /></Sheet>}
      {sheet === "transaction" && <TransactionForm book={details} onClose={close}
        renderReceipt={active => <ReceiptPanel book={details} active={active} />} />}
      {sheet === "period" && <PeriodSheet selected={selectedPeriod} onClose={close} onSelect={value => {
        setPeriod(value); close();
      }} />}
    </>}
  </>;
}

// 현재 기간에서 편집을 시작한다. 입력이 유효하면 기간을 반환하고 오류가 있으면 선택 창 안에 남긴다.
function PeriodSheet({ selected, onClose, onSelect }: {
  selected: LedgerPeriod; onClose: () => void; onSelect: (value: LedgerPeriod) => void;
}) {
  const styles = useLedgerStyles();
  const bounds = periodBounds(selected);
  const [kind, setKind] = useState(selected.kind);
  const [year, setYear] = useState(bounds.start.slice(0, 4)), [month, setMonth] = useState(bounds.start.slice(5, 7));
  const [start, setStart] = useState(bounds.start), [end, setEnd] = useState(bounds.end);
  const [error, setError] = useState<string | null>(null);
  return <Sheet title="조회 기간" onClose={onClose}>
    <Card>
      <Choices equalWidth value={kind} values={[{ value: "year", label: "연도별" }, { value: "month", label: "월별" }, { value: "range", label: "지정 기간" }]} onChange={setKind} />
      {kind === "range" ? <><DateField label="시작일" value={start} onChange={setStart} /><DateField label="종료일" value={end} onChange={setEnd} /></> : <View style={styles.row}>
        <View style={styles.grow}><Field label="연도" value={year} onChange={setYear} numeric maxLength={4} /></View>
        {kind === "month" && <View style={styles.grow}><Field label="월" value={month} onChange={setMonth} numeric maxLength={2} /></View>}
      </View>}
      <ErrorBox message={error} />
      <Button label="기간 적용" onPress={() => {
        // 기간 형식과 경계를 검증한 뒤에만 상위 장부의 조회 범위를 변경한다.
        try {
          onSelect(parseLedgerPeriod(kind, year, month, start, end));
        } catch (e) {
          setError((e as Error).message);
        }
      }} /></Card>
  </Sheet>;
}
