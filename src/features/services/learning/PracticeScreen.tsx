import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { LearningEntry } from "./LearningEntry";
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
type TodayStatus = { mode: string; answeredCount: number; questionCount: number };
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

export default function PracticeScreen() {
  const params = useLocalSearchParams<{ domain?: string; focus?: string }>();
  const { t } = useAppLanguage();
  const domain: Domain = params.domain === "VOCABULARY" ? "VOCABULARY" : "READING";
  const contextOnly = domain === "READING" && params.focus === "context";
  const title = contextOnly ? t("문맥 연습", "文脈練習") : domain === "READING" ? t("읽기 연습", "読解練習") : t("어휘 연습", "語彙練習");
  return (
    <ServicePage title={title}
      description="오늘 문제를 풀고 서버에 저장된 결과를 확인하세요.">
      <LearningEntry><PracticeModes key={domain + ":" + contextOnly} domain={domain} contextOnly={contextOnly} /></LearningEntry>
    </ServicePage>
  );
}

function PracticeModes({ domain, contextOnly }: { domain: Domain; contextOnly: boolean }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const availability = useServiceQuery<Availability[]>(["learning", "reading-availability"],
    domain === "READING" && !mode ? base + "/today/availability" : null);
  const today = useServiceQuery<TodayStatus[]>(["learning", "practice-status"],
    base + "/today/status?domain=" + domain);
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
      const previous = client.getQueryData<PracticeSet>(key);
      return api.request<PracticeSet>(
        previous ? base + "/sets/" + previous.practiceSetId : base + "/today?" + new URLSearchParams({ domain, mode }), { signal });
    },
    refetchInterval: item => !item.state.error && pending(item.state.data) ? 2000 : false,
    refetchOnWindowFocus: false,
  });
  const set = query.data;
  useEffect(() => () => {
    operation.current?.abort();
    operation.current = null;
  }, []);

  // 문제 이동 이후 늦은 저장 응답도 원래 세트만 갱신한다.
  async function save(path: string, body?: { answer: string[] }) {
    if (operation.current || !set) return;
    const abort = new AbortController();
    operation.current = abort;
    setBusy(true);
    setError(null);
    const timer = setTimeout(() => abort.abort(), 60_000);
    try {
      await api.request(path, { method: "POST", body, signal: abort.signal });
      if (isCurrentSession(sessionKey) && operation.current === abort) {
        await query.refetch();
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning", "dashboard"] });
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning", "history"] });
      }
    } catch (failure) {
      if (isCurrentSession(sessionKey) && operation.current === abort) setError(failure);
    } finally {
      clearTimeout(timer);
      if (operation.current === abort) {
        operation.current = null;
        setBusy(false);
      }
    }
  }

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

function Question({ question, busy, onSubmit }: {
  question: PracticeQuestion; busy: boolean; onSubmit: (answer: string[]) => void;
}) {
  const [answer, setAnswer] = useState<string[]>([]);
  const ordering = question.questionType === "ORDERING";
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
