import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { ServiceHeading } from "@/ui/ServiceArt";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { EmptyCard } from "@/ui/components";
import type { AccountBook } from "./types";
import { confirmBookAction, useBookAction, useBookQuery } from "./hooks";
import { requiredText, formatLedgerAmount } from "./model";
import { Sharing } from "./Management";
import { Button, Card, Choices, ErrorBox, Field, LedgerMetrics, LedgerScreen, Loading, SelectField, Sheet, useLedgerStyles } from "./ui";

/** 로그인 복원 뒤 현재 계정의 가계부 목록을 연다. 비로그인 상태에는 로그인 진입점만 표시한다. */
export default function BookListScreen() {
  const auth = useAuth();
  const router = useRouter();
  return <LedgerScreen>
    {auth.status === "restoring" ? <Loading /> : auth.status === "signedIn" && auth.sessionKey ? <BookList key={auth.sessionKey} /> :
      <EmptyCard kind="ledger" title="가계부" description="로그인하면 기존 가계부와 공유 초대를 확인할 수 있어요." onSignIn={() => router.push("/sign-in")} />}
  </LedgerScreen>;
}

// 로그인 세션의 장부와 받은 초대를 조회한다. 검색 결과와 필터에 사용할 전체 분류 목록을 따로 읽는다.
function BookList() {
  const { t } = useAppLanguage();
  const styles = useLedgerStyles();
  const router = useRouter();
  const [keyword, setKeyword] = useState(""), [search, setSearch] = useState(""), [category, setCategory] = useState("");
  const [form, setForm] = useState<AccountBook | "new" | null>(null);
  const [sharing, setSharing] = useState<AccountBook | null>(null);
  const books = useBookQuery(["books", search, category], (s, signal) => s.books({ keyword: search, category }, signal));
  const allBooks = useBookQuery(["books", "", ""], (s, signal) => s.books({}, signal));
  const received = useBookQuery(["invitations"], (s, signal) => s.receivedInvitations(signal));
  const action = useBookAction();

  // 모바일 웹처럼 검색어 입력을 잠깐 모은 뒤 서버 필터에 적용한다.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(keyword.trim()), 300);
    return () => clearTimeout(timer);
  }, [keyword]);

  // 목록을 웹과 같은 그룹 단위로 배치하고 각 그룹의 가계부 카드 순서는 유지한다.
  const groups = new Map<string, AccountBook[]>();
  for (const book of books.data ?? []) {
    const name = book.category?.trim() || "기타";
    const group = groups.get(name) ?? [];
    group.push(book);
    groups.set(name, group);
  }

  // 필터 후보에는 검색 결과가 아닌 전체 장부의 분류를 사용해 필터를 쉽게 해제하거나 변경할 수 있게 한다.
  const categoryOptions = Array.from(new Set((allBooks.data ?? []).map(book => book.category).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, "ko"));
  const openBook = (book: AccountBook) => router.push({ pathname: "/account-books/[bookId]", params: { bookId: String(book.id) } });

  return <>
    <ServiceHeading scene="ledger" title={t("가계부", "家計簿")}
      description={t("수입과 지출을 기록해요.", "収支を記録しましょう。")} />
    <View style={styles.hero}>
      <Button label={t("＋ 가계부 만들기", "＋ 家計簿を作成")} onPress={() => setForm("new")} />
      <Field label={t("가계부 검색", "家計簿を検索")} placeholder={t("가계부 이름 검색", "家計簿名で検索")} value={keyword} onChange={setKeyword} maxLength={100} />
      <SelectField label={t("가계부 그룹", "家計簿グループ")} value={category}
        options={[{ value: "", label: t("전체 그룹", "すべてのグループ") }, ...categoryOptions.map(value => ({ value, label: value }))]} onChange={setCategory} />
      <Text style={[styles.pill, { textAlign: "center" }]}>가계부 {books.data?.length ?? 0}개</Text>
    </View>
    <ErrorBox error={books.error} onRetry={() => { void books.refetch(); }} />
    {books.isLoading && <Loading />}
    {books.data?.length === 0 && <Card><Text style={styles.hint}>{search || category
      ? t("조건에 맞는 가계부가 없어요. 검색어나 그룹을 바꿔보세요.", "該当する家計簿がありません。検索条件を変えてください。")
      : t("첫 가계부를 만들거나 공유 초대를 받아 보세요.", "家計簿を作るか、共有の招待を受けてください。")}</Text></Card>}
    {Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b, "ko")).map(([name, group]) => <Card key={name}>
      <View style={styles.row}>
        <View accessible={false} style={styles.folder}><Text style={styles.eyebrow}>▰</Text></View>
        <View style={styles.grow}><Text accessibilityRole="header" style={styles.title}>{name}</Text><Text style={styles.hint}>가계부 {group.length}개</Text></View>
      </View>
      {group.map(book => <View key={book.id} style={styles.item}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${book.name} 열기`} onPress={() => openBook(book)} style={styles.stack}>
          <View>
            <Text style={styles.title}>{book.name}</Text>
            <Text style={styles.eyebrow}>{book.currencyCode}{book.currencySymbol ? ` ${book.currencySymbol}` : ""}</Text>
          </View>
          {!!book.description && <Text numberOfLines={2} style={styles.hint}>{book.description}</Text>}
          <LedgerMetrics values={[
            ["수입", formatLedgerAmount(book.incomeAmount, book), "income"],
            ["지출", formatLedgerAmount(book.expenseAmount, book), "expense"],
            ["잔액", formatLedgerAmount(book.balance, book)],
            ["거래 수", `${book.transactionCount ?? 0}건`],
          ]} />
        </Pressable>
        {book.myRole === "OWNER" && <View style={styles.row}>
          <Button label="멤버 관리" secondary onPress={() => setSharing(book)} />
          <Button label="수정" secondary onPress={() => setForm(book)} />
          <Button label="삭제" secondary disabled={action.busy} onPress={() => confirmBookAction("가계부 삭제", "이 가계부를 삭제하면 멤버도 접근할 수 없어요. 삭제할까요?", () => {
            void action.run((service, signal) => service.deleteBook(book.id, signal));
          })} />
        </View>}
      </View>)}
    </Card>)}
    <Button label="새로고침" secondary onPress={() => { void books.refetch(); void received.refetch(); }} />
    <Card title="받은 공유 초대"><ErrorBox error={received.error} onRetry={() => { void received.refetch(); }} />
      {received.data?.length === 0 && <Text style={styles.hint}>대기 중인 초대가 없어요.</Text>}
      {received.data?.map(invite => <Card key={invite.id} title={invite.accountBookName}><Text style={styles.text}>{invite.inviterUsername ?? invite.inviterPublicId}님의 초대</Text>
        <Button label="수락" disabled={action.busy} onPress={() => { void action.run((s, signal) => s.respondInvitation(invite.id, true, signal)); }} />
        <Button label="거절" secondary disabled={action.busy} onPress={() => { void action.run((s, signal) => s.respondInvitation(invite.id, false, signal)); }} /></Card>)}
    </Card><ErrorBox message={action.error} />
    {form && <BookForm book={form === "new" ? undefined : form} onClose={() => setForm(null)} onSaved={book => {
      setForm(null);
      if (form === "new") openBook(book);
    }} />}
    {sharing && <Sheet title={`${sharing.name} 멤버 관리`} onClose={() => setSharing(null)}><Sharing book={sharing} membersOnly /></Sheet>}
  </>;
}

/** 장부가 있으면 수정하고 없으면 만든다. 신규 통화는 목록의 유효 값만 허용하며 성공한 장부를 호출자에 전달한다. */
export function BookForm({ book, onClose, onSaved }: { book?: AccountBook; onClose: () => void; onSaved: (book: AccountBook) => void }) {
  const styles = useLedgerStyles();
  const [name, setName] = useState(book?.name ?? ""), [description, setDescription] = useState(book?.description ?? ""), [category, setCategory] = useState(book?.category ?? "개인"), [currency, setCurrency] = useState("");
  const currencies = useBookQuery(["currencies"], (s, signal) => s.currencies(signal), !book);
  const action = useBookAction();
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    try {
      const body = { name: requiredText(name, "가계부 이름"), description: description.trim(), category: requiredText(category, "그룹", 50) };
      if (!book && !(currencies.data ?? []).some(c => c.code === currency)) throw new Error("통화를 선택해 주세요.");


      // 생성은 통화와 필수 값만 전송하며 기존 장부의 통화는 수정 요청에 넣지 않는다.
      void action.run(
        (s, signal) => book
          ? s.updateBook(book.id, body, signal)
          : s.createBook({ name: body.name, category: body.category, currencyCode: currency }, signal),
        onSaved
      );
    } catch (e) { setError(e instanceof Error ? e.message : "입력을 확인해 주세요."); }
  };
  return <Sheet title={book ? "가계부 수정" : "가계부 만들기"} onClose={onClose} busy={action.busy}>
    <Field label="가계부 이름" value={name} onChange={setName} maxLength={100} /><Field label="그룹" value={category} onChange={setCategory} maxLength={50} />
    {book ? <Field label="설명" value={description} onChange={setDescription} multiline /> : <Text style={styles.hint}>설명은 생성 후 가계부 수정에서 추가할 수 있어요.</Text>}
    {book ? <Text style={styles.hint}>통화: {book.currencyCode} (생성 후 변경할 수 없어요)</Text> : <>
      <ErrorBox error={currencies.error} onRetry={() => { void currencies.refetch(); }} />{currencies.isLoading && <Loading />}
      <Choices label="기준 통화" value={currency} values={(currencies.data ?? []).map(c => ({ value: c.code, label: `${c.code} · ${c.name}` }))} onChange={setCurrency} />
    </>}
    <ErrorBox message={error ?? action.error} /><Button label={action.busy ? "저장 중…" : "저장"} disabled={action.busy} onPress={save} />
  </Sheet>;
}
