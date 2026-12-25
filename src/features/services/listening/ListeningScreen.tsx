import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useFocusEffect } from "expo-router";
import { FlatList, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { serviceQueryKey, useServiceQuery } from "../useServiceQuery";
import { activeLine, applySavedMark, indexEpisodes, listeningQueue, type Episode, type ListeningTab, type Mark } from "./model";

const emptyEpisodes: Episode[] = [];
const emptyMarks: Mark[] = [];
const marksPath = "/listening/marks";
const marksKey = ["listening", "marks"] as const;

/** 로그인된 세션에서만 듣기 목록과 현재 재생 화면을 유지한다. */
export default function ListeningScreen() {
  const { t } = useAppLanguage();
  return (
    <ServicePage scene="listening" title={t("일본어 듣기", "日本語リスニング")}
      description={t("일상 대화와 방송을 자막과 함께 들어요.", "日常会話やラジオを字幕付きで楽しめます。")}>
      {header => <Library header={header} />}
    </ServicePage>
  );
}

/** 가상 목록의 머리글에 플레이어를 둔다. 표시 목록을 갱신해도 선택 회차와 재생 위치는 유지한다. */
function Library({ header }: { header: ReactNode }) {
  const { t } = useAppLanguage();
  const { sessionKey, isCurrentSession } = useAuth();
  const queryClient = useQueryClient();
  const catalog = useServiceQuery<Episode[]>(["listening", "catalog"], "/listening/catalog");
  const marks = useServiceQuery<Mark[] | null>(marksKey, marksPath);
  const command = useServiceCommand();
  const [selected, select] = useState<{ id: string; line: number; revision: number }>();
  const [tab, setTab] = useState<ListeningTab>("all");

  // 카탈로그 갱신 때에만 색인을 다시 만들고, 임시 목록은 현재 탭과 표시 변경에 맞춰 계산한다.
  const episodes = catalog.data ?? emptyEpisodes;
  const items = marks.data ?? emptyMarks;
  const byId = useMemo(() => indexEpisodes(episodes), [episodes]);
  const current = (selected && byId.get(selected.id)) ?? episodes[0];
  const start = current && selected && current.id === selected.id && current.lines[selected.line] ? selected.line : 0;
  const queue = useMemo(() => listeningQueue(tab, episodes, byId, items), [tab, episodes, byId, items]);

  // 서버가 수락한 최종값만 현재 계정 캐시에 적용한다. 실패한 쓰기는 기존 목록을 보존한다.
  function update(mark: Mark, enabled: boolean) {
    const queryKey = serviceQueryKey(sessionKey, marksKey, marksPath);
    void command.run((api, signal) => api.request(marksPath, {
      method: "PUT", body: { ...mark, enabled }, signal,
    }), async () => {
      // 저장 전의 GET 응답이 새 표시를 덮지 못하게 한다. 이후 정상 재조회는 서버와 다시 동기화한다.
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (isCurrentSession(sessionKey)) {
        queryClient.setQueryData<Mark[] | null>(queryKey, previous => applySavedMark(previous, mark, enabled));
      }
    });
  }

  // 같은 회차 안의 다른 대사로 이동해도 새 시작 위치를 적용한다.
  function choose(id: string, line: number) {
    select(previous => ({ id, line, revision: (previous?.revision ?? 0) + 1 }));
  }

  return (
    <FlatList data={queue} keyExtractor={({ entry, line }) => entry.id + ":" + line}
      contentContainerStyle={{ paddingBottom: 32 }}
      ListHeaderComponent={(
        <View style={{ gap: 12, paddingBottom: 12 }}>
          {header}
          <RequestState pending={catalog.isPending} error={catalog.error} retry={() => void catalog.refetch()} />
          <RequestState error={marks.error || command.error} retry={() => void marks.refetch()} />
          {current?.audio && current.lines.length > 0 && current.audio.startsWith("https://") && (
            <ListeningPlayer key={current.id + ":" + (selected?.revision ?? 0)}
              episode={current} start={start} marks={items} onMark={update}
              busy={command.busy || marks.isFetching || !marks.isSuccess} />
          )}
          {current && !current.audio && <ServiceText>{t("음원을 준비하고 있어요.", "音源を準備中です。")}</ServiceText>}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button secondary={tab !== "all"} label={t("전체", "すべて")} onPress={() => setTab("all")} />
            <Button secondary={tab !== "saved"} label={t("보관함", "保存済み")} onPress={() => setTab("saved")} />
            <Button secondary={tab !== "rewind"} label={t("다시 듣기", "聞き直す")} onPress={() => setTab("rewind")} />
          </View>
        </View>
      )}
      ListEmptyComponent={catalog.isSuccess
        ? <ServiceText>{t("아직 항목이 없어요.", "まだ項目がありません。")}</ServiceText> : undefined}
      renderItem={({ item: { entry, line } }) => (
        <View style={{ marginBottom: 12 }}>
          <Button secondary label={tab === "all" ? entry.level + " · " + entry.title : entry.lines[line].ja}
            onPress={() => choose(entry.id, line)} />
        </View>
      )}
    />
  );
}

type PlayerProps = {
  episode: Episode;
  start: number;
  marks: Mark[];
  busy: boolean;
  onMark: (mark: Mark, enabled: boolean) => void;
};

/** 앱을 배경으로 보내도 현재 회차는 유지하고 다른 화면으로 이동하면 정지한다. */
function ListeningPlayer({ episode, start, marks, busy, onMark }: PlayerProps) {
  const { t } = useAppLanguage();
  const player = useAudioPlayer(episode.audio!, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [caption, setCaption] = useState<"ja" | "dual" | "off">("ja");
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  const [initial, setInitial] = useState(true);
  const generation = useRef(0);
  const index = initial ? start : activeLine(episode, status.currentTime);
  const line = episode.lines[index];

  // 화면 이동 후 완료된 비동기 seek가 음원을 재시작하지 않게 한다.
  useFocusEffect(useCallback(() => {
    active.current = true;
    return () => {
      active.current = false;
      generation.current++;
      player.pause();
      player.setActiveForLockScreen(false);
    };
  }, [player]));

  // 이동한 대사 또는 마지막으로 멈춘 위치에서 재생한다.
  async function play(target?: number, rate = 1) {
    const ticket = ++generation.current;
    setFailed(false);
    try {
      await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, allowsRecording: false });
      if (!active.current || generation.current !== ticket) return;

      // 표시한 대사부터 시작할 때에는 재생 전에 위치를 맞춘다.
      const seek = target ?? (initial ? start : status.didJustFinish ? 0 : undefined);
      if (seek !== undefined) await player.seekTo(episode.lines[seek].startMs / 1000, 0, 0);
      if (!active.current || generation.current !== ticket) return;
      setInitial(false);
      setMore(false);
      player.setPlaybackRate(rate);
      player.setActiveForLockScreen(true, { title: episode.title, artist: "TranslaCat Listening" });
      player.play();
    } catch {
      if (active.current && generation.current === ticket) setFailed(true);
    }
  }

  return (
    <ServiceCard>
      <ServiceText heading>{episode.title}</ServiceText>
      <ServiceText>{line.speaker} · {index + 1} / {episode.lines.length}</ServiceText>
      {(caption !== "off" || more) && <ServiceText heading>{line.ja}</ServiceText>}
      {more && <ServiceText>{line.reading}</ServiceText>}
      {(caption === "dual" || more) && <ServiceText>{line.ko}</ServiceText>}
      {more && line.term && <ServiceText>{line.term} · {line.note}</ServiceText>}
      {(failed || status.playbackState === "error") && <ServiceText>{t("재생할 수 없어요.", "再生できません。")}</ServiceText>}
      <Button disabled={!status.isLoaded} label={status.playing ? t("일시정지", "一時停止") : t("재생", "再生")}
        onPress={() => status.playing ? player.pause() : void play()} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button secondary disabled={!index} label={t("이전", "前")} onPress={() => void play(index - 1)} />
        <Button secondary label={t("반복", "もう一度")} onPress={() => void play(index)} />
        <Button secondary label="0.8×" onPress={() => void play(index, 0.8)} />
        <Button secondary disabled={index >= episode.lines.length - 1} label={t("다음", "次")}
          onPress={() => void play(index + 1)} />
        <Button secondary label={t("뭐라고 했지?", "何て言った？")} onPress={() => {
          generation.current++;
          player.pause();
          setMore(!more);
        }} />
        <Button secondary label={t("자막", "字幕") + " · " + caption}
          onPress={() => setCaption(caption === "ja" ? "dual" : caption === "dual" ? "off" : "ja")} />
      </View>
      {(["saved", "rewind"] as const).map(kind => {
        const enabled = marks.some(m => m.episode === episode.id && m.line === index && m.kind === kind);
        const label = kind === "saved" ? t("보관함", "保存済み") : t("다시 듣기", "聞き直す");
        return <Button key={kind} secondary disabled={busy} label={(enabled ? "✓ " : "+ ") + label}
          onPress={() => onMark({ episode: episode.id, line: index, kind }, !enabled)} />;
      })}
    </ServiceCard>
  );
}
