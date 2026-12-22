import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { TextInput } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { useAuth } from "@/auth/AuthProvider";
import { ActionRow, Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceQuery } from "../useServiceQuery";
import { acceptCatalog, catalogSelectorKey, orderedCatalogItems, parseCatalog } from "./catalog";
import type { CatalogSelector, CatalogSnapshot, NovelGenre, NovelPlatform, RankingPeriod } from "./contracts";
import { RubyText } from "@/ui/RubyText";
import { NovelText } from "./NovelText";
import { rubyRuns } from "./displayText";

const identifierPattern = /^[a-zA-Z0-9_-]{1,160}$/;

export default function NovelCatalogScreen() {
  const { t } = useAppLanguage();
  return (
    <ServicePage scene="novels" title={t("소설", "小説")} description={t("작품을 검색하고 읽어보세요.", "好きな作品を見つけよう。")}>
      <PlatformList />
    </ServicePage>
  );
}

// 지원 플랫폼을 조회하고 선택한 플랫폼의 검색 화면을 연다. 표시 언어가 바뀌면 검색 입력도 새로 연다.
function PlatformList() {
  const { language, t } = useAppLanguage();
  const catalogLanguage = language === "jp" ? "ja" : "ko";
  const [platform, setPlatform] = useState<NovelPlatform | null>(null);
  const platforms = useServiceQuery<NovelPlatform[]>(["novel", "platforms"], "/platforms");

  // 플랫폼과 목록 표시 언어를 함께 키로 사용해 작업 중인 탐색 응답이 다른 조합으로 전달되지 않게 한다.
  if (platform) {
    return (
      <>
        <Button secondary label={t("플랫폼 목록", "プラットフォーム一覧")} onPress={() => setPlatform(null)} />
        <CatalogForm key={platform.code + ":" + catalogLanguage} platform={platform} catalogLanguage={catalogLanguage} />
      </>
    );
  }

  return (
    <>
      <RequestState pending={platforms.isLoading} error={platforms.error} retry={() => { void platforms.refetch(); }} />
      {platforms.data?.length === 0 && <ServiceText>{t("표시할 플랫폼이 없어요.", "表示できるプラットフォームがありません。")}</ServiceText>}
      {platforms.data?.filter(item => identifierPattern.test(item.code)).map(item => (
        <ActionRow key={item.id} title={<RubyText runs={rubyRuns(t(item.nameKo, item.nameJa))} fontSize={16} />} description={item.code} onPress={() => setPlatform(item)} />
      ))}
    </>
  );
}

// 플랫폼의 검색·장르 순위를 요청한다. 사용자가 새 검색 조건이나 페이지를 골랐을 때 새 시도 키를 발급한다.
function CatalogForm({ platform, catalogLanguage }: { platform: NovelPlatform; catalogLanguage: CatalogSelector["language"] }) {
  const { t } = useAppLanguage();
  const { colors } = useAppTheme();
  const [keyword, setKeyword] = useState("");
  const [genre, setGenre] = useState<NovelGenre | null>(null);
  const [selector, setSelector] = useState<CatalogSelector | null>(null);
  const [attempt, setAttempt] = useState("");
  const code = platform.code.toLowerCase();
  const genreQuery = useServiceQuery<NovelGenre[]>(["novel", code, "genres"], "/" + code + "/genres");

  // 순위 기간 경로에서는 서버가 사용하는 플랫폼 별칭을 적용하고 장르를 고른 뒤 조회한다.
  const periodCode = code === "syosyetu" ? "syosetu" : code;
  const periods = useServiceQuery<RankingPeriod[]>(["novel", periodCode, "periods"],
    genre ? "/" + periodCode + "/ranking/periods" : null);

  function select(next: CatalogSelector) {
    // 같은 요청의 재조회에는 같은 ID를 유지하고 사용자가 페이지를 바꾸면 새 요청을 만든다.
    setAttempt(randomUUID());
    setSelector(next);
  }

  function selectRanking(genreId: string, period: string) {
    select({ kind: "RANKING", genreId, period: period.toLowerCase(), language: catalogLanguage, page: 1 });
  }

  return (
    <>
      <ServiceCard>
        <ServiceText heading><RubyText runs={rubyRuns(t(platform.nameKo, platform.nameJa))} fontSize={18} /></ServiceText>
        <TextInput accessibilityLabel={t("작품 검색어", "作品の検索語")} placeholder={t("제목이나 검색어", "タイトルやキーワード")}
          placeholderTextColor={colors.muted} value={keyword} onChangeText={setKeyword} maxLength={120}
          style={{ minHeight: 48, paddingHorizontal: 12, borderColor: colors.line, borderWidth: 1, borderRadius: 10, color: colors.ink }}
          returnKeyType="search" onSubmitEditing={() => {
            if (keyword.trim()) { setGenre(null); select({ kind: "SEARCH", keyword: keyword.trim(), language: catalogLanguage, page: 1 }); }
          }} />
        <Button label={t("작품 검색", "作品を検索")} disabled={!keyword.trim()} onPress={() => {
          setGenre(null);
          select({ kind: "SEARCH", keyword: keyword.trim(), language: catalogLanguage, page: 1 });
        }} />
        <ServiceText heading>{t("장르별 순위", "ジャンル別ランキング")}</ServiceText>
        <RequestState pending={genreQuery.isLoading} error={genreQuery.error} retry={() => { void genreQuery.refetch(); }} />
        {genreQuery.data?.filter(item => identifierPattern.test(item.identifier)).map(item => (
          <Button key={item.id} secondary label={rubyRuns(t(item.nameKo, item.nameJa)).map(run => run.text).join("")} onPress={() => { setGenre(item); setSelector(null); }} />
        ))}
        {genre && <RankingChoices genre={genre} query={periods} onSelect={selectRanking} />}
      </ServiceCard>
      {selector && <CatalogResults key={attempt} platform={code} selector={selector} attempt={attempt} onSelect={select} />}
    </>
  );
}

// 장르의 순위 기간을 조회 결과로 표시한다. 선택한 경우에만 장르 ID와 기간 코드를 호출자에 넘긴다.
function RankingChoices({ genre, query, onSelect }: {
  genre: NovelGenre;
  query: ReturnType<typeof useServiceQuery<RankingPeriod[]>>;
  onSelect: (genreId: string, period: string) => void;
}) {
  const { t } = useAppLanguage();
  return (
    <>
      <ServiceText heading><RubyText runs={rubyRuns(t(genre.nameKo, genre.nameJa))} fontSize={18} />{"\n"}{t("순위 기간", "ランキング期間")}</ServiceText>
      <RequestState pending={query.isLoading} error={query.error} retry={() => { void query.refetch(); }} />
      {query.data?.map(item => (
        <Button key={item.code} secondary label={item.label || item.code}
          onPress={() => onSelect(genre.identifier, item.code)} />
      ))}
    </>
  );
}

// 계정과 요청 시도에 해당하는 카탈로그를 표시한다. 서버가 준비 중일 때 같은 스냅샷을 이어서 읽는다.
function CatalogResults({ platform, selector, attempt, onSelect }: {
  platform: string; selector: CatalogSelector; attempt: string; onSelect: (selector: CatalogSelector) => void;
}) {
  const { api, sessionKey } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const { t } = useAppLanguage();
  const base = "/" + platform + "/novels/catalog";
  const queryKey = ["services", sessionKey, "novel", "catalog", platform, catalogSelectorKey(selector), attempt];
  const response = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      // 첫 요청만 시도 키를 붙여 등록하고 스냅샷 ID가 생긴 다음에는 진행 상태를 조회한다.
      const previous = client.getQueryData<CatalogSnapshot>(queryKey);
      const value = previous
        ? await api.request(base + "/" + previous.snapshotId, { signal })
        : await api.request(base, { method: "POST", body: { ...selector, idempotencyKey: attempt }, signal });

      // 반환된 검색 조건과 기존 스냅샷의 전이 규칙을 확인한 뒤 새 목록을 사용한다.
      const next = parseCatalog(value);
      if (
        catalogSelectorKey(next.selector) !== catalogSelectorKey(selector)
        || (previous && !acceptCatalog(previous, next))
      ) {
        throw new Error("INVALID_CATALOG_UPDATE");
      }
      return next;
    },
    refetchInterval: query => query.state.data?.state === "RUNNING" && !query.state.error ? 1500 : false,
    refetchOnWindowFocus: false,
  });
  const snapshot = response.data;
  const active = snapshot?.state === "RUNNING";

  return (
    <>
      <ServiceText heading>{selector.kind === "SEARCH" ? t("검색 결과", "検索結果") : t("장르 순위", "ジャンルランキング")}</ServiceText>
      <RequestState pending={response.isLoading && !snapshot} error={response.error} retry={() => { void response.refetch(); }} />
      {snapshot && <ServiceText>{t("준비 " + snapshot.ready + "/" + snapshot.total, "準備済み " + snapshot.ready + "/" + snapshot.total)}{snapshot.failed > 0 ? "\n" + t("실패 " + snapshot.failed, "失敗 " + snapshot.failed) : ""}</ServiceText>}
      {snapshot && !active && snapshot.total === 0 && <ServiceText>{t("검색된 작품이 없어요.", "該当する作品がありません。")}</ServiceText>}
      {snapshot && orderedCatalogItems(snapshot, "source").map(item => {
        const directShort = item.isShortStory && ["syosetu", "syosyetu"].includes(platform);
        return (
          <ActionRow key={item.itemId} title={<NovelText value={item.title} fontSize={16} />} description={<NovelText value={item.author} />} onPress={() => {
            const params = { platform, novel: item.identifier };
            if (directShort) router.push({ pathname: "/novels/reader", params: { ...params, episode: "0" } });
            else router.push({ pathname: "/novels/work", params });
          }} />
        );
      })}
      {snapshot?.pageInfo?.prevPage != null && <Button secondary label={t("이전 페이지", "前のページ")}
        onPress={() => onSelect({ ...selector, page: snapshot.pageInfo!.prevPage! })} />}
      {snapshot?.pageInfo?.nextPage != null && <Button secondary label={t("다음 페이지", "次のページ")}
        onPress={() => onSelect({ ...selector, page: snapshot.pageInfo!.nextPage! })} />}
    </>
  );
}
