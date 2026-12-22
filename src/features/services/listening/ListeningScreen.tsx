import { useCallback, useRef, useState } from "react";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useFocusEffect } from "expo-router";
import { View } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { useServiceQuery } from "../useServiceQuery";
import { activeLine, type Episode, type Mark } from "./model";

/** 로그인된 세션에서만 듣기 목록과 현재 재생 화면을 유지한다. */
export default function ListeningScreen() {
  const { t } = useAppLanguage();
  const enabled = process.env.EXPO_PUBLIC_LISTENING_ENABLED === "true";
  return (
    <ServicePage scene="listening" title={t("일본어 듣기", "日本語リスニング")}
      description={t("일상 대화와 방송을 자막과 함께 들어요.", "日常会話やラジオを字幕付きで楽しめます。")}>
      {enabled ? <Library /> : <ServiceText>{t("준비 중이에요.", "準備中です。")}</ServiceText>}
    </ServicePage>
  );
}

/** 저장 목록을 새로 읽어도 현재 재생 위치를 유지한다. */
function Library() {
  const { t } = useAppLanguage();
  const catalog = useServiceQuery<Episode[]>(["listening", "catalog"], "/listening/catalog");
  const marks = useServiceQuery<Mark[]>(["listening", "marks"], "/listening/marks");
  const command = useServiceCommand();
  const [selected, select] = useState<{ id: string; line: number; revision: number }>();
  const [tab, setTab] = useState<"all" | "saved" | "rewind">("all");
  const episodes = catalog.data ?? [];
  const current = episodes.find(item => item.id === selected?.id) ?? episodes[0];
  const items = marks.data ?? [];

  // 표시 여부의 최종값을 보내고 성공 후 서버 목록으로 교체한다.
  function update(mark: Mark, enabled: boolean) {
    void command.run((api, signal) => api.request("/listening/marks", {
      method: "PUT", body: { ...mark, enabled }, signal,
    }), async () => { await marks.refetch(); });
  }

  // 같은 회차 안의 다른 대사로 이동해도 새 시작 위치를 적용한다.
  function choose(id: string, line: number) {
    select(previous => ({ id, line, revision: (previous?.revision ?? 0) + 1 }));
  }

  const queue = tab === "all" ? episodes.map(entry => ({ entry, line: 0 })) : items.flatMap(mark => {
    const entry = episodes.find(item => item.id === mark.episode);
    return mark.kind === tab && entry?.lines[mark.line] ? [{ entry, line: mark.line }] : [];
  });

  return (
    <>
      <RequestState pending={catalog.isPending} error={catalog.error} retry={() => void catalog.refetch()} />
      <RequestState error={marks.error || command.error} retry={() => void marks.refetch()} />
      {current?.audio && current.audio.startsWith("https://") &&
        <ListeningPlayer key={current.id + ":" + (selected?.revision ?? 0)}
          episode={current} start={selected?.line ?? 0} marks={items} onMark={update}
          busy={command.busy || marks.isFetching || marks.isError} />}
      {current && !current.audio && <ServiceText>{t("음원을 준비하고 있어요.", "音源を準備中です。")}</ServiceText>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button secondary={tab !== "all"} label={t("전체", "すべて")} onPress={() => setTab("all")} />
        <Button secondary={tab !== "saved"} label={t("보관함", "保存済み")} onPress={() => setTab("saved")} />
        <Button secondary={tab !== "rewind"} label={t("다시 듣기", "聞き直す")} onPress={() => setTab("rewind")} />
      </View>
      {!queue.length && catalog.isSuccess && <ServiceText>{t("아직 항목이 없어요.", "まだ項目がありません。")}</ServiceText>}
      {queue.map(({ entry, line }) => <Button key={entry.id + ":" + line} secondary
        label={tab === "all" ? entry.level + " · " + entry.title : entry.lines[line].ja}
        onPress={() => choose(entry.id, line)} />)}
    </>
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
