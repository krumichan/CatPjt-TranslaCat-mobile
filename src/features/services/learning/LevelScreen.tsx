import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TextInput } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { appendRecording, AudioClip, VoiceAnswer, type VoiceRecording } from "../ServiceAudioControls";
import { useServiceCommand } from "../useServiceCommand";
import { LearningEntry, LearningRequestState } from "./LearningEntry";
import { useServiceQuery } from "../useServiceQuery";
import type {
  LevelTestAnswerResult, LevelTestQuestion, LevelTestResult, LevelTestSession, LevelTestStatus,
} from "./levelContracts";

const base = "/language-learning/level-test";
const labels = { vocabulary: "어휘", grammar: "문법", reading: "읽기", listening: "듣기", writing: "쓰기", speaking: "말하기" };
type PastResult = Pick<LevelTestResult, "sessionId" | "overallScore" | "proficiencyBand" | "completedAt">;
const bands = { FOUNDATION: "입문", BASIC: "기초", INTERMEDIATE: "중급", UPPER_INTERMEDIATE: "중상급", ADVANCED: "고급" };

export default function LevelScreen() {
  return (
    <ServicePage title="레벨 테스트" description="어휘부터 말하기까지 현재 학습 수준을 확인하세요.">
      <LearningEntry settingsOnly><LevelHome /></LearningEntry>
    </ServicePage>
  );
}

// 현재 수준과 테스트 이력을 표시한다. 진행 중인 세션을 이어 하거나 최초·재측정 세션을 연다.
function LevelHome() {
  const [selected, setSelected] = useState<{ id: number; result?: boolean } | null>(null);
  const state = useServiceQuery<LevelTestStatus>(["learning", "level-status"], base + "/status");
  const history = useServiceQuery<PastResult[]>(["learning", "level-history"], base + "/history");
  const command = useServiceCommand();

  // 진행 화면과 결과 화면은 같은 세션 ID로 연다. 목록으로 돌아올 때 상태와 이력을 다시 읽는다.
  if (selected) {
    const onBack = () => { setSelected(null); void state.refetch(); void history.refetch(); };
    return selected.result ? <LevelResult id={selected.id} onBack={onBack} />
      : <LevelSession id={selected.id} onBack={onBack} onComplete={() => setSelected({ id: selected.id, result: true })} />;
  }

  const status = state.data;
  return (
    <>
      <RequestState pending={state.isLoading} error={state.error} retry={() => { void state.refetch(); }} />
      <LearningRequestState error={command.error} />
      {status && (
        <ServiceCard>
          <ServiceText>현재 수준 {status.proficiencyBand ? bands[status.proficiencyBand] : "평가 전"}</ServiceText>
          <ServiceText>기준 점수 {status.baseLevelScore ?? "–"}</ServiceText>
          {status.activeSessionId !== null ? <Button label="진행 중인 테스트 이어 하기" onPress={() => {
            setSelected({ id: status.activeSessionId! });
          }} /> : <Button label={status.initialLevelTestCompleted ? "레벨 다시 측정" : "레벨 테스트 시작"} disabled={command.busy} onPress={() => {
            // 현재 수준의 최초 측정 여부로 요청 종류와 멱등성 키를 정하고, 발급된 세션으로 이동한다.
            const type = status.initialLevelTestCompleted ? "RECHECK" : "INITIAL";
            void command.run((client, signal, key) => client.request<LevelTestSession>(base + "/sessions", {
              method: "POST", body: { type, idempotencyKey: key(type) }, signal,
            }), session => setSelected({ id: session.sessionId }));
          }} />}
        </ServiceCard>
      )}
      <ServiceText heading>테스트 이력</ServiceText>
      <RequestState pending={history.isLoading} error={history.error} retry={() => { void history.refetch(); }} />
      {history.data?.length === 0 && <ServiceText>완료한 테스트가 없어요.</ServiceText>}
      {history.data?.map(item => <Button key={item.sessionId} secondary
        label={(item.completedAt?.slice(0, 10) ?? "이전 테스트") + " · " + (item.overallScore ?? "–") + "점"}
        onPress={() => setSelected({ id: item.sessionId, result: true })} />)}
    </>
  );
}

// 고정된 세션 ID의 현재 문항과 평가 상태를 표시한다. 완료 시 부모에게 결과 화면 전환을 맡긴다.
function LevelSession({ id, onBack, onComplete }: { id: number; onBack: () => void; onComplete: () => void }) {
  const { api, sessionKey } = useAuth();
  const path = base + "/sessions/" + id;
  const session = useQuery({
    queryKey: ["services", sessionKey, "level-session", id],
    queryFn: ({ signal }) => api.request<LevelTestSession>(path, { signal }),
    refetchInterval: query => !query.state.error && query.state.data?.status === "EVALUATING" ? 2000 : false,
  });

  // 서버가 답안 진행이나 평가 복구를 허용할 때만 현재 문항을 요청한다.
  const data = session.data;
  const current = useServiceQuery<LevelTestQuestion>(["learning", "level-question", data?.currentQuestionNumber],
    data?.status === "IN_PROGRESS" || data?.status === "FAILED" ? path + "/current-item" : null);
  return (
    <>
      <Button secondary label="레벨 테스트 목록" onPress={onBack} />
      <RequestState pending={session.isLoading || current.isLoading} error={session.error || current.error} retry={() => {
        void session.refetch();
        if (data?.status === "IN_PROGRESS" || data?.status === "FAILED") void current.refetch();
      }} />
      {data?.status === "EVALUATING" && <ServiceText>평가 결과를 확인 중이에요.</ServiceText>}
      {data?.status === "COMPLETED" && <Button label="결과 보기" onPress={onComplete} />}
      {data?.status === "ABANDONED" && <ServiceText>이 테스트는 종료됐어요.</ServiceText>}
      {current.data && <LevelQuestion key={current.data.itemId} question={current.data} path={path} onSaved={async result => {
        if (result.completed) onComplete();
        else {
          // 먼저 답안 제출로 바뀐 세션 진행도를 요청한 뒤 현재 문항도 다시 읽는다.
          await session.refetch();
          await current.refetch();
        }
      }} />}
    </>
  );
}

// 한 문항의 선택·텍스트·녹음 답안과 실패한 평가의 재시도를 처리한다.
// 저장 또는 재시도가 성공하면 서버 결과를 onSaved에 넘기고, 실패는 이 문항에 표시한다.
function LevelQuestion({ question, path, onSaved }: {
  question: LevelTestQuestion; path: string; onSaved: (result: LevelTestAnswerResult) => Promise<void>;
}) {
  const { colors } = useAppTheme();
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [recording, setRecording] = useState<VoiceRecording | null>(null);
  const command = useServiceCommand();

  // 준비된 문항만 제출한다. 배열 순서 문항은 선택 개수가 보기 개수와 일치해야 한다.
  const order = question.itemType === "GRAMMAR_SENTENCE_ORDER";
  const canSend = question.status === "READY" && (
    question.answerMode === "AUDIO" ? !!recording
      : question.answerMode === "TEXT" ? !!text.trim()
        : selected.length === (order ? question.options.length : 1) && selected.length > 0
  );
  const itemPath = path + "/items/" + question.itemId;
  return (
    <ServiceCard>
      <ServiceText heading>{question.questionNumber}/{question.totalQuestions} · {labels[question.domain.toLowerCase() as keyof typeof labels]}</ServiceText>
      <ServiceText>{question.instruction}</ServiceText>
      <ServiceText>{question.promptText}</ServiceText>
      {question.emphasisText && <ServiceText>{question.emphasisText}</ServiceText>}
      {question.taskGuidance && [...question.taskGuidance.providedFacts, ...question.taskGuidance.requiredIntents,
      ...question.taskGuidance.responseConstraints].map((value, index) => <ServiceText key={index}>{value}</ServiceText>)}
      {question.referenceAudioAvailable && <AudioClip label="문제 음원 듣기" limit={question.referencePlaybackLimit}
        path={base + "/items/" + question.itemId + "/reference-audio"} />}
      {question.answerMode === "CHOICE" && question.options.map(option => {
        const rank = selected.indexOf(option.key);
        return <Button key={option.key} secondary={rank < 0} disabled={command.busy || question.status !== "READY"}
          label={order && rank >= 0 ? (rank + 1) + ". " + option.text : option.text}
          onPress={() => setSelected(order ? rank < 0 ? [...selected, option.key] : selected.filter(value => value !== option.key) : [option.key])} />;
      })}
      {question.answerMode === "TEXT" && <TextInput accessibilityLabel="레벨 테스트 답안" multiline value={text} onChangeText={setText}
        editable={!command.busy && question.status === "READY"} maxLength={question.maxAnswerLength ?? 3000}
        style={{ minHeight: 100, color: colors.ink, padding: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 10 }} />}
      {question.answerMode === "AUDIO" && question.status === "READY" && <VoiceAnswer onChange={setRecording} disabled={command.busy}
        maxSeconds={question.maxAudioSeconds ?? 60} />}
      <RequestState error={command.error} />
      {question.status === "EVALUATION_FAILED" ? <Button label="평가 다시 시도" disabled={command.busy} onPress={() => {
        void command.run((client, signal) => client.request<LevelTestAnswerResult>(itemPath + "/evaluation/retry", { method: "POST", signal }), onSaved);
      }} /> : <Button label="레벨 테스트 답안 제출" disabled={!canSend || command.busy} onPress={() => {
        void command.run(async (client, signal, key) => {
          // 문항과 답안 값으로 키를 먼저 만든다. 같은 입력을 다시 보내면 동일한 제출로 식별된다.
          const idempotencyKey = key(JSON.stringify([question.itemId, selected, text.trim(), recording?.uri]));
          if (question.answerMode === "AUDIO" && recording) {
            const formData = new FormData();
            await appendRecording(formData, recording);
            const params = new URLSearchParams({ durationMs: String(recording.durationMs), idempotencyKey });
            return client.request<LevelTestAnswerResult>(itemPath + "/answers/audio?" + params, { method: "POST", formData, signal });
          }

          // 녹음은 파일과 길이를 전용 경로로 보내고, 문자·선택 답안은 모드에 맞는 JSON 필드에 담는다.
          return client.request<LevelTestAnswerResult>(itemPath + "/answers", {
            method: "POST", signal,
            body: {
              selectedOptionKey: order ? null : selected[0] ?? null, selectedOptionKeys: order ? selected : [],
              textAnswer: question.answerMode === "TEXT" ? text.trim() : null, idempotencyKey
            },
          });
        }, onSaved);
      }} />}
    </ServiceCard>
  );
}

// 완료된 세션의 종합·영역별 점수를 조회한다. 서버에 아직 없는 점수는 빈 값으로 표시한다.
function LevelResult({ id, onBack }: { id: number; onBack: () => void }) {
  const query = useServiceQuery<LevelTestResult>(["learning", "level-result"], base + "/sessions/" + id + "/result");
  const result = query.data;
  return (
    <>
      <Button secondary label="레벨 테스트 목록" onPress={onBack} />
      <RequestState pending={query.isLoading} error={query.error} retry={() => { void query.refetch(); }} />
      {result && <ServiceCard>
        <ServiceText heading>레벨 테스트 결과</ServiceText>
        <ServiceText>{result.proficiencyBand ? bands[result.proficiencyBand] : "수준 미확정"} · {result.overallScore ?? "–"}점</ServiceText>
        {result.domainScores && (Object.keys(labels) as (keyof typeof labels)[]).map(key => (
          <ServiceText key={key}>{labels[key]} · {result.domainScores?.[key] ?? "–"}</ServiceText>
        ))}
      </ServiceCard>}
    </>
  );
}
