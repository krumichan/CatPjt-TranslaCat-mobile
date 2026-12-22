import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, TextInput } from "react-native";

import { useAuth } from "@/auth/AuthProvider";

import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useAppTheme } from "@/ui/ThemeProvider";
import { useServiceCommand } from "../useServiceCommand";
import { useServiceQuery } from "../useServiceQuery";

type VoiceSession = { id: string; title: string | null; mode: "MIC" | "MEDIA" | "MEETING"; createdAt: string };
type VoiceSegment = { id: number; sourceText: string; translatedText: string | null; status?: string };
type Page<T, Cursor> = { items: T[]; nextCursor: Cursor | null };
const modeLabels = { MIC: "마이크", MEDIA: "미디어", MEETING: "회의" };

/** 저장된 세션과 발화 관리를 실시간 번역 화면과 별도로 제공한다. */
export default function VoiceHistoryScreen() {
  return (
    <ServicePage title="번역 이력" description="저장한 음성 번역 세션을 확인하세요.">
      <VoiceHistory />
    </ServicePage>
  );
}

// 저장된 세션을 페이지 단위로 조회하고 선택한 세션의 발화를 연다.
function VoiceHistory() {
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<VoiceSession | null>(null);
  const query = new URLSearchParams({ size: "20" });
  if (cursor !== null) query.set("cursor", cursor);
  // 선택한 세션 상세가 열려 있으면 목록 조회를 쉬고, 돌아올 때 지금 보고 있던 커서를 유지한다.
  const history = useServiceQuery<Page<VoiceSession, string>>(["voice", "history"], selected ? null : "/voice/sessions?" + query);

  if (selected) return <VoiceTranscript session={selected} onBack={() => setSelected(null)} />;
  return (
    <>
      <ServiceText heading>저장된 세션</ServiceText>
      <RequestState pending={history.isLoading} error={history.error} retry={() => { void history.refetch(); }} />
      {history.data?.items.length === 0 && <ServiceText>저장된 음성 번역이 없어요.</ServiceText>}
      {history.data?.items.map(item => (
        <ActionRow key={item.id} title={item.title || modeLabels[item.mode]} description={item.createdAt.slice(0, 10)}
          onPress={() => setSelected(item)} />
      ))}
      {history.data?.nextCursor && <Button label="다음 기록" secondary onPress={() => setCursor(history.data!.nextCursor)} />}
      {cursor !== null && <Button label="최신 기록" secondary onPress={() => setCursor(null)} />}
    </>
  );
}

// 선택한 세션의 발화와 해당 이력을 관리하는 동작을 제공한다.
function VoiceTranscript({ session, onBack }: { session: VoiceSession; onBack: () => void }) {
  const { sessionKey } = useAuth();
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const command = useServiceCommand();
  const [title, setTitle] = useState(session.title ?? "");
  const [editing, setEditing] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const base = "/voice/sessions/" + encodeURIComponent(session.id);
  const path = base + "/segments?size=50" + (cursor === null ? "" : "&cursor=" + cursor);
  const segments = useServiceQuery<Page<VoiceSegment, number>>(["voice", "segments"], path);
  return (
    <>
      <Button label="세션 목록" secondary onPress={onBack} />
      <ServiceText heading>{title || modeLabels[session.mode]}</ServiceText>
      {editing ? (
        <ServiceCard>
          <TextInput accessibilityLabel="음성 기록 이름" value={title} onChangeText={setTitle}
            editable={!command.busy} maxLength={80}
            style={{ minHeight: 46, borderColor: colors.line, borderWidth: 1, padding: 10, borderRadius: 10, color: colors.ink }} />
          <Button label="이름 저장" disabled={command.busy} onPress={() => {
            void command.run((api, signal) => api.request<VoiceSession>(base, {
              method: "PATCH", body: { title: title.trim() || null }, signal,
            }), async value => {
              // 저장한 이름을 확인한 뒤 화면과 목록을 갱신해 목록에서 이전 이름이 표시되지 않게 한다.
              setTitle(value.title ?? "");
              setEditing(false);
              await queryClient.invalidateQueries({ queryKey: ["services", sessionKey, "voice", "history"] });
            });
          }} />
          <Button secondary label="이름 편집 취소" disabled={command.busy} onPress={() => { setTitle(session.title ?? ""); setEditing(false); }} />
        </ServiceCard>
      ) : <Button secondary label="기록 이름 편집" disabled={command.busy} onPress={() => setEditing(true)} />}
      <Button secondary label="이 음성 기록 삭제" disabled={command.busy} onPress={() => {
        Alert.alert("음성 기록 삭제", "이 세션과 저장된 발화를 삭제할까요?", [
          { text: "취소", style: "cancel" },
          {
            text: "삭제", style: "destructive", onPress: () => {
              void command.run((api, signal) => api.request(base, { method: "DELETE", signal }), async () => {
                // 서버 삭제를 확인한 다음 캐시를 갱신하고, 삭제된 발화 화면에서 목록으로 돌아간다.
                await queryClient.invalidateQueries({ queryKey: ["services", sessionKey, "voice", "history"] });
                onBack();
              });
            }
          },
        ]);
      }} />
      <RequestState error={command.error} />
      <RequestState pending={segments.isLoading} error={segments.error} retry={() => { void segments.refetch(); }} />
      {segments.data?.items.length === 0 && <ServiceText>저장된 발화가 없어요.</ServiceText>}
      {segments.data?.items.map(item => (
        <ServiceCard key={item.id}>
          <ServiceText>{item.sourceText}</ServiceText>
          {item.translatedText && <ServiceText>{item.translatedText}</ServiceText>}
          {item.status === "TRANSLATION_FAILED" && <Button secondary label="이 발화 다시 번역" disabled={command.busy} onPress={() => {
            void command.run((api, signal) => api.request(base + "/segments/" + item.id + "/retry-translation", {
              method: "POST", signal,
            }), async () => { await segments.refetch(); });
          }} />}
        </ServiceCard>
      ))}
      {segments.data?.nextCursor != null && <Button label="다음 발화" secondary onPress={() => setCursor(segments.data!.nextCursor)} />}
      {cursor !== null && <Button label="첫 발화" secondary onPress={() => setCursor(null)} />}
    </>
  );
}
