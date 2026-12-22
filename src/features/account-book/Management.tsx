import { useState } from "react";
import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import { useBookAction, useBookQuery, confirmBookAction } from "./hooks";
import { overlapsMonth, periodBounds, type LedgerPeriod } from "./ledgerPeriod";
import { formatLedgerAmount, moneyInput, period, requiredText } from "./model";
import type { AccountBook, AccountBookFixedCost, AccountBookFixedCostRequest } from "./types";
import { Button, Card, Choices, ErrorBox, Field, Loading, Sheet, useLedgerStyles } from "./ui";

type Props = { book: AccountBook; year: number; month: number };

/** 월별 지출 목표의 현황을 표시하고, 월을 선택한 경우에만 그 달의 목표를 저장하거나 삭제한다. */
export function Goals({ book, selected }: { book: AccountBook; selected: LedgerPeriod }) {
  const styles = useLedgerStyles();
  const p = selected.kind === "month" ? { year: selected.year, month: selected.month } : null;
  const bounds = periodBounds(selected);
  // 목표 편집의 조회를 한 달로 고정한다. 다개월 화면은 별도로 읽은 목표 목록을 기간에 맞춰 보여 준다.
  const goal = useBookQuery([book.id, "goal", p], (s, signal) => s.goal(book.id, p!, signal), !!p);
  const list = useBookQuery([book.id, "goals"], (s, signal) => s.goals(book.id, signal));
  const [value, setValue] = useState(""); const [error, setError] = useState<string | null>(null);
  const action = useBookAction();
  const goals = list.data?.filter(item => !!p || overlapsMonth(bounds, item.year, item.month));
  return <Card title="월별 지출 목표">{p ? <><ErrorBox error={goal.error} onRetry={() => { void goal.refetch(); }} />{goal.isLoading && <Loading />}
    {goal.data && <><Text style={styles.amount}>{formatLedgerAmount(goal.data.goalAmount, book)}</Text><Text style={styles.text}>지출 {formatLedgerAmount(goal.data.expenseAmount, book)} · 잔여 {formatLedgerAmount(goal.data.remainingAmount, book)}</Text>
      <Text style={styles.hint}>{goal.data.goalAmount === null ? "설정된 목표가 없어요." : `${goal.data.usageRate}% 사용${goal.data.exceeded ? " · 목표 초과" : ""}`}</Text></>}
    <Field label={`${p.year}년 ${p.month}월 목표 금액`} value={value} onChange={setValue} numeric maxLength={29} />
    <ErrorBox message={error ?? action.error} />
    <Button label="목표 저장" disabled={action.busy} onPress={() => { try { const amount = moneyInput(value); void action.run((s, signal) => s.saveGoal(book.id, { ...p, goalAmount: amount }, signal), () => setValue("")); } catch (e) { setError((e as Error).message); } }} />
    <Button label="이번 달 목표 삭제" secondary disabled={action.busy || goal.data?.goalAmount == null} onPress={() => confirmBookAction("목표 삭제", `${p.year}년 ${p.month}월 목표를 삭제할까요? 거래 내역은 유지돼요.`, () => { void action.run((s, signal) => s.deleteGoal(book.id, p, signal)); })} />
  </> : <Text style={styles.hint}>목표를 설정하려면 월별 보기를 선택해 주세요.</Text>}
    <Text style={styles.title}>설정한 목표</Text><ErrorBox error={list.error} onRetry={() => { void list.refetch(); }} />
    {goals?.length === 0 && <Text style={styles.hint}>설정한 목표가 없어요.</Text>}
    {goals?.map(item => <Text key={item.id} style={styles.hint}>{item.year}-{String(item.month).padStart(2, "0")} · 목표 {formatLedgerAmount(item.goalAmount, book)} / 지출 {formatLedgerAmount(item.expenseAmount, book)} ({item.usageRate}%)</Text>)}
  </Card>;
}

/** 고정비 규칙을 관리한다. 거래 생성 예상과 실제 생성은 선택한 월에 대해 별도로 요청한다. */
export function FixedCosts({ book, selected }: { book: AccountBook; selected: LedgerPeriod }) {
  const styles = useLedgerStyles();
  const costs = useBookQuery([book.id, "fixed"], (s, signal) => s.fixedCosts(book.id, signal));
  const start = periodBounds(selected).start;
  const year = Number(start.slice(0, 4)), month = Number(start.slice(5, 7));
  // 생성 예정 건수는 조회한 월에만 적용한다. 다른 기간의 화면에서는 배치 요청을 열지 않는다.
  const targets = useBookQuery([book.id, "generation", year, month], (s, signal) => s.generationTargets(book.id, { year, month }, signal), selected.kind === "month");
  const [editing, setEditing] = useState<AccountBookFixedCost | "new" | null>(null), [message, setMessage] = useState("");
  const action = useBookAction();
  return <><Card title="고정비"><Button label="고정비 추가" onPress={() => setEditing("new")} /><ErrorBox error={costs.error} onRetry={() => { void costs.refetch(); }} />{costs.isLoading && <Loading />}
    {costs.data?.length === 0 && <Text style={styles.hint}>등록된 고정비가 없어요.</Text>}
    {costs.data?.map(cost => <Card key={cost.id} title={cost.title}><Text style={styles.amount}>{formatLedgerAmount(cost.amount, book)}</Text>
      <Text style={styles.text}>{cost.storeName || "상점 없음"} · {cost.category} · 매월 {cost.paymentDay}일 · {cost.active ? "활성" : "중지"}</Text>
      <Text style={styles.hint}>{cost.startYear}-{cost.startMonth}부터 {cost.endYear ? `${cost.endYear}-${cost.endMonth}까지` : "계속"}</Text>{cost.memo && <Text style={styles.text}>{cost.memo}</Text>}
      <Button label={`${cost.title} 수정`} secondary disabled={action.busy} onPress={() => setEditing(cost)} />
      <Button label={cost.active ? "자동 생성 중지" : "자동 생성 활성화"} secondary disabled={action.busy} onPress={() => { void action.run((s, signal) => s.activateFixedCost(book.id, cost.id, !cost.active, signal)); }} />
      <Button label="고정비 삭제" secondary disabled={action.busy} onPress={() => confirmBookAction("고정비 삭제", "고정비를 삭제할까요? 이미 생성된 거래는 유지돼요.", () => { void action.run((s, signal) => s.deleteFixedCost(book.id, cost.id, signal)); })} />
    </Card>)}<ErrorBox message={action.error} /></Card>
    {selected.kind === "month" ? <Card title={`${year}년 ${month}월 생성 예정`}><ErrorBox error={targets.error} onRetry={() => { void targets.refetch(); }} />{targets.isLoading && <Loading />}
      {targets.data?.targets.map(item => <Text key={item.fixedCostId} style={styles.text}>{item.transactionDate} · {item.title} · {formatLedgerAmount(item.amount, book)}</Text>)}
      {targets.data?.count === 0 && <Text style={styles.hint}>새로 생성할 거래가 없어요.</Text>}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.text}>{message}</Text> : null}
      <Button label="이번 달 고정비 거래 생성" disabled={action.busy || !targets.data?.count} onPress={() => confirmBookAction("고정비 거래 생성", `${year}년 ${month}월에 아직 생성되지 않은 고정비 ${targets.data?.count ?? 0}건을 등록할까요?`, () => {
        void action.run((s, signal) => s.generateFixedCosts(book.id, { year, month }, signal), result => setMessage(`${result.generatedCount}건을 생성했어요.`));
      })} />
    </Card> : <Text style={styles.hint}>고정비 거래를 생성하려면 월별 보기를 선택해 주세요.</Text>}
    {editing && <FixedCostForm book={book} year={year} month={month} cost={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
  </>;
}

// 고정비 규칙의 기간·결제일·금액을 확인한 뒤 생성 또는 수정하고, 성공한 경우 폼을 닫는다.
function FixedCostForm({ book, cost, year, month, onClose }: Props & { cost?: AccountBookFixedCost; onClose: () => void }) {
  const styles = useLedgerStyles();
  const [title, setTitle] = useState(cost?.title ?? ""), [store, setStore] = useState(cost?.storeName ?? ""), [category, setCategory] = useState(cost?.category ?? ""), [amount, setAmount] = useState(cost ? String(cost.amount) : "");
  const [day, setDay] = useState(String(cost?.paymentDay ?? 1)), [startYear, setStartYear] = useState(String(cost?.startYear ?? year)), [startMonth, setStartMonth] = useState(String(cost?.startMonth ?? month));
  const [endYear, setEndYear] = useState(cost?.endYear ? String(cost.endYear) : ""), [endMonth, setEndMonth] = useState(cost?.endMonth ? String(cost.endMonth) : ""), [memo, setMemo] = useState(cost?.memo ?? "");
  const [error, setError] = useState<string | null>(null); const action = useBookAction();
  const categories = useBookQuery([book.id, "categories"], (s, signal) => s.categories(book.id, signal));
  const save = () => {
    try {
      // 먼저 월의 범위와 순서를 결정한다. 종료 월이 모두 비어 있으면 계속되는 규칙으로 보낸다.
      const start = period(startYear, startMonth), end = endYear || endMonth ? period(endYear, endMonth) : null;
      if (!/^\d{1,2}$/.test(day)
        || Number(day) < 1
        || Number(day) > 31) throw new Error("결제일은 1~31일로 입력해 주세요.");
      if (end && end.year * 12 + end.month < start.year * 12 + start.month) throw new Error("종료 월은 시작 월보다 빠를 수 없어요.");

      // 입력한 결제일을 그대로 보존해 해당 달에 없는 날짜는 서버가 정한 월말 규칙을 적용하게 한다.
      const body: AccountBookFixedCostRequest = {
        title: requiredText(title, "제목"), storeName: store.trim() || null, category: requiredText(category, "분류", 50), amount: moneyInput(amount), paymentDay: Number(day),
        startYear: start.year, startMonth: start.month, endYear: end?.year ?? null, endMonth: end?.month ?? null, memo: memo.trim() || null
      };
      void action.run((s, signal) => cost ? s.updateFixedCost(book.id, cost.id, body, signal) : s.createFixedCost(book.id, body, signal), onClose);
    } catch (e) { setError((e as Error).message); }
  };
  return <Sheet title={cost ? "고정비 수정" : "고정비 추가"} onClose={onClose} busy={action.busy}>
    <Field label="제목" value={title} onChange={setTitle} maxLength={100} /><Field label={`금액 (${book.currencyCode})`} value={amount} onChange={setAmount} numeric maxLength={29} />
    <Field label="상점" value={store} onChange={setStore} maxLength={100} /><Choices label="분류" value={category} values={(categories.data ?? []).filter(c => c.active).map(c => ({ value: c.name, label: c.name }))} onChange={setCategory} />
    <Field label="분류 직접 입력" value={category} onChange={setCategory} maxLength={50} /><Field label="매월 결제일 (1~31)" value={day} onChange={setDay} numeric maxLength={2} />
    <Text style={styles.hint}>해당 월에 없는 결제일은 서버의 월말 규칙을 따라요.</Text>
    <Field label="시작 연도" value={startYear} onChange={setStartYear} numeric maxLength={4} /><Field label="시작 월" value={startMonth} onChange={setStartMonth} numeric maxLength={2} />
    <Field label="종료 연도 (계속이면 비워두기)" value={endYear} onChange={setEndYear} numeric maxLength={4} /><Field label="종료 월" value={endMonth} onChange={setEndMonth} numeric maxLength={2} />
    <Field label="메모" value={memo} onChange={setMemo} multiline /><ErrorBox message={error ?? action.error} /><Button label="저장" disabled={action.busy} onPress={save} />
  </Sheet>;
}

/** 현재 장부의 참여자를 표시한다. 소유자에게만 초대·내보내기 권한의 화면을 열고, 멤버 전용 화면에는 퇴장 동작을 숨긴다. */
export function Sharing({ book, membersOnly = false }: { book: AccountBook; membersOnly?: boolean }) {
  const styles = useLedgerStyles();
  const router = useRouter();
  const owner = book.myRole === "OWNER";
  const members = useBookQuery([book.id, "members"], (s, signal) => s.members(book.id, signal));
  // 초대 목록은 소유자 화면에서만 불러온다. 참여자 정보는 장부 참여 권한의 범위에서 조회한다.
  const invitations = useBookQuery([book.id, "sent"], (s, signal) => s.invitations(book.id, signal), owner);
  const [publicId, setPublicId] = useState(""), [error, setError] = useState<string | null>(null); const action = useBookAction();
  const exit = () => router.replace("/ledger");
  return <Card title="공유와 멤버"><ErrorBox error={members.error} onRetry={() => { void members.refetch(); }} />{members.isLoading && <Loading />}
    {members.data?.map(member => <Card key={member.id}><Text style={styles.text}>{member.username ?? member.publicId} · {member.role === "OWNER" ? "소유자" : "멤버"}</Text><Text selectable style={styles.hint}>{member.publicId}</Text>
      {owner && member.role !== "OWNER" && <Button label="멤버 내보내기" secondary disabled={action.busy} onPress={() => confirmBookAction("멤버 내보내기", "이 멤버의 가계부 접근을 해제할까요?", () => { void action.run((s, signal) => s.removeMember(book.id, member.userId, signal)); })} />}</Card>)}
    {owner && <><Field label="초대할 사용자의 공개 ID" value={publicId} onChange={setPublicId} maxLength={100} />
      <Button label="공유 초대 보내기" disabled={action.busy} onPress={() => { try { const id = requiredText(publicId, "공개 ID"); void action.run((s, signal) => s.invite(book.id, id, signal), () => setPublicId("")); } catch (e) { setError((e as Error).message); } }} />
      <Text style={styles.title}>대기 중인 초대</Text><ErrorBox error={invitations.error} onRetry={() => { void invitations.refetch(); }} />
      {invitations.data?.map(invite => <View key={invite.id} style={styles.card}><Text style={styles.text}>{invite.inviteeUsername ?? invite.inviteePublicId} · {invite.status}</Text>
        <Button label="초대 취소" secondary disabled={action.busy} onPress={() => confirmBookAction("초대 취소", "대기 중인 초대를 취소할까요?", () => { void action.run((s, signal) => s.cancelInvitation(book.id, invite.id, signal)); })} /></View>)}
    </>}
    <ErrorBox message={error ?? action.error} />
    {!membersOnly && book.myRole === "MEMBER" && <Button label="공유 가계부 나가기" secondary disabled={action.busy} onPress={() => confirmBookAction("공유 가계부 나가기", "다시 초대받기 전까지 이 가계부를 볼 수 없어요. 나갈까요?", () => { void action.run((s, signal) => s.leave(book.id, signal), exit); })} />}
    {!membersOnly && owner && <Button label="가계부 삭제" secondary disabled={action.busy} onPress={() => confirmBookAction("가계부 삭제", "이 가계부를 삭제하면 멤버도 접근할 수 없어요. 삭제할까요?", () => { void action.run((s, signal) => s.deleteBook(book.id, signal), exit); })} />}
  </Card>;
}
