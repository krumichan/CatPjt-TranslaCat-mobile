import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useAuth } from "@/auth/AuthProvider";
import type { ChatLanguageSettings, ChatMessage } from "@/domain/chat/types";
import type { RubyRun } from "@/ui/RubyText";

import { batchReadingTexts, japaneseTranslationText, translationRubyRuns } from "./translationReadings";

/** 가시 구간에 있는 이용 가능한 일본어 번역의 읽기 정보를 요청한다. 계정·방이 바뀐 값과 원문이 맞지 않는 응답은 표시하지 않는다. */
export function useChatTranslationReadings(roomId: string, enabled: boolean, visibleIds: string[],
  messages: ChatMessage[], language: ChatLanguageSettings | null) {
  const { api, sessionKey } = useAuth();
  const texts = useMemo(() => {
    if (!enabled) return [];

    const visible = new Set(visibleIds);
    const selected = messages.filter(message => visible.has(message.id))
      .map(message => japaneseTranslationText(message, language))
      .filter((text): text is string => text !== null);
    return [...new Set(selected)];
  }, [enabled, language, messages, visibleIds]);

  // 화면 이동으로 대상 문장이 바뀔 때 같은 방과 계정의 읽기만 임시로 유지한다.
  const query = useQuery<Map<string, RubyRun[]>>({
    queryKey: ["chat-translation-readings", sessionKey, roomId, texts],
    enabled: enabled && texts.length > 0,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === sessionKey
      && previousQuery?.queryKey[2] === roomId ? previous : undefined,
    queryFn: async ({ signal }) => {
      const readings = new Map<string, RubyRun[]>();
      for (const batch of batchReadingTexts(texts)) {
        const response = await api.request<unknown>("/text-readings/japanese", {
          method: "POST", body: { texts: batch }, signal,
        });
        // 요청과 응답의 인덱스가 어긋나면 문장에 잘못된 읽기를 붙일 수 있으므로 그 묶음을 건너뛴다.
        if (!Array.isArray(response) || response.length !== batch.length) continue;

        batch.forEach((text, index) => {
          const runs = translationRubyRuns(text, response[index]);
          if (runs) readings.set(text, runs);
        });
      }
      return readings;
    },
  });
  return enabled ? query.data : undefined;
}
