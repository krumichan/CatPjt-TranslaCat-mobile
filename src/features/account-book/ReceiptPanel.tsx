import { useEffect, useRef, useState } from "react";
import { Alert, Image, Text, View } from "react-native";
import * as Crypto from "expo-crypto";
import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { useBookAction, confirmBookAction } from "./hooks";
import type { AccountBook, ReceiptAnalysisMode } from "./types";
import { pickReceipts, receiptForm, type ReceiptPhoto } from "./native-receipts";
import { createReceiptReview, createManualReceiptReview } from "./receipt-review/creation";
import { buildReceiptBatch, getOrCreateReceiptBatchAttempt } from "./receipt-review/batch";
import { validateReceiptForRegistration } from "./receipt-review/validation";
import type { ReceiptBatchAttempt, ReceiptReviewItem } from "./receipt-review/types";
import { receiptAttemptMemory, type SavedReceiptAttempt } from "./receipt-attempt-store";
import { bookError, formatLedgerAmount } from "./model";
import { receiptMessage } from "./receipt-messages";
import { ReceiptEditor } from "./ReceiptEditor";
import { ReceiptRegionPicker } from "./ReceiptRegionPicker";
import { TransactionList } from "./Transactions";
import { Button, Card, Choices, ErrorBox, Sheet, useLedgerStyles } from "./ui";

type QueueItem = { photo: ReceiptPhoto; revision: number; status: "queued" | "analyzing" | "success" | "failure"; error?: string };
type Attempt = SavedReceiptAttempt;

/** 장부의 영수증 사진 분석과 검토·일괄 등록을 연결한다. 등록 결과가 불확실하면 같은 계정과 장부에서 원래 요청과 키를 보존한다. */
export function ReceiptPanel({ book, active }: { book: AccountBook; active: boolean }) {
  const styles = useLedgerStyles();
  const auth = useAuth();
  const sessionKey = auth.sessionKey!;
  const registerSessionRelease = auth.registerSessionRelease;
  const [queue, setQueue] = useState<QueueItem[]>([]), [items, setItems] = useState<ReceiptReviewItem[]>([]), [mode, setMode] = useState<ReceiptAnalysisMode>("VISION_ONLY");
  const [editing, setEditing] = useState<ReceiptReviewItem | null>(null), [manual, setManual] = useState<QueueItem | null>(null), [history, setHistory] = useState(false);
  const [error, setError] = useState<string | null>(null), [message, setMessage] = useState(""), [warnings, setWarnings] = useState<string[]>([]), [attempt, setAttemptState] = useState<Attempt | null>(() => receiptAttemptMemory.read(sessionKey, book.id));
  // 화면을 닫았다 리턴해도 동일한 등록 시도를 확인할 수 있도록 세션 메모리와 표시 상태를 같이 갱신한다.
  const setAttempt = (value: Attempt | null) => {
    if (value) receiptAttemptMemory.write(sessionKey, book.id, value); else receiptAttemptMemory.clear(sessionKey, book.id);
    setAttemptState(value);
  };
  const previousAttempt = useRef<ReceiptBatchAttempt | null>(attempt);
  const action = useBookAction(); const alive = useRef(false);
  const cancel = action.cancel;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => registerSessionRelease(async (_token, releasedKey) => { receiptAttemptMemory.clearSession(releasedKey); }), [registerSessionRelease]);
  useEffect(() => { if (!active) cancel(); }, [active, cancel]);
  const locked = action.busy || attempt !== null;
  const add = async (camera: boolean) => {
    if (locked) return;

    try {
      const photos = await pickReceipts(camera);
      if (!alive.current) return;

      setQueue(current => [...current, ...photos.slice(0, Math.max(0, 10 - current.length)).map(photo => ({ photo, revision: 0, status: "queued" as const }))]);
      if (photos.length + queue.length > 10) setError("한 번에 사진 10개까지 선택할 수 있어요.");
    } catch (e) { if (alive.current) { const text = (e as Error).message; setError(text); Alert.alert("사진 선택 확인", text); } }
  };
  // 선택한 사진 또는 대기·실패한 사진만 분석한다. 이 단계에서 장부 거래는 생성하지 않는다.
  const analyze = (onlyId?: string) => {
    const targets = queue.filter(item => onlyId ? item.photo.id === onlyId : item.status === "queued" || item.status === "failure");
    if (locked || !targets.length) return;

    setError(null); setMessage("");
    void action.run(async (s, parentSignal) => {
      let cursor = 0;
      const worker = async () => {
        while (cursor < targets.length && !parentSignal.aborted) {
          const item = targets[cursor++], revision = item.revision + 1;
          const id = item.photo.id;
          if (!alive.current) return;

          setQueue(current => current.map(q => q.photo.id === id ? { ...q, revision, status: "analyzing", error: undefined } : q));
          // 전체 작업과 사진 한 장의 제한 시간을 묶되, 사진 하나가 실패해도 다른 항목의 분석을 이어 간다.
          const controller = new AbortController();
          const abort = () => controller.abort();
          parentSignal.addEventListener("abort", abort, { once: true });
          const deadline = setTimeout(abort, 180_000);
          try {
            const response = await s.analyzeReceipt(book.id, receiptForm(item.photo, mode), controller.signal);
            if (parentSignal.aborted || !alive.current) return;
            if (!response || !Array.isArray(response.receipts)) throw new Error("영수증 분석 응답을 확인할 수 없어요.");

            // 새 분석이 확인되면 그 사진의 이전 리비전만 바꾼다. 다른 사진의 검토 입력은 보존한다.
            const reviews = createReceiptReview(response, id, revision, item.photo.name, true);
            setItems(current => [...current.filter(row => row.sourceImageId !== id), ...reviews.map(row => ({ ...row, selected: row.reviewStatus !== "EXCLUDED" }))]);
            setWarnings(current => [...new Set([...current, ...(response.warnings ?? [])])]);
            setQueue(current => current.map(q => q.photo.id === id ? { ...q, status: "success" } : q));
          } catch (failure) {
            if (alive.current) setQueue(current => current.map(q => q.photo.id === id ? { ...q, status: "failure", error: controller.signal.aborted ? "분석이 취소되거나 시간이 초과됐어요. 다시 시도할 수 있어요." : bookError(failure) } : q));
          } finally { clearTimeout(deadline); parentSignal.removeEventListener("abort", abort); }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, targets.length) }, worker));
    }, () => setMessage("분석을 마쳤어요. 각 영수증을 원본과 비교하고 검토해 주세요."), 720_000);
  };
  // 명시적 동의를 받은 거래만 등록한다. 재확인에서는 편집된 화면 대신 보관한 요청 본문과 같은 키를 사용한다.
  const register = (retry = false) => {
    if (action.busy) return;

    try {
      const request = retry && attempt ? attempt.request : buildReceiptBatch(items);
      if (!request.receipts.length || request.receipts.length > 30) throw new Error("한 번에 영수증 1~30개를 등록할 수 있어요.");

      const key = retry && attempt ? attempt : { ...getOrCreateReceiptBatchAttempt(previousAttempt.current, request, () => "receipt-" + Crypto.randomUUID()), request };
      previousAttempt.current = key;
      confirmBookAction("영수증 등록", `선택한 ${request.receipts.length}건을 가계부에 저장할까요?${retry ? " 이전과 동일한 요청·키로 확인해요." : ""}`, () => {
        setAttempt(key); setError(null);
        void action.run(async (s, signal) => {
          try { return await s.registerReceipts(book.id, key.request, key.idempotencyKey, signal); }
          catch (failure) {
            // 명확한 입력/권한 거절만 편집으로 돌린다. 통신 불명은 payload와 key를 고정해 중복 저장을 막는다.
            if (failure instanceof ApiError
              && [400, 403, 404, 413, 422].includes(failure.status)
              && alive.current) setAttempt(null);
            throw failure;
          }
        }, saved => {
          // 접수가 확인된 항목만 검토 목록에서 제거하고 이후 등록의 요청 상태를 초기화한다.
          const ids = new Set(key.request.receipts.map(receipt => receipt.receiptId));
          setItems(current => current.filter(row => !ids.has(row.registrationReceiptId)));
          setAttempt(null); previousAttempt.current = null; setMessage(`${saved.length}건을 저장했어요.`);
        });
      });
    } catch { const text = "선택한 영수증의 필수 정보·원본·현재 환율 견적·검토 완료 여부를 확인해 주세요. 한 번에 1~30건을 등록할 수 있어요."; setError(text); Alert.alert("영수증 검토 필요", text); }
  };
  const selected = items.filter(item => item.selected);
  const blocked = selected.filter(item => !validateReceiptForRegistration(item).registrable);
  return <>
    <Card title="영수증으로 등록"><Text style={styles.text}>사진 한 장의 여러 영수증도 각각 검토할 수 있어요. 분석만으로 거래가 저장되지는 않아요.</Text>
      <Text style={styles.hint}>분석할 사진은 서버로 전송돼요. 불필요한 개인정보는 가리고, JPG·PNG·WEBP 사진을 각 5MiB 이하로 선택해 주세요.</Text>
      <View style={styles.row}><Button label="사진 선택" disabled={locked} onPress={() => { void add(false); }} /><Button label="영수증 촬영" secondary disabled={locked} onPress={() => { void add(true); }} /></View>
      <Choices label="분석 방식" value={mode} values={[{ value: "VISION_ONLY", label: "사진 AI" }, { value: "VISION_FIRST", label: "사진 AI 우선" }, { value: "OCR_WITH_AI", label: "문자 인식 + AI" }, { value: "OCR_ONLY", label: "문자 인식만" }]} onChange={setMode} disabled={locked} />
      {queue.map(item => <Card key={item.photo.id}><Image source={{ uri: item.photo.uri }} style={{ height: 160, width: "100%" }} resizeMode="contain" accessibilityLabel="영수증 사진" />
        <Text style={styles.text}>사진 {queue.indexOf(item) + 1} · {({ queued: "분석 대기", analyzing: "분석 중", success: "분석 완료", failure: "재시도 가능" })[item.status]} · {(item.photo.size / 1024).toFixed(0)}KiB</Text>
        <ErrorBox message={item.error} />
        <Button label={item.status === "success" ? "이 사진 다시 분석" : "이 사진 분석"} secondary disabled={locked} onPress={() => {
          if (item.status === "success") confirmBookAction("다시 분석", "이 사진의 기존 검토·수정 내용이 새 분석 결과로 바뀌어요. 계속할까요?", () => analyze(item.photo.id)); else analyze(item.photo.id);
        }} />
        <Button label="빠진 영수증 직접 추가" secondary disabled={locked} onPress={() => setManual(item)} />
        <Button label="사진·검토 항목 제거" secondary disabled={locked} onPress={() => { setQueue(current => current.filter(q => q.photo.id !== item.photo.id)); setItems(current => current.filter(row => row.sourceImageId !== item.photo.id)); }} />
      </Card>)}
      <Button label={action.busy ? "처리 중…" : "대기·실패 사진 분석"} disabled={locked || !queue.some(q => q.status === "queued" || q.status === "failure")} onPress={() => analyze()} />
      {action.busy && !attempt && <Button label="분석 취소" secondary onPress={action.cancel} />}
      <ErrorBox message={error ?? action.error} />{message && <Text accessibilityLiveRegion="polite" style={styles.text}>{message}</Text>}
      {warnings.map((warning, i) => <Text key={i} style={styles.hint}>확인 사항: {receiptMessage(warning)}</Text>)}
    </Card>
    <Card title={`영수증 검토 ${items.length}건`}>
      <Text style={styles.text}>선택 {selected.length}건 · 추가 확인 필요 {blocked.length}건</Text>
      <Button label="등록 가능한 항목만 선택" secondary disabled={locked} onPress={() => setItems(current => current.map(item => ({ ...item, selected: validateReceiptForRegistration(item).registrable })))} />
      {items.map(item => <Card key={item.clientId} title={item.title || "제목 확인 필요"}>
        <Text style={styles.text}>{item.storeName || "상점 확인 필요"}{item.branchName ? " · " + item.branchName : ""} · {item.transactionDate || "날짜 확인 필요"}</Text>
        <Text style={styles.amount}>{formatLedgerAmount(item.originalAmount, { currencyCode: item.originalCurrencyCode })}</Text><Text style={styles.hint}>환산 {formatLedgerAmount(item.conversion.convertedAmount, book)} · {validateReceiptForRegistration(item).registrable ? "등록 가능" : "검토 필요"}</Text>
        <Button label={item.selected ? "선택 해제" : "등록할 항목으로 선택"} secondary disabled={locked} onPress={() => setItems(current => current.map(row => row.clientId === item.clientId ? { ...row, selected: !row.selected } : row))} />
        <Button label="원본 비교·수정·검토" disabled={locked} onPress={() => setEditing(item)} />
      </Card>)}
      {attempt && <ErrorBox message="이전 등록 결과가 아직 확정되지 않았어요. 같은 요청으로 다시 확인하거나 거래 내역을 확인해 주세요. 중복 방지를 위해 편집을 잠시 막았어요." />}
      <Button label={attempt ? "같은 요청으로 등록 결과 확인" : `선택한 ${selected.length}건 등록`} disabled={action.busy || (!attempt && (!selected.length || blocked.length > 0))} onPress={() => register(!!attempt)} />
      <Button label="저장된 거래 내역 확인" secondary onPress={() => setHistory(true)} />
    </Card>
    {editing && queue.find(q => q.photo.id === editing.sourceImageId) && <ReceiptEditor key={editing.clientId} book={book} item={editing} photo={queue.find(q => q.photo.id === editing.sourceImageId)!.photo} onClose={() => setEditing(null)} onApply={draft => {
      setItems(current => current.map(row => row.clientId === draft.clientId && row.draftRevision === editing.draftRevision ? draft : row)); setEditing(null);
    }} />}
    {manual && <ReceiptRegionPicker photo={manual.photo} onClose={() => setManual(null)} onSelect={box => {
      const row = createManualReceiptReview(manual.photo.id, Math.max(1, manual.revision), manual.photo.name, box, book.currencyCode, "manual-" + Crypto.randomUUID());
      setItems(current => [...current, row]); setEditing(row); setManual(null);
    }} />}
    {history && <Sheet title="저장된 거래 내역" onClose={() => setHistory(false)}><TransactionList book={book} readOnly /></Sheet>}
  </>;
}
