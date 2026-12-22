import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Text, View } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import type { NovelTargetLanguage, ReaderSnapshot } from "./contracts";
import { acceptSnapshot, novelReaderBasePath, parseReaderSnapshot } from "./readerModel";
import { novelTranslation } from "./translationLanguage";
import { RubyText } from "@/ui/RubyText";
import { NovelText } from "./NovelText";
import { defaultReaderView, rubyRuns, segmentRuns, type ReaderView } from "./displayText";
import { NovelAudio } from "./NovelAudio";
import { NovelGlossary } from "./NovelGlossary";

type Address = { platform: string; novel: string; episode: string };
function readerIsActive(snapshot: ReaderSnapshot | undefined) {
  return snapshot?.state === "RUNNING" || snapshot?.state === "QUEUED" || snapshot?.recovery?.state === "RUNNING";
}

const idPattern = /^[a-zA-Z0-9_-]{1,160}$/;

/** 경로의 플랫폼·작품·회차 조합을 검증한 뒤 지정 번역 언어의 읽기 화면을 연다. */
export default function NovelReaderScreen() {
  const { t } = useAppLanguage();
  const { platform, novel, episode } = useLocalSearchParams<Address>();
  const [target, setTarget] = useState<NovelTargetLanguage>("ko");
  // 알려진 식별자만 경로에 사용하고 Kakuyomu에서는 단편용 예약 회차를 제외한다.
  const valid = [platform, novel, episode].every(id => typeof id === "string" && idPattern.test(id))
    && (platform?.toLowerCase() !== "kakuyomu" || !["0", "short"].includes(episode));
  return (
    <ServicePage title={t("소설 읽기", "小説を読む")} description={t("일본어 원문과 번역을 읽을 수 있어요.", "日本語の原文と翻訳を読めます。")}>
      {valid
        ? <Reader key={platform + ":" + novel + ":" + episode + ":" + target}
          address={{ platform, novel, episode }} target={target} onTarget={setTarget} />
        : <ServiceText>{t("회차 주소를 확인해 주세요.", "エピソードのアドレスを確認してください。")}</ServiceText>}
    </ServicePage>
  );
}

// 지정 회차와 언어의 원문·번역·낭독을 표시한다. 사용자 명령과 폴링이 같은 번역 상태를 덮어쓰지 않게 관리한다.
function Reader({ address, target, onTarget }: { address: Address; target: NovelTargetLanguage; onTarget: (value: NovelTargetLanguage) => void }) {
  const router = useRouter();
  const { language, t } = useAppLanguage();
  const { colors } = useAppTheme();
  const { api, sessionKey, isCurrentSession } = useAuth();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [viewOverride, setViewOverride] = useState<{ language: typeof language; view: ReaderView }>();
  const view = viewOverride?.language === language ? viewOverride.view : defaultReaderView(language);
  const setView = (next: ReaderView) => setViewOverride({ language, view: next });
  const [font, setFont] = useState(18);
  const [limit, setLimit] = useState(100);
  const action = useRef<AbortController | null>(null);
  const startKey = useRef<string | null>(null);
  const base = novelReaderBasePath(address.platform, address.novel, address.episode);
  const queryKey = ["services", sessionKey, "novel", base, target];
  const response = useQuery({
    queryKey,
    enabled: !busy,
    queryFn: async ({ signal }) => {
      // 번역 작업 ID가 확인되기 전에는 회차를 열고, 확인된 뒤에는 같은 작업의 상태를 추적한다.
      const previous = client.getQueryData<ReaderSnapshot>(queryKey);
      const path = previous?.jobId ? "/translations/" + encodeURIComponent(previous.jobId) : "/reader?targetLanguage=" + target;
      const next = parseReaderSnapshot(await api.request(base + path, { signal }), target);
      if (previous && !acceptSnapshot(previous, next)) throw new Error("INVALID_READER_UPDATE");
      return next;
    },
    refetchInterval: query => !busy && !query.state.error && readerIsActive(query.state.data) ? 1500 : false,
    refetchOnWindowFocus: false,
  });
  const snapshot = response.data;
  const active = readerIsActive(snapshot);
  const job = snapshot?.jobId;

  // 회차나 대상 언어가 바뀌어 화면을 다시 열면 이전 명령의 대기를 중단한다.
  useEffect(() => () => {
    action.current?.abort();
    action.current = null;
  }, []);

  // 현재 스냅샷의 리비전으로 생성·재시도·취소·구간 복구를 요청한다.
  // 응답이 유효한 상태 전이이고 로그인 세션이 같을 때만 저장하며 실패는 화면에 표시한다.
  async function command(kind: "start" | "retry" | "cancel" | "repair", segmentId?: string) {
    if (!snapshot || action.current) return;

    const controller = new AbortController();
    action.current = controller;
    setActionError(null);
    setBusy(true);
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      // 번역 시작·재요청은 결과를 받기 전까지 같은 멱등 키를 재사용한다.
      // 먼저 같은 회차의 진행 조회를 취소해 늦은 폴링 결과가 명령 응답을 덮지 않게 한다.
      await client.cancelQueries({ queryKey, exact: true });
      const idempotencyKey = kind === "start" || kind === "retry" ? (startKey.current ??= randomUUID()) : randomUUID();
      const payload = { revision: snapshot.revision, targetLanguage: target, idempotencyKey };
      const commandPath = "/translations/" + encodeURIComponent(job ?? "");
      const suffix = kind === "cancel" || kind === "repair" ? commandPath + "/" + kind : "/translations";
      const body = kind === "cancel"
        ? {}
        : kind === "repair"
          ? { ...payload, segmentId }
          : { ...payload, retryFailed: kind === "retry" };
      const next = parseReaderSnapshot(await api.request(base + suffix, { method: "POST", body, signal: controller.signal }), target);
      if (!isCurrentSession(sessionKey) || controller.signal.aborted) return;
      if (!acceptSnapshot(snapshot, next, kind === "start" || kind === "retry")) throw new Error("INVALID_READER_UPDATE");

      // 응답을 채택한 뒤 시작 키를 해제한다. 채택 전 실패는 같은 키로 재시도할 수 있다.
      client.setQueryData(queryKey, next);
      startKey.current = null;
    } catch (error) {
      if (isCurrentSession(sessionKey) && action.current === controller) setActionError(error);
    } finally {
      clearTimeout(timer);
      if (action.current === controller) {
        action.current = null;
        setBusy(false);
      }
    }
  }

  function openEpisode(id: string) {
    if (idPattern.test(id)) router.replace({ pathname: "/novels/reader", params: { ...address, episode: id } });
  }

  return (
    <>
      <ServiceCard>
        <Button secondary disabled={busy} label={target === "ko" ? t("번역 언어 영어로 변경", "翻訳先を英語に変更") : t("번역 언어 한국어로 변경", "翻訳先を韓国語に変更")}
          onPress={() => onTarget(target === "ko" ? "en" : "ko")} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button secondary={view !== "source"} label={t("원문", "原文")} onPress={() => setView("source")} />
          <Button secondary={view !== "both"} label={t("나란히", "原文と翻訳")} onPress={() => setView("both")} />
          <Button secondary={view !== "translation"} label={t("번역", "翻訳")} onPress={() => setView("translation")} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button secondary label={t("글자 작게", "文字を小さく")} disabled={font <= 12} onPress={() => setFont(font - 2)} />
          <Button secondary label={t("글자 크게", "文字を大きく")} disabled={font >= 32} onPress={() => setFont(font + 2)} />
        </View>
      </ServiceCard>
      <RequestState pending={response.isLoading && !snapshot} error={response.error} retry={() => { void response.refetch(); }} />
      <RequestState error={actionError} />
      {snapshot && (
        <>
          <ServiceText heading><NovelText value={snapshot.title} target={target} fontSize={18} /></ServiceText>
          <ServiceText>{t("번역", "翻訳", " · ")} {snapshot.completedSegments}/{snapshot.totalSegments}</ServiceText>
          <ServiceCard>
            <NovelAudio key={snapshot.revision + ":" + (snapshot.glossaryVersion ?? "")} base={base}
              revision={snapshot.revision} target={target} segments={snapshot.segments} />
          </ServiceCard>
          {!active && <NovelGlossary base={base} target={target}
            onSaved={async () => { await client.resetQueries({ queryKey, exact: true }); }} />}
          {active && !!job && <Button secondary label={t("번역 중지", "翻訳を停止")} disabled={busy} onPress={() => { void command("cancel"); }} />}
          {!active && snapshot.state !== "SUCCEEDED" && <Button label={snapshot.state === "SOURCE_READY" ? t("번역 시작", "翻訳を開始") : t("번역 다시 시도", "翻訳を再試行")}
            disabled={busy} onPress={() => { void command(snapshot.state === "SOURCE_READY" ? "start" : "retry"); }} />}
          {snapshot.segments.slice(0, limit).map(segment => {
            const translated = novelTranslation(segment, target);
            return (
              <View key={segment.id} style={{ gap: 6 }}>
                {(view !== "translation" || !translated) && <Text selectable style={{ color: colors.ink, fontSize: font, lineHeight: font * 1.65 }}>
                  <RubyText runs={segmentRuns(segment)} fontSize={font} />
                </Text>}
                {view !== "source" && translated && (
                  <Text selectable style={{ color: colors.muted, fontSize: font, lineHeight: font * 1.65 }}><RubyText runs={rubyRuns(translated)} fontSize={font} /></Text>
                )}
                {segment.status === "FAILED" && !active && job && (
                  <Button secondary label={t("이 문장 복구", "この文を復旧")} disabled={busy} onPress={() => { void command("repair", segment.id); }} />
                )}
              </View>
            );
          })}
          {limit < snapshot.segments.length && <Button secondary label={t("다음 문장 더 보기", "続きの文を表示")} onPress={() => setLimit(limit + 100)} />}
          {snapshot.pagerInfo?.prevIdentifier && (
            <Button secondary label={t("이전 회차", "前のエピソード")} onPress={() => openEpisode(snapshot.pagerInfo!.prevIdentifier!)} />
          )}
          {snapshot.pagerInfo?.nextIdentifier && (
            <Button secondary label={t("다음 회차", "次のエピソード")} onPress={() => openEpisode(snapshot.pagerInfo!.nextIdentifier!)} />
          )}
        </>
      )}
    </>
  );
}
