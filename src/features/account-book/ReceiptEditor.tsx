import { useState } from "react";
import { Image, Text } from "react-native";
import type { AccountBook, ReceiptPaymentType } from "./types";
import type { ReceiptEditableField, ReceiptReviewItem } from "./receipt-review/types";
import { editReceiptPayment, editReceiptReview, completeReceiptReview, omitReceiptBranch } from "./receipt-review/editing";
import { applyReceiptConversion, receiptSourceKey } from "./receipt-review/conversion";
import { toReceiptCandidate } from "./receipt-review/batch";
import { hasValidReceiptFields, validateReceiptForRegistration } from "./receipt-review/validation";
import { useBookAction, useBookQuery } from "./hooks";
import { formatLedgerAmount } from "./model";
import { receiptMessage, roundingLabel } from "./receipt-messages";
import { ReceiptRegionPicker } from "./ReceiptRegionPicker";
import type { ReceiptPhoto } from "./native-receipts";
import { Button, Card, Choices, DateField, ErrorBox, Field, Sheet, useLedgerStyles } from "./ui";

const payments: { value: ReceiptPaymentType; label: string }[] = [{ value: "CASH", label: "현금" }, { value: "CREDIT_CARD", label: "신용카드" }, { value: "DEBIT_CARD", label: "체크카드" },
{ value: "LOYALTY_POINTS", label: "포인트" }, { value: "ELECTRONIC_MONEY", label: "전자화폐" }, { value: "GIFT_CARD", label: "기프트카드" }, { value: "VOUCHER", label: "상품권" }, { value: "OTHER_PAID", label: "기타 결제" }, { value: "UNKNOWN", label: "미확인" }];

/** 영수증 원본과 별도의 검토 초안을 연다. 최신 환율·검토 승인이 필요한 항목을 확인한 뒤 유효한 초안만 부모에 적용한다. */
export function ReceiptEditor({ book, item, photo, onClose, onApply }: { book: AccountBook; item: ReceiptReviewItem; photo: ReceiptPhoto; onClose: () => void; onApply: (item: ReceiptReviewItem) => void }) {
  const styles = useLedgerStyles();
  const [draft, setDraft] = useState(item), [region, setRegion] = useState(false), [error, setError] = useState<string | null>(null);
  const action = useBookAction();
  const currencies = useBookQuery(["currencies"], (s, signal) => s.currencies(signal));
  const originalCurrency = currencies.data?.find(currency => currency.code === draft.originalCurrencyCode);
  const categories = useBookQuery([book.id, "categories"], (s, signal) => s.categories(book.id, signal));
  const edit = (field: ReceiptEditableField, value: string) => setDraft(current => ({ ...editReceiptReview(current, field, value), draftRevision: current.draftRevision + 1 }));
  // 현재 초안의 내용과 등록 가능 여부를 매번 함께 검사해 수정 전 승인 상태를 사용하지 않는다.
  const validation = validateReceiptForRegistration(draft);
  const labels: Record<string, string> = { title: "제목", categoryName: "분류", storeName: "상점", branchName: "지점", memo: "메모", purchaseTotal: "구매 총액", paymentBreakdown: "결제 내역", originalAmount: "반영액·결제 사실", originalCurrencyCode: "통화", transactionDate: "날짜", transactionTime: "시각", source: "원본 영역", conversion: "현재 환율 견적", review: "검토 완료 확인" };
  return <Sheet title="영수증 검토·수정" onClose={onClose} busy={action.busy}>
    <Image source={{ uri: photo.uri }} style={{ height: 260, width: "100%" }} resizeMode="contain" accessibilityLabel="선택한 영수증 원본" />
    <Button label="원본 영역 지정" secondary disabled={action.busy} onPress={() => setRegion(true)} />
    <Text style={styles.hint}>{draft.sourceRegion ? "원본 영역 지정됨" : "원본 영역을 확인해 주세요."} · 분석 신뢰도 {draft.confidence === null ? "미확인" : `${Math.round(draft.confidence * 100)}%`}</Text>
    <Field label="제목" value={draft.title} onChange={v => edit("title", v)} maxLength={100} disabled={action.busy} />
    <Field label="상점" value={draft.storeName ?? ""} onChange={v => edit("storeName", v)} maxLength={100} disabled={action.busy} />
    <Field label="지점" value={draft.branchName ?? ""} onChange={v => edit("branchName", v)} maxLength={100} disabled={action.busy} />
    <Button label="지점 정보 없이 등록" secondary disabled={action.busy} onPress={() => setDraft(current => ({ ...omitReceiptBranch(current), draftRevision: current.draftRevision + 1 }))} />
    <Choices label="기존 분류" value={draft.categoryName} values={(categories.data ?? []).filter(c => c.active).map(c => ({ value: c.name, label: c.name }))} onChange={v => edit("categoryName", v)} disabled={action.busy} />
    <Field label="분류 직접 입력" value={draft.categoryName} onChange={v => edit("categoryName", v)} maxLength={50} disabled={action.busy} />
    <Field label="구매 총액" value={draft.purchaseTotal} onChange={v => edit("purchaseTotal", v)} numeric maxLength={29} disabled={action.busy} />
    <Choices label="영수증 통화" value={draft.originalCurrencyCode} values={(currencies.data ?? []).map(c => ({ value: c.code, label: c.code }))} onChange={v => edit("originalCurrencyCode", v)} disabled={action.busy} />
    <ErrorBox error={currencies.error} onRetry={() => { void currencies.refetch(); }} />
    <DateField label="거래 날짜" value={draft.transactionDate} onChange={v => edit("transactionDate", v)} />
    <Field label="거래 시각 (HH:mm, 선택)" value={draft.transactionTime ?? ""} onChange={v => edit("transactionTime", v)} maxLength={8} disabled={action.busy} />
    <Card title="결제 사실"><Text style={styles.hint}>포인트·현금·카드·거스름돈을 확인해 주세요. 가계부 반영액은 결제 사실에서 계산돼요.</Text>
      {draft.paymentBreakdown.map((payment, index) => <Card key={index}><Choices value={payment.paymentType} values={payments} onChange={type => setDraft(current => ({ ...editReceiptPayment(current, index, current.paymentBreakdown[index].amount, type), draftRevision: current.draftRevision + 1 }))} disabled={action.busy} />
        <Field label={`결제 ${index + 1} 금액`} value={payment.amount} numeric maxLength={29} disabled={action.busy} onChange={amount => setDraft(current => ({ ...editReceiptPayment(current, index, amount), draftRevision: current.draftRevision + 1 }))} />
        {payment.evidence && <Text style={styles.hint}>근거: {payment.evidence}</Text>}
      </Card>)}
      <Field label="받은 현금 (선택)" value={draft.cashTendered ?? ""} onChange={v => edit("cashTendered", v)} numeric maxLength={29} disabled={action.busy} />
      <Field label="거스름돈 (선택)" value={draft.change ?? ""} onChange={v => edit("change", v)} numeric maxLength={29} disabled={action.busy} />
      <Text style={styles.text}>가계부 원금액: {formatLedgerAmount(draft.originalAmount, { currencyCode: draft.originalCurrencyCode, currencyDecimalPlaces: originalCurrency?.decimalPlaces })}</Text><Text style={styles.hint}>{receiptMessage(draft.amountReason)}</Text>
    </Card>
    <Field label="메모" value={draft.memo ?? ""} onChange={v => edit("memo", v)} multiline disabled={action.busy} />
    <Card title="서버 환산 견적"><Text style={styles.text}>{formatLedgerAmount(draft.conversion.convertedAmount, book)}</Text>
      <Text style={styles.hint}>환율 {draft.conversion.exchangeRate ?? "—"} · 요청일 {draft.conversion.requestedRateDate ?? "—"} / 적용일 {draft.conversion.effectiveRateDate ?? "—"}</Text>
      <Text style={styles.hint}>{draft.conversion.exchangeRateProvider ?? ""} · {roundingLabel(draft.conversion.roundingMode)} · 소수 {draft.conversion.roundingPrecision}자리</Text>
      {draft.conversion.rateDateFallback && <Text style={styles.errorText}>요청일 이전에 공시된 환율이 적용됐어요.</Text>}
      <Button label={action.busy ? "환산 확인 중…" : "현재 내용으로 환산 다시 확인"} disabled={action.busy} onPress={() => {
        if (!hasValidReceiptFields(draft)) { setError("제목·분류·통화·실제 날짜와 결제 사실을 먼저 확인해 주세요."); return; }

        // 서버 견적을 요청하기 직전의 금액·통화·날짜를 식별한다. 늦은 응답은 최신 초안과 다시 대조한다.
        const source = receiptSourceKey(draft);
        void action.run(
          (s, signal) => s.convertReceipt(book.id, toReceiptCandidate(draft), signal),
          conversion => setDraft(current => applyReceiptConversion(current, source, conversion))
        );
      }} />
    </Card>
    {[...new Set([...draft.analysisWarnings, ...draft.conversion.warnings])].map((warning, i) => <Text key={i} style={styles.hint}>확인 사항: {receiptMessage(warning)}</Text>)}
    <Button label="원본과 입력 내용을 검토했어요" secondary disabled={action.busy} onPress={() => setDraft(completeReceiptReview)} />
    {validation.blockingIssues.length > 0 && <Text accessibilityLiveRegion="polite" style={styles.errorText}>확인이 필요한 항목: {[...new Set(validation.blockingIssues.map(issue => labels[issue.field] ?? issue.field))].join(", ")}</Text>}
    <ErrorBox message={error ?? action.error} /><Button label="검토 내용 적용" disabled={action.busy || !validation.registrable} onPress={() => onApply(draft)} />
    {region && <ReceiptRegionPicker photo={photo} onClose={() => setRegion(false)} onSelect={box => { setDraft(current => ({ ...current, sourceRegion: box, draftRevision: current.draftRevision + 1, reviewedRevision: null })); setRegion(false); }} />}
  </Sheet>;
}
