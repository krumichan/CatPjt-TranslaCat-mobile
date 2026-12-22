import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { TextInput } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { runtime } from "@/config/runtime";
import { ActionRow, Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { LearningEntry, LearningRequestState } from "./LearningEntry";
import { localParagraphQa } from "./advancedWritingContracts";

type WritingType = "TRANSLATION" | "GUIDED" | "FREE";
const modes: Record<WritingType, string> = { TRANSLATION: "번역 작문", GUIDED: "조건 작문", FREE: "자유 작문" };
type Evaluation = {
  overall: number;
  explanation?: { originText: string; learningText: string };
  recommendedAnswers: string[];
  corrections: { original: string; corrected: string }[];
};
type WritingAttempt = {
  answerId: number; answer: string; evaluationStatus: "PENDING" | "SUCCESS" | "FAILED" | null; evaluation: Evaluation | null;
};
type WritingItem = {
  itemId: number; originText: string; keywords: string[]; providedFacts: string[]; requiredIntents: string[];
  responseConstraints: string[]; canSubmit: boolean; contentRevision?: string | null; attempts: WritingAttempt[];
};
type WritingSet = {
  dailySetId: number; learningDate: string; sentenceCount: number;
  status: "GENERATING" | "PARTIAL" | "READY" | "COMPLETED" | "FAILED"; items: WritingItem[];
};

const base = "/language-learning/writing/daily";

export default function WritingScreen() {
  return (
    <ServicePage title="쓰기 연습" description="오늘 문제에 답을 쓰고 계정에 저장된 피드백을 확인하세요.">
      <LearningEntry><WritingModes /></LearningEntry>
    </ServicePage>
  );
}

// 쓰기 유형과 검수 경로를 연다. 문단 검수는 로컬 QA가 허용된 환경에만 표시한다.
function WritingModes() {
  const router = useRouter();
  const [mode, setMode] = useState<WritingType | null>(null);
  if (mode) return <WritingPractice key={mode} mode={mode} onBack={() => setMode(null)} />;
  return (
    <>
      {(Object.keys(modes) as WritingType[]).map(value => (
        <ActionRow key={value} title={modes[value]} description="오늘의 쓰기 문제 열기" onPress={() => setMode(value)} />
      ))}
      <ActionRow title="검수 작문" description="검수한 다섯 문항과 참고 답안을 확인해요."
        onPress={() => router.push("/learning/curated-writing")} />
      {localParagraphQa(runtime.apiBaseUrl, runtime.environment) && (
        <ActionRow title="문단 작문 QA" description="로컬에서 문단 단위로 연습해요." onPress={() => router.push("/learning/paragraph-writing")} />
      )}
    </>
  );
}

// 현재 계정과 유형의 오늘 쓰기 세트를 표시한다. 답안·평가·생성 요청의 결과를 같은 세트에 반영한다.
function WritingPractice({ mode, onBack }: { mode: WritingType; onBack: () => void }) {
  const { api, sessionKey, isCurrentSession } = useAuth();
  const client = useQueryClient();
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const queryKey = ["services", sessionKey, "learning", "writing", mode];
  const today = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.request<WritingSet>(base + "?writingType=" + mode, { signal }),
    refetchOnWindowFocus: false,
    // 생성이나 평가가 진행 중일 때만 새 결과를 기다리고, 저장 요청 중에는 중복 조회를 멈춘다.
    refetchInterval: query => {
      const set = query.state.data;
      return !busy && !query.state.error && (set?.status === "GENERATING"
        || set?.items.some(item => item.attempts.at(-1)?.evaluationStatus === "PENDING")) ? 2500 : false;
    },
  });

  // 이 화면을 떠나면 해당 모드의 저장을 중단해 늦은 응답이 다음 화면에 영향을 주지 않게 한다.
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  // 답안 저장 또는 재처리 요청을 한 번에 하나 전송한다.
  // 답안을 보낼 때는 제공된 콘텐츠 리비전을 포함하고, 현재 세션이 소유한 성공·오류만 반영한다.
  async function save(path: string, body?: { answer: string; contentRevision?: string | null }) {
    if (pending.current) return;

    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      await api.request(path, { method: "POST", signal: controller.signal, body });

      // 쓰기 세트의 상태를 먼저 갱신하고 이력·대시보드에서 같은 결과를 다시 읽도록 표시한다.
      if (isCurrentSession(sessionKey) && pending.current === controller) {
        await today.refetch();
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning", "history"] });
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning", "dashboard"] });
      }
    } catch (failure) {
      if (isCurrentSession(sessionKey) && pending.current === controller) setError(failure);
    } finally {
      // 새 요청의 로딩 표시를 남기고, 자신이 소유한 상태만 종료한다.
      clearTimeout(timer);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  // 사용자가 선택한 문항을 우선해 제출 뒤에도 방금 저장한 피드백을 표시할 수 있게 한다.
  const set = today.data;
  const items = set?.items ?? [];
  const item = items.find(entry => entry.itemId === selected)
    ?? items.find(entry => entry.canSubmit)
    ?? items.at(0);
  const index = items.findIndex(entry => entry === item);
  return (
    <>
      <Button label="쓰기 목록" secondary onPress={onBack} />
      <ServiceText heading>{modes[mode]}</ServiceText>
      <LearningRequestState pending={today.isLoading} error={today.error} retry={() => { void today.refetch(); }} />
      <LearningRequestState error={error} />
      {set && <ServiceText>{set.learningDate} · 준비된 문항 {items.length}/{set.sentenceCount}</ServiceText>}
      {set?.status === "GENERATING" && <ServiceText>오늘 문제를 준비하고 있어요.</ServiceText>}
      {set && (set.status === "FAILED" || set.status === "PARTIAL") && (
        <Button label="문제 준비 다시 시도" secondary disabled={busy} onPress={() => {
          void save(base + "/" + set.dailySetId + "/retry-generation");
        }} />
      )}
      {item && (
        <WritingQuestion key={item.itemId + ":" + (item.contentRevision ?? "") + ":" + item.attempts.length}
          item={item} busy={busy} onSubmit={answer => {
            setSelected(item.itemId);
            void save(base + "/items/" + item.itemId + "/answers", { answer, contentRevision: item.contentRevision });
          }} onResume={() => { void save(base + "/items/" + item.itemId + "/evaluation/resume"); }} />
      )}
      {index > 0 && <Button secondary label="이전 문항" disabled={busy} onPress={() => setSelected(items[index - 1].itemId)} />}
      {index >= 0 && index + 1 < items.length && (
        <Button secondary label="다음 문항" disabled={busy} onPress={() => setSelected(items[index + 1].itemId)} />
      )}
    </>
  );
}

// 문항의 제약과 최근 평가를 표시한다. 제출 가능하면 앞뒤 공백을 제거한 답을 전달하고,
// 평가 실패 시에는 기존 답안 평가를 재개하도록 부모에 요청한다.
function WritingQuestion({ item, busy, onSubmit, onResume }: {
  item: WritingItem; busy: boolean; onSubmit: (value: string) => void; onResume: () => void;
}) {
  const [answer, setAnswer] = useState("");
  const { colors } = useAppTheme();

  // 서버의 최신 시도를 기준으로 제출 본문과 아직 끝나지 않은 평가, 재개 동작을 표시한다.
  const latest = item.attempts.at(-1);
  const constraints = [...item.providedFacts, ...item.requiredIntents, ...item.responseConstraints];
  return (
    <ServiceCard>
      <ServiceText heading>{item.originText}</ServiceText>
      {item.keywords.length > 0 && <ServiceText>키워드 · {item.keywords.join(" · ")}</ServiceText>}
      {constraints.map((line, index) => <ServiceText key={index}>{line}</ServiceText>)}
      {item.canSubmit && (
        <>
          <TextInput accessibilityLabel="쓰기 답안" placeholder="여기에 답을 작성하세요" placeholderTextColor={colors.muted}
            multiline textAlignVertical="top" editable={!busy} value={answer} onChangeText={setAnswer} maxLength={3000}
            style={{ minHeight: 120, padding: 12, borderColor: colors.line, borderWidth: 1, borderRadius: 10, color: colors.ink }} />
          <Button label="답안 제출" disabled={busy || !answer.trim()} onPress={() => onSubmit(answer.trim())} />
        </>
      )}
      {latest && <ServiceText>제출한 답안 · {latest.answer}</ServiceText>}
      {latest?.evaluationStatus === "PENDING" && <ServiceText>평가를 준비하고 있어요.</ServiceText>}
      {latest?.evaluationStatus === "FAILED" && <Button label="평가 다시 확인" secondary disabled={busy} onPress={onResume} />}
      {latest?.evaluation && (
        <>
          <ServiceText heading>평가 {latest.evaluation.overall}점</ServiceText>
          {latest.evaluation.explanation?.originText && <ServiceText>{latest.evaluation.explanation.originText}</ServiceText>}
          {latest.evaluation.corrections.map((correction, index) => (
            <ServiceText key={index}>{correction.original} → {correction.corrected}</ServiceText>
          ))}
          {latest.evaluation.recommendedAnswers.map((value, index) => <ServiceText key={index}>예시 · {value}</ServiceText>)}
        </>
      )}
    </ServiceCard>
  );
}
