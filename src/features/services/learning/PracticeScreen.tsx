import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { LearningEntry } from "./LearningEntry";
import { resumeMode, type TodayStatus } from "./resume";
import { useServiceQuery } from "../useServiceQuery";

type Domain = "READING" | "VOCABULARY";
const modes = {
  COMPREHENSION: "내용 이해",
  STRUCTURE: "문장 구조",
  CONTEXT_INFERENCE: "문맥 추론",
  CONTEXTUAL_CHOICE: "문맥에 맞는 어휘",
};
type Mode = keyof typeof modes;
type Availability = { mode: Mode; generationAvailable: boolean };
type PracticeQuestion = {
  questionId: number;
  questionType: "SINGLE_CHOICE" | "ORDERING";
  passageText: string | null;
  prompt: string;
  options: { key: string; text: string }[];
  answered: boolean;
  correct: boolean;
  canRetry: boolean;
  attempts: { attemptId: number; answer: string[]; correct: boolean; official: boolean }[];
  correctAnswer: string[];
  evidenceText: string | null;
  explanationOrigin: string | null;
  explanationLearning: string | null;
};
type PracticeSet = {
  practiceSetId: number;
  domain: Domain;
  status: "ACTIVE" | "COMPLETED";
  generationStatus?: "PENDING" | "GENERATING" | "READY" | "PARTIAL" | "FAILED";
  questionCount: number;
  answeredCount: number;
  officialScore: number | null;
  questions: PracticeQuestion[];
};

const base = "/language-learning/practice";
const pending = (set: PracticeSet | undefined) => set?.generationStatus === "PENDING" || set?.generationStatus === "GENERATING";

/** 경로의 영역과 초점에 맞는 서버 연습을 연다. 알 수 없는 영역 값은 읽기 연습으로 처리한다. */
export default function PracticeScreen() {
  const params = useLocalSearchParams<{ domain?: string; focus?: string; resume?: string }>();
  const { t } = useAppLanguage();
  const domain: Domain = params.domain === "VOCABULARY" ? "VOCABULARY" : "READING";
  const contextOnly = domain === "READING" && params.focus === "context";
  const title = contextOnly ? t("문맥 연습", "文脈練習") : domain === "READING" ? t("읽기 연습", "読解練習") : t("어휘 연습", "語彙練習");
  return (
    <ServicePage title={title}
      description="오늘 문제를 풀고 서버에 저장된 결과를 확인하세요.">
      <LearningEntry><PracticeEntry key={domain + ":" + contextOnly} domain={domain} contextOnly={contextOnly}
        requested={typeof params.resume === "string" ? params.resume : undefined} /></LearningEntry>
    </ServicePage>
  );
}

// 이어서 풀기를 선택한 경우에만 오늘 세트가 확인될 때까지 초기 모드 결정을 보류한다.
function PracticeEntry({ domain, contextOnly, requested }: {
  domain: Domain; contextOnly: boolean; requested?: string;
}) {
  const today = useServiceQuery<TodayStatus[]>(["learning", "practice-status"],
    base + "/today/status?domain=" + domain);
  if (requested && today.isPending) return <RequestState pending />;

  const next = requested && today.isSuccess ? resumeMode(domain, today.data, requested) : undefined;
  const initial = next && (next === "CONTEXT_INFERENCE") === contextOnly ? next : null;
  return <PracticeModes domain={domain} contextOnly={contextOnly} today={today} initial={initial} />;
}

// 홈의 요청은 초기값으로만 사용해 목록으로 돌아왔을 때 이전 세트를 다시 열지 않는다.
function PracticeModes({ domain, contextOnly, today, initial }: {
  domain: Domain;
  contextOnly: boolean;
  today: ReturnType<typeof useServiceQuery<TodayStatus[]>>;
  initial: Mode | null;
}) {
  const [mode, setMode] = useState<Mode | null>(initial);
  const availability = useServiceQuery<Availability[]>(["learning", "reading-availability"],
    domain === "READING" && !mode ? base + "/today/availability" : null);

  // 잠시 생성할 수 없는 모드여도 오늘 세트가 이미 존재하면 이어서 풀 수 있게 유지한다.
  const readingModes: Mode[] = contextOnly ? ["CONTEXT_INFERENCE"] : ["COMPREHENSION", "STRUCTURE"];
  const available: Mode[] = domain === "VOCABULARY" ? ["CONTEXTUAL_CHOICE"] : readingModes.filter(value =>
    availability.data?.some(entry => entry.mode === value && entry.generationAvailable)
    || today.data?.some(entry => entry.mode === value));

  if (mode) return <PracticeSession key={mode} domain={domain} mode={mode} onBack={() => {
    setMode(null);
    void today.refetch();
  }} />;
  return (
    <>
      {domain === "READING" && <RequestState pending={availability.isLoading} error={availability.error}
        retry={() => { void availability.refetch(); }} />}
      <RequestState pending={today.isLoading} error={today.error} retry={() => { void today.refetch(); }} />
      {!availability.isLoading && !today.isLoading && !availability.error && !today.error && !available.length && (
        <ServiceText>{contextOnly ? "현재 열 수 있는 문맥 연습이 없어요." : "현재 열 수 있는 읽기 연습이 없어요."}</ServiceText>
      )}
      {available.map(value => {
        const progress = today.data?.find(item => item.mode === value);
        return (
          <ActionRow key={value} title={modes[value]}
            description={progress ? progress.answeredCount + "/" + progress.questionCount + "문제" : "오늘의 연습 시작"}
            onPress={() => setMode(value)} />
        );
      })}
    </>
  );
}

// 현재 계정·영역·모드의 연습 묶음을 연다. 답안과 생성 재시도를 서버에 보내고 결과를 갱신한다.
function PracticeSession({ domain, mode, onBack }: { domain: Domain; mode: Mode; onBack: () => void }) {
  const { api, sessionKey, isCurrentSession } = useAuth();
  const client = useQueryClient();
  const [questionId, setQuestionId] = useState<number | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const operation = useRef<AbortController | null>(null);
  const key = ["services", sessionKey, "learning", "practice", domain, mode];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => {
      // 세트 ID를 받은 뒤에는 그 ID로 조회해 아직 생성 중인 같은 세트를 추적한다.
      const previous = client.getQueryData<PracticeSet>(key);
      return api.request<PracticeSet>(
        previous ? base + "/sets/" + previous.practiceSetId : base + "/today?" + new URLSearchParams({ domain, mode }), { signal });
    },
    refetchInterval: item => !item.state.error && pending(item.state.data) ? 2000 : false,
    refetchOnWindowFocus: false,
  });
  const set = query.data;

  // 목록으로 돌아가거나 모드가 바뀌면 이 세션에서 시작한 저장 요청을 중단한다.
  useEffect(() => () => {
    operation.current?.abort();
    operation.current = null;
  }, []);

  // 활성 세트에 답안 또는 생성 재시도를 한 번에 하나 보낸다.
  // 같은 로그인 세션과 요청이 유지될 때만 오류를 표시하거나 연습과 관련 목록을 갱신한다.
  async function save(path: string, body?: { answer: string[] }) {
    if (operation.current || !set) return;

    const abort = new AbortController();
    operation.current = abort;
    setBusy(true);
    setError(null);
    const timer = setTimeout(() => abort.abort(), 60_000);
    try {
      await api.request(path, { method: "POST", body, signal: abort.signal });

      // 원래 세트의 진행도를 먼저 받은 뒤 재사용되는 대시보드·이력 캐시를 무효화한다.
      if (isCurrentSession(sessionKey) && operation.current === abort) {
        await query.refetch();
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning", "practice-status"] });
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning", "dashboard"] });
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning", "history"] });
      }
    } catch (failure) {
      if (isCurrentSession(sessionKey) && operation.current === abort) setError(failure);
    } finally {
      // 이전 요청의 종료가 새 요청의 표시 상태를 지우지 않도록 소유 여부를 확인한다.
      clearTimeout(timer);
      if (operation.current === abort) {
        operation.current = null;
        setBusy(false);
      }
    }
  }

  // 사용자가 보고 있던 문항을 유지해 제출 결과를 바로 볼 수 있게 한다.
  const questions = set?.questions ?? [];
  const question = questions.find(item => item.questionId === questionId)
    ?? questions.find(item => !item.answered)
    ?? questions.at(0);
  const index = questions.findIndex(item => item === question);
  return (
    <>
      <Button label="연습 목록" secondary onPress={onBack} />
      <ServiceText heading>{modes[mode]}</ServiceText>
      <RequestState pending={query.isLoading} error={query.error} retry={() => { void query.refetch(); }} />
      <RequestState error={error} />
      {set && (
        <>
          <ServiceText>{set.answeredCount}/{set.questionCount}문제 · 공식 점수 {set.officialScore ?? "–"}</ServiceText>
          {pending(set) && <ServiceText>다음 문제를 준비 중이에요.</ServiceText>}
          {(set.generationStatus === "FAILED" || set.generationStatus === "PARTIAL") && !pending(set) && (
            <Button secondary label="문제 준비 다시 시도" disabled={busy}
              onPress={() => { void save(base + "/sets/" + set.practiceSetId + "/retry-generation"); }} />
          )}
          {question && <Question key={question.questionId + ":" + question.attempts.length} question={question} busy={busy}
            onSubmit={answer => {
              setQuestionId(question.questionId);
              void save(base + "/questions/" + question.questionId + "/answers", { answer });
            }} />}
          {index > 0 && <Button secondary label="이전 문제" disabled={busy} onPress={() => setQuestionId(questions[index - 1].questionId)} />}
          {index >= 0 && index + 1 < questions.length && (
            <Button secondary label="다음 문제" disabled={busy} onPress={() => setQuestionId(questions[index + 1].questionId)} />
          )}
        </>
      )}
    </>
  );
}

// 단일 문항의 선택 답안과 저장된 채점을 표시한다.
// 선택형은 하나, 순서형은 전체 보기를 선택했을 때 선택 키 배열을 부모에 전달한다.
function Question({ question, busy, onSubmit }: {
  question: PracticeQuestion; busy: boolean; onSubmit: (answer: string[]) => void;
}) {
  const [answer, setAnswer] = useState<string[]>([]);
  const ordering = question.questionType === "ORDERING";
  // 공식 정답자는 잠그고 오답 재제출 여부는 서버가 준 문항 상태를 따른다.
  const editable = !question.correct && (!question.answered || question.canRetry);
  return (
    <ServiceCard>
      {question.passageText && <ServiceText>{question.passageText}</ServiceText>}
      <ServiceText heading>{question.prompt}</ServiceText>
      {ordering && editable && <ServiceText>선택한 순서대로 답이 제출돼요.</ServiceText>}
      {question.options.map(option => {
        const rank = answer.indexOf(option.key);
        return (
          <Button key={option.key} label={ordering && rank >= 0 ? (rank + 1) + ". " + option.text : option.text}
            secondary={rank < 0} disabled={!editable || busy} onPress={() => {
              if (!ordering) setAnswer([option.key]);
              else setAnswer(rank < 0 ? [...answer, option.key] : answer.filter(key => key !== option.key));
            }} />
        );
      })}
      {editable && <Button label={question.answered ? "다시 답 제출" : "답 제출"}
        disabled={busy || answer.length !== (ordering ? question.options.length : 1)} onPress={() => onSubmit(answer)} />}
      {question.answered && (
        <>
          <ServiceText>{question.correct ? "정답이에요." : "오답이에요."}</ServiceText>
          {question.evidenceText && <ServiceText>{question.evidenceText}</ServiceText>}
          {question.explanationOrigin && <ServiceText>{question.explanationOrigin}</ServiceText>}
          {question.explanationLearning && <ServiceText>{question.explanationLearning}</ServiceText>}
        </>
      )}
    </ServiceCard>
  );
}
