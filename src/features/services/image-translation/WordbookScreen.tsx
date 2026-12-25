import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { TextInput } from "react-native";
import { useAppTheme } from "@/ui/ThemeProvider";
import { matchingWords } from "./wordSearch";
import { useRef, useState } from "react";

import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { runtime } from "@/config/runtime";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { PairButtons, WordFields, pairText, requestError, sourceText } from "./WordFields";
import type { LanguagePair, WordDraft, WordEntry } from "./contracts";
import { deleteWord, listWords, readWord, replaceWord } from "./serviceApi";
import { normalizeWord, validWord } from "./wordForm";

/** 현재 로그인 계정의 단어장 목록을 열고, 저장 직후에는 요청한 항목을 먼저 보여 준다. */
export default function WordbookScreen() {
  // 딥링크에서 항목 식별자가 유효한 경우에만 상세 화면을 먼저 연다.
  const { entryId } = useLocalSearchParams<{ entryId?: string }>();
  const initial = typeof entryId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(entryId) ? entryId : null;
  const { t } = useAppLanguage();
  return (
    <ServicePage scene="words" title={t("내 단어장", "マイ単語帳")}
      description={t("저장한 표현을 다시 보고 복습하세요.", "保存した表現を読み返して復習できます。")}>
      <WordbookFlow key={initial ?? ""} initial={initial} />
    </ServicePage>
  );
}

// 언어 필터와 각 페이지 커서를 계정별 cache로 묶고 대기 중 계정이 바뀌면 화면을 비운다.
function WordbookFlow({ initial }: { initial: string | null }) {
  const { t } = useAppLanguage();
  const { api, sessionKey } = useAuth();
  const client = useQueryClient();
  const [pair, setPair] = useState<LanguagePair | null>(null);
  const [selected, setSelected] = useState(initial);
  const { colors } = useAppTheme();
  const router = useRouter();
  const [keyword, setKeyword] = useState("");
  const [hidden, setHidden] = useState(false);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const lastReset = useRef<string | null>(null);
  const queryKey = ["services", sessionKey, "wordbook", pair?.sourceLanguage ?? "all"] as const;
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => listWords(api, signal, pair, pageParam),
    getNextPageParam: page => page.nextCursor ?? undefined,
    retry: false,
  });
  const entries = Array.from(new Map(query.data?.pages.flatMap(page => page.items.map(item => [item.id, item] as const))).values());
  const matches = matchingWords(entries, keyword);
  const reviewIndex = entries.findIndex(item => item.id === reviewId);
  const current = entries[reviewIndex];

  // 다음 페이지의 구버전 커서만 한 번 폐기한다. 같은 계정·필터의 목록을 첫 페이지부터 다시 읽는다.
  async function loadMore() {
    const cursor = query.data?.pages.at(-1)?.nextCursor;
    if (!cursor || query.isFetchingNextPage) return;

    await query.fetchNextPage({ cancelRefetch: false });
    const failure = client.getQueryState(queryKey)?.error;
    const resetKey = JSON.stringify([sessionKey, pair?.sourceLanguage, cursor]);
    if (
      !(failure instanceof ApiError)
      || failure.status !== 400
      || failure.serverCode !== "INVALID_INPUT"
      || lastReset.current === resetKey
    ) return;

    // 재설정 전에 사용한 커서를 표시해 같은 오류에서 초기 페이지 요청을 반복하지 않게 한다.
    lastReset.current = resetKey;
    await client.resetQueries({ queryKey, exact: true });
  }

  if (selected) return <EntryDetail key={selected} id={selected} open={setSelected} close={() => setSelected(null)} />;
  if (reviewId && current) {
    return (
      <ReviewCard
        key={current.id}
        entry={current}
        position={reviewIndex + 1}
        length={entries.length}
        next={entries[reviewIndex + 1] ? () => setReviewId(entries[reviewIndex + 1].id) : undefined}
        loadMore={query.hasNextPage ? () => void loadMore() : undefined}
        loading={query.isFetchingNextPage}
        close={() => setReviewId(null)}
      />
    );
  }

  return (
    <>
      <ServiceCard>
        <ServiceText heading>{t("언어 방향", "翻訳方向")}</ServiceText>
        <PairButtons allowAll selected={pair} choose={setPair} />
        {entries.length > 0 && <>
          <TextInput value={keyword} onChangeText={setKeyword} autoCorrect={false}
            placeholder={t("불러온 표현에서 검색", "読み込んだ表現を検索", " / ")}
            accessibilityLabel={t("불러온 표현에서 검색", "読み込んだ表現を検索")}
            placeholderTextColor={colors.faint} clearButtonMode="while-editing"
            style={{ minHeight: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.background, color: colors.ink }} />
          <Button label={hidden ? t("뜻 표시", "意味を表示") : t("뜻 가리기", "意味を隠す")}
            secondary onPress={() => setHidden(!hidden)} />
          <Button label={t("전체 복습 시작", "すべて復習する")} onPress={() => setReviewId(entries[0].id)} />
        </>}
      </ServiceCard>
      <RequestState pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {!query.isPending && !query.error && entries.length === 0 && <ServiceCard>
        <ServiceText>{t("저장한 표현이 없어요.", "保存した表現はありません。")}</ServiceText>
        {runtime.services.photo && <Button label={t("사진에서 표현 찾기", "写真から表現を探す")}
          onPress={() => router.push("/image-translation")} />}
      </ServiceCard>}
      {!!entries.length && !matches.length && <ServiceText>
        {t("불러온 표현 중 일치하는 항목이 없어요.", "読み込んだ表現に一致する項目がありません。")}
      </ServiceText>}
      {matches.map(entry => (
        <ActionRow key={entry.id} title={entry.sourceText}
          description={hidden ? pairText(entry, t) : entry.targetText + " · " + pairText(entry, t)} onPress={() => setSelected(entry.id)} />
      ))}
      {query.hasNextPage && <Button label={t("더 보기", "もっと見る")} secondary
        disabled={query.isFetchingNextPage} onPress={() => void loadMore()} />}
    </>
  );
}

// 상세 조회의 최신 버전을 기준으로 저장과 삭제를 수행한다.
function EntryDetail({ id, open, close }: { id: string; open: (id: string) => void; close: () => void }) {
  const { t } = useAppLanguage();
  const { api, sessionKey } = useAuth();
  const client = useQueryClient();
  const command = useServiceCommand();
  const [edit, setEdit] = useState<{ base: WordEntry; draft: WordDraft } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const queryKey = ["services", sessionKey, "wordbook", "entry", id] as const;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => readWord(api, signal, id),
    retry: false,
  });
  const entry = query.error instanceof ApiError && query.error.status === 404 ? undefined : query.data;

  // 기존 버전을 조건으로 수정하고 서버가 확정한 응답으로 목록과 상세를 동기화한다.
  async function updateWord() {
    if (!edit || !validWord(edit.draft)) return;

    await command.run((api, signal) => replaceWord(api, signal, edit.base, normalizeWord(edit.draft)), result => {
      client.setQueryData(queryKey, result);
      void client.invalidateQueries({ queryKey: ["services", sessionKey, "wordbook"], refetchType: "inactive" });
      setEdit(null);
    });
  }

  // 삭제 응답이 확인되면 현재 화면을 닫고 목록에서 최신 항목을 다시 읽는다.
  async function removeWord() {
    if (!entry) return;

    await command.run((api, signal) => deleteWord(api, signal, entry), () => {
      close();
      client.removeQueries({ queryKey, exact: true });
      void client.invalidateQueries({ queryKey: ["services", sessionKey, "wordbook"] });
    });
  }

  // 새 버전을 불러온 뒤에도 서버에 자동으로 기존 입력을 덮어쓰지 않는다.
  async function refreshEntry() {
    const fresh = (await query.refetch()).data;
    if (fresh) {
      setEdit(current => current ? { base: fresh, draft: current.draft } : null);
      setConfirmDelete(false);
    }
  }

  const conflict = command.error instanceof ApiError ? command.error : null;
  return (
    <>
      <Button label={t("목록으로", "一覧に戻る")} secondary onPress={close} disabled={command.busy} />
      <RequestState pending={query.isPending} error={query.error} retry={() => void refreshEntry()} />
      {entry && (
        <ServiceCard>
          <ServiceText heading>{t("저장한 표현", "保存した表現")}</ServiceText>
          <ServiceText>{pairText(entry, t)} · {sourceText(entry.sourceKind, t)}</ServiceText>
          {edit ? (
            <>
              <PairButtons selected={edit.draft} disabled={command.busy}
                choose={direction => { if (direction) setEdit({ ...edit, draft: { ...edit.draft, ...direction } }); }} />
              <WordFields draft={edit.draft} update={draft => setEdit({ ...edit, draft })} disabled={command.busy} />
              {!validWord(edit.draft) && <ServiceText>{t("저장 가능한 길이로 표현을 조정해 주세요.", "保存できる長さに調整してください。")}</ServiceText>}
              <Button label={t("수정 저장", "変更を保存")} disabled={!validWord(edit.draft) || command.busy}
                onPress={() => void updateWord()} />
              <Button label={t("수정 취소", "編集を取り消す")} secondary disabled={command.busy} onPress={() => setEdit(null)} />
            </>
          ) : (
            <>
              <WordContent entry={entry} showTranslation />
              {!confirmDelete && (
                <>
                  <Button label={t("수정", "編集")} secondary disabled={command.busy}
                    onPress={() => setEdit({
                      base: entry,
                      draft: {
                        sourceLanguage: entry.sourceLanguage, targetLanguage: entry.targetLanguage,
                        sourceText: entry.sourceText, targetText: entry.targetText,
                        context: entry.context, sourceLabel: entry.sourceLabel,
                      },
                    })} />
                  <Button label={t("삭제", "削除")} secondary disabled={command.busy} onPress={() => setConfirmDelete(true)} />
                </>
              )}
              {confirmDelete && (
                <>
                  <ServiceText>{t("단어장에서 이 표현을 삭제할까요?", "この表現を単語帳から削除しますか？")}</ServiceText>
                  <Button label={t("삭제 확인", "削除を確定")} disabled={command.busy} onPress={() => void removeWord()} />
                  <Button label={t("취소", "キャンセル")} secondary disabled={command.busy} onPress={() => setConfirmDelete(false)} />
                </>
              )}
            </>
          )}
          <RequestState pending={command.busy} />
          {Boolean(command.error) && <ServiceText>{requestError(command.error, t)}</ServiceText>}
          {conflict?.status === 412 && <Button label={t("최신 항목 불러오기", "最新の項目を読み込む")} secondary
            disabled={query.isFetching} onPress={() => void refreshEntry()} />}
          {conflict?.conflictingEntryId && (
            <Button label={t("기존 항목 열기", "既存の項目を開く")} secondary
              onPress={() => { if (conflict.conflictingEntryId) open(conflict.conflictingEntryId); }} />
          )}
        </ServiceCard>
      )}
    </>
  );
}

// 카드가 바뀔 때 원어만 보여 준다. 번역 표시 여부는 이번 복습 화면에만 남긴다.
function ReviewCard({ entry, position, length, next, loadMore, loading, close }: {
  entry: WordEntry; position: number; length: number; next?: () => void;
  loadMore?: () => void; loading: boolean; close: () => void;
}) {
  const { t } = useAppLanguage();
  // 카드 인스턴스마다 공개 상태를 새로 만들고, 다음 항목이 없을 때 필요한 경우에만 추가 조회를 요청한다.
  const [revealed, setRevealed] = useState(false);
  return (
    <ServiceCard>
      <ServiceText heading>{t("복습", "復習")} {position} / {length}</ServiceText>
      <WordContent entry={entry} showTranslation={revealed} />
      {!revealed && <Button label={t("번역 표시", "訳文を表示")} onPress={() => setRevealed(true)} />}
      {next && <Button label={t("다음", "次へ")} onPress={next} />}
      {!next && loadMore && <Button label={t("다음 항목 불러오기", "次の項目を読み込む")} disabled={loading} onPress={loadMore} />}
      <Button label={t("복습 종료", "復習を終える")} secondary onPress={close} />
    </ServiceCard>
  );
}

// 원어는 항상 표시하고 복습에서는 사용자가 선택할 때만 번역을 공개한다.
function WordContent({ entry, showTranslation }: { entry: WordEntry; showTranslation: boolean }) {
  return (
    <>
      <ServiceText heading>{entry.sourceText}</ServiceText>
      {showTranslation && <ServiceText>{entry.targetText}</ServiceText>}
      {entry.context && <ServiceText>{entry.context}</ServiceText>}
      {entry.sourceLabel && <ServiceText>{entry.sourceLabel}</ServiceText>}
    </>
  );
}
