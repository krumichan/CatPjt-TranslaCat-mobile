import { useState } from "react";
import { Text } from "react-native";
import { Button } from "@/ui/components";
import { useBookAction, useBookQuery } from "./hooks";
import type { AccountBook, AccountBookTransaction } from "./types";
import type { SavedSpendingAnalysis, SpendingAnalysisHistoryItem, SpendingAnalysisPeriod, SpendingAnalysisResponse } from "./analysis-types";
import { inclusiveAnalysisEnd, matchesAnalysisPeriod } from "./spendingAnalysis.ts";
import { formatLedgerAmount } from "./model";
import { Pagination, TransactionDetails } from "./Transactions";
import { Card, Choices, ErrorBox, Field, Loading, Sheet, useLedgerStyles } from "./ui";

/** 가계부·선택 연월의 분석 화면을 만든다. 화면에서 바꾼 분석 단위와 언어별로 별도 요청 상태를 사용한다. */
export function SpendingAnalysis({ book, year, month, annual = false }: { book: AccountBook; year: number; month: number; annual?: boolean }) {
  const [kind, setKind] = useState<SpendingAnalysisPeriod["periodType"]>(annual ? "YEARLY" : "MONTHLY"), [locale, setLocale] = useState<"ko" | "ja" | "en">("ko");

  // 지원 범위 밖이면 자식 조회를 마운트하기 전에 입력 오류를 표시한다.
  if (year > 9998) return <ErrorBox message="AI 분석은 2000~9998년의 기간을 선택해 주세요." />;
  // 범위가 바뀌면 컴포넌트를 새로 소유하여 이전 결과·진행 요청을 남기지 않는다.
  return <><Choices value={kind} values={[{ value: "MONTHLY", label: "월별 분석" }, { value: "YEARLY", label: "연간 분석" }]} onChange={setKind} />
    <Choices value={locale} label="분석 언어" values={[{ value: "ko", label: "한국어" }, { value: "ja", label: "日本語" }, { value: "en", label: "English" }]} onChange={setLocale} />
    <AnalysisBody key={`${kind}:${year}:${month}:${locale}`} book={book} p={kind === "MONTHLY" ? { periodType: kind, year, month } : { periodType: kind, year }} locale={locale} />
  </>;
}

/** 선택 기간의 거래 요약을 읽고 버튼으로 명시 요청된 AI 분석을 표시한다. 다른 기간·통화의 응답은 반영하지 않는다. */
function AnalysisBody({ book, p, locale }: { book: AccountBook; p: SpendingAnalysisPeriod; locale: "ko" | "ja" | "en" }) {
  const styles = useLedgerStyles();
  const snapshot = useBookQuery([book.id, "analysis-snapshot", p], (s, signal) => s.analysisSnapshot(book.id, p, signal));
  const action = useBookAction();
  const [comment, setComment] = useState(""), [result, setResult] = useState<SpendingAnalysisResponse | null>(null);

  // 결과를 가진 상태에서 거래 요약이 바뀌면 같은 분석으로 표시하되 갱신이 필요하다고 표시한다.
  const stale = !!(result && snapshot.data && result.snapshotFingerprint !== snapshot.data.snapshotFingerprint);
  return <Card title={`${p.year}년 ${p.month ? `${p.month}월` : "전체"} AI 분석`}>
    <Text style={styles.hint}>분석 버튼을 눌러야 거래 데이터가 서버의 AI 분석 경로로 전달돼요. 결과는 소비 점검을 돕는 참고 정보예요.</Text>
    <ErrorBox error={snapshot.error} onRetry={() => { void snapshot.refetch(); }} />
    {snapshot.data && <Text style={styles.text}>지출 {formatLedgerAmount(snapshot.data.totalExpense, book)} · {snapshot.data.transactionCount}건</Text>}
    <Field label="상황 설명·재분석 의견 (선택)" value={comment} onChange={setComment} multiline maxLength={2000} disabled={action.busy} />
    <Button label={action.busy ? "분석 중…" : result ? "의견을 반영해 다시 분석" : "AI 지출 분석 시작"} disabled={action.busy || !snapshot.data?.transactionCount} onPress={() => {
      void action.run(async (s, signal) => {
        const response = await s.analyzeSpending(book.id, { ...p, locale, comment: comment.trim() || undefined }, signal);
        if (!response || !Array.isArray(response.findings) || response.currencyCode !== book.currencyCode
          || !matchesAnalysisPeriod(response, p, book.id)) throw new Error("분석 결과의 기간이나 거래 범위가 맞지 않아요. 다시 조회해 주세요.");
        return response;
      }, setResult, 180_000);
    }} />
    {action.busy && <Button label="분석 취소" secondary onPress={action.cancel} />}<ErrorBox message={action.error} />
    {result && <AnalysisResult book={book} result={result} stale={stale} />}
  </Card>;
}

/** 현재 또는 저장된 분석 결과를 읽고 근거 거래와 상세를 단계적으로 연다. stale이면 거래 변경 안내를 먼저 표시한다. */
function AnalysisResult({ book, result, stale = false }: {
  book: AccountBook; result: SpendingAnalysisResponse | SavedSpendingAnalysis; stale?: boolean;
}) {
  const styles = useLedgerStyles();
  const [evidence, setEvidence] = useState<AccountBookTransaction[] | null>(null);
  const [transaction, setTransaction] = useState<AccountBookTransaction | null>(null);
  // 분석 결과와 별도로 근거 목록·선택 거래를 소유해 상세 화면을 닫아도 선택 목록은 유지한다.
  return <>
    <Text style={styles.title}>분석 결과</Text>
    {stale && <Text accessibilityRole="alert" style={styles.errorText}>거래가 변경됐어요. 현재 데이터로 다시 분석해 주세요.</Text>}
    <Text style={styles.hint}>{result.periodStart} ~ {inclusiveAnalysisEnd(result.periodEndExclusive)} · 생성 {result.generatedAt}</Text>
    <Text style={styles.text}>{result.summary}</Text>
    <Text style={styles.hint}>분석 범위 {result.coverage.analyzedTransactionCount}/{result.coverage.totalTransactionCount}건{result.coverage.isPartial ? " · 일부 내역 분석" : ""}{result.coverage.reason ? " · " + result.coverage.reason : ""}</Text>
    {result.contextComment && <Text style={styles.text}>반영한 의견: {result.contextComment}</Text>}
    {result.findings.map(finding => <Card key={finding.id} title={finding.title}><Text style={styles.text}>{finding.reason}</Text><Text style={styles.text}>제안: {finding.action}</Text>
      {finding.contextQuestion && <Text style={styles.hint}>추가 확인: {finding.contextQuestion}</Text>}{finding.uncertainty && <Text style={styles.hint}>불확실한 점: {finding.uncertainty}</Text>}
      <Text style={styles.text}>관련 지출 {formatLedgerAmount(finding.evidenceAmount, { currencyCode: result.currencyCode, currencyDecimalPlaces: result.decimalPlaces })}</Text>
      <Button label={`근거 거래 ${finding.evidenceTransactions.length}건 보기`} secondary onPress={() => setEvidence(finding.evidenceTransactions)} /></Card>)}
    {evidence && <Sheet title="분석 근거 거래" onClose={() => setEvidence(null)}>{evidence.map(tx => <Card key={tx.id} title={tx.title}><Text style={styles.text}>{tx.transactionDate} · {formatLedgerAmount(tx.amount, book)}</Text><Button label="거래 상세 보기" secondary onPress={() => setTransaction(tx)} /></Card>)}</Sheet>}
    {transaction && <Sheet title="거래 상세" onClose={() => setTransaction(null)}><TransactionDetails transaction={transaction} currency={book} /></Sheet>}
  </>;
}


const analysisKindLabels = { MONTHLY: "월별", YEARLY: "연간", QUARTERLY: "분기", HALF_YEARLY: "반기", CUSTOM: "지정 기간" };

/** 가계부별 저장 분석 이력을 페이징한다. 행을 선택한 경우에만 별도 상세 조회를 연다. */
export function SpendingAnalysisHistory({ book }: { book: AccountBook }) {
  const styles = useLedgerStyles();
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<SpendingAnalysisHistoryItem | null>(null);
  const history = useBookQuery([book.id, "analysis-history", page], (s, signal) => s.analysisHistory(book.id, page, signal));

  // 먼저 목록의 조회·오류·빈 상태를 분리하고 필요할 때만 선택 항목의 상세를 읽는다.
  const data = history.data;
  return <>
    <ErrorBox error={history.error} onRetry={() => { void history.refetch(); }} />{history.isLoading && <Loading />}
    {data?.items.length === 0 && <Card><Text style={styles.hint}>저장된 분석 이력이 없어요.</Text></Card>}
    {data?.items.map(item => <Card key={item.analysisId} title={analysisKindLabels[item.periodType] ?? "지출 분석"}>
      <Text style={styles.text}>{item.periodStart} ~ {inclusiveAnalysisEnd(item.periodEndExclusive)}</Text>
      <Text style={styles.hint}>생성 {new Date(item.generatedAt).toLocaleString("ko-KR")} · 지출 {formatLedgerAmount(item.totalExpense, { currencyCode: item.currencyCode })}</Text>
      <Text style={styles.text} numberOfLines={3}>{item.summary}</Text>
      <Button label="저장된 분석 보기" secondary onPress={() => setSelected(item)} />
    </Card>)}
    {data && <Pagination page={page} pageCount={Math.ceil(data.total / data.size)} totalCount={data.total} loading={history.isFetching} onPageChange={setPage} />}
    {selected && <Sheet title="저장된 분석" onClose={() => setSelected(null)}><SavedAnalysisDetail book={book} item={selected} /></Sheet>}
  </>;
}

/** 목록에 있던 분석 ID의 상세를 조회한다. 기간·통화·지출 항목이 같은 가계부 범위인지 확인한 뒤 표시한다. */
function SavedAnalysisDetail({ book, item }: { book: AccountBook; item: SpendingAnalysisHistoryItem }) {
  const result = useBookQuery([book.id, "saved-analysis", item.analysisId], async (s, signal) => {
    const response = await s.savedAnalysis(book.id, item.analysisId, signal);

    // 요약의 식별자와 기간부터 검증하고 근거 배열의 형식을 확인한 후 거래 소유 범위를 검사한다.
    if (
      !response ||
      response.analysisId !== item.analysisId ||
      response.periodType !== item.periodType ||
      response.periodStart !== item.periodStart ||
      response.periodEndExclusive !== item.periodEndExclusive ||
      response.currencyCode !== item.currencyCode ||
      !response.coverage ||
      !Array.isArray(response.findings) ||
      response.findings.some(finding =>
        !Array.isArray(finding.evidenceTransactions) ||
        finding.evidenceTransactions.some(tx => tx.accountBookId !== book.id || tx.type !== "EXPENSE")
      )
    ) {
      throw new Error("저장된 분석의 기간이나 거래 범위를 확인할 수 없어요.");
    }
    return response;
  });
  return <>
    <ErrorBox error={result.error} onRetry={() => { void result.refetch(); }} />{result.isLoading && <Loading />}
    {result.data && <AnalysisResult book={book} result={result.data} />}
  </>;
}
