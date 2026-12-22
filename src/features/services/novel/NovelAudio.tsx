import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/ui/components";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { RubyText } from "@/ui/RubyText";
import { segmentRuns } from "./displayText";
import { ServiceText } from "../ServicePage";
import { playServiceAudio } from "../serviceAudio";
import type { NovelLanguage, NovelSegment, NovelTargetLanguage } from "./contracts";
import { novelTranslation } from "./translationLanguage";

type AudioPart = {
  revision: string; segmentId: string; language: NovelLanguage; targetLanguage?: NovelTargetLanguage;
  partIndex: number; partCount: number; provider: string; contentType: string; audioBase64: string;
};

/**
 * 현재 회차의 읽을 수 있는 문장과 한 문장 또는 연속 낭독 동작을 표시한다.
 * 화면 포커스를 잃으면 재생을 취소한다. 표시할 문장이 없으면 렌더링하지 않는다.
 */
export function NovelAudio({ base, revision, target, segments }: {
  base: string; revision: string; target: NovelTargetLanguage; segments: NovelSegment[];
}) {
  const { api, sessionKey, isCurrentSession } = useAuth();
  const pending = useRef<AbortController | null>(null);
  const [position, setPosition] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { t } = useAppLanguage();
  const available = segments.filter(segment => segment.plainJa.trim());
  const segment = available[Math.min(position, available.length - 1)];
  useFocusEffect(useCallback(() => () => {
    pending.current?.abort();
    pending.current = null;
    setActive(null);
  }, []));

  // 현재 문장 또는 이어지는 문장을 재생한다. 진행 중인 요청은 유지하고 새 낭독을 시작하지 않는다.
  async function read(language: NovelLanguage, continuous: boolean) {
    if (!segment || pending.current) return;

    // 요청과 실제 재생에 같은 취소 신호를 전달하고, 이 요청이 보유한 화면 상태만 정리한다.
    const controller = new AbortController();
    pending.current = controller;
    setFailed(false);
    setActive(segment.id);
    const signal = controller.signal;

    try {
      // 연속 낭독은 요청 언어로 읽을 수 있는 문장까지만 이어간다.
      const queue = continuous ? available.slice(position) : [segment];
      for (const item of queue) {
        if (signal.aborted || !isCurrentSession(sessionKey)) return;
        if (language !== "ja" && (item.status !== "SUCCEEDED" || !novelTranslation(item, target))) break;

        setActive(item.id);

        // 각 음원 조각이 현재 회차, 문장, 언어와 일치하는 경우에만 재생한다.
        let parts = 1;
        for (let index = 0; index < parts; index += 1) {
          const dto = await api.request<AudioPart>(base + "/audio", {
            method: "POST",
            body: { revision, segmentId: item.id, language, partIndex: index, targetLanguage: target },
            signal,
          });
          if (!dto
            || dto.revision !== revision
            || dto.segmentId !== item.id
            || dto.language !== language
            || (dto.targetLanguage !== undefined && dto.targetLanguage !== target)
            || dto.partIndex !== index
            || !Number.isInteger(dto.partCount)
            || dto.partCount < 1
            || dto.partCount > 32
            || (index > 0 && dto.partCount !== parts)
            || dto.provider?.toLowerCase() !== "openai"
            || !["audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp3"].includes(dto.contentType)
            || typeof dto.audioBase64 !== "string"
            || !dto.audioBase64
            || dto.audioBase64.length > 12_000_000) {
            throw new Error("INVALID_NOVEL_AUDIO");
          }

          // 응답이 계약을 통과하면 이 조각이 끝날 때까지 기다렸다가 다음 조각을 요청한다.
          parts = dto.partCount;
          const data = Uint8Array.from(atob(dto.audioBase64), value => value.charCodeAt(0));
          await playServiceAudio({
            data: data.buffer,
            extension: dto.contentType.endsWith("wav") ? "wav" : "mp3",
            contentType: dto.contentType
          }, signal);
        }
      }
    } catch {
      if (!signal.aborted && pending.current === controller) setFailed(true);
    } finally {
      // 포커스가 돌아와 다른 요청을 시작했으면 이전 요청의 완료로 그 상태를 지우지 않는다.
      if (pending.current === controller) {
        pending.current = null;
        setActive(null);
      }
    }
  }

  if (!segment) return null;

  const translated = segment.status === "SUCCEEDED" && !!novelTranslation(segment, target);
  return (
    <>
      <ServiceText heading>{t("낭독", "読み上げ")}</ServiceText>
      <ServiceText>{position + 1}/{available.length} · <RubyText runs={segmentRuns(segment)} /></ServiceText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button secondary label={t("이전 문장", "前の文")} disabled={!!active || position === 0} onPress={() => setPosition(position - 1)} />
        <Button secondary label={t("다음 문장", "次の文")} disabled={!!active || position + 1 >= available.length} onPress={() => setPosition(position + 1)} />
      </View>
      {active ? <Button secondary label={t("낭독 중지", "読み上げを停止")} onPress={() => pending.current?.abort()} /> : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button secondary label={t("일본어 듣기", "日本語を聞く")} onPress={() => { void read("ja", false); }} />
          <Button secondary label={t("번역 듣기", "翻訳を聞く")} disabled={!translated} onPress={() => { void read(target, false); }} />
          <Button secondary label={t("여기부터 원문 듣기", "ここから原文を聞く")} onPress={() => { void read("ja", true); }} />
          <Button secondary label={t("여기부터 번역 듣기", "ここから翻訳を聞く")} disabled={!translated} onPress={() => { void read(target, true); }} />
        </View>
      )}
      {failed && <ServiceText>{t("낭독 음원을 재생하지 못했어요. 다시 시도해 주세요.", "音声を再生できませんでした。再試行してください。")}</ServiceText>}
    </>
  );
}
