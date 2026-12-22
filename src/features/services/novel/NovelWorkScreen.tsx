import { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceQuery } from "../useServiceQuery";
import type { NovelDetail } from "./contracts";
import { episodeBasePath } from "./readerModel";
import { NovelText } from "./NovelText";

/** 유효한 플랫폼·작품 경로의 소설 목차를 연다. 잘못된 경로는 조회 없이 안내한다. */
export default function NovelWorkScreen() {
  const { t } = useAppLanguage();
  const { platform, novel } = useLocalSearchParams<{ platform: string; novel: string }>();
  return (
    <ServicePage title={t("작품과 회차", "作品とエピソード")} description={t("목차에서 읽을 회차를 선택하세요.", "目次から読むエピソードを選んでください。")}>
      {/^[a-zA-Z0-9_-]{1,160}$/.test(platform ?? "") && /^[a-zA-Z0-9_-]{1,160}$/.test(novel ?? "")
        ? <Work key={episodeBasePath(platform, novel)} platform={platform} novel={novel} />
        : <ServiceText>{t("작품 주소를 확인해 주세요.", "作品のアドレスを確認してください。")}</ServiceText>}
    </ServicePage>
  );
}

// 지정 작품의 현재 목차 페이지를 읽고, 서버가 제공한 회차 식별자와 앞뒤 페이지로만 이동한다.
function Work({ platform, novel }: { platform: string; novel: string }) {
  const router = useRouter();
  const { t } = useAppLanguage();
  const [page, setPage] = useState(1);
  const detail = useServiceQuery<NovelDetail>(["novel", "work"],
    "/" + platform.toLowerCase() + "/novels/" + novel + "?page=" + page);

  // 페이지 조회 결과의 작품 정보와 회차 목록을 같이 표시해 다른 작품의 회차를 연결하지 않는다.
  const work = detail.data;
  return (
    <>
      <RequestState pending={detail.isLoading} error={detail.error} retry={() => { void detail.refetch(); }} />
      {work && (
        <ServiceCard>
          <ServiceText heading><NovelText value={work.title} fontSize={18} /></ServiceText>
          <ServiceText><NovelText value={work.author} /></ServiceText>
          <ServiceText><NovelText value={work.synopsis} /></ServiceText>
        </ServiceCard>
      )}
      {work?.episodes.length === 0 && <ServiceText>{t("표시할 회차가 없어요.", "表示できるエピソードがありません。")}</ServiceText>}
      {work?.episodes.map(episode => (
        <ActionRow key={episode.identifier} title={<NovelText value={episode.title} fontSize={16} />}
          description={t(episode.sequence + "화", "第" + episode.sequence + "話")} onPress={() => {
            router.push({ pathname: "/novels/reader", params: { platform, novel, episode: episode.identifier } });
          }} />
      ))}
      {work?.pageInfo?.prevPage != null && <Button secondary label={t("이전 목차", "前の目次")} onPress={() => setPage(work.pageInfo.prevPage!)} />}
      {work?.pageInfo?.nextPage != null && <Button secondary label={t("다음 목차", "次の目次")} onPress={() => setPage(work.pageInfo.nextPage!)} />}
    </>
  );
}
