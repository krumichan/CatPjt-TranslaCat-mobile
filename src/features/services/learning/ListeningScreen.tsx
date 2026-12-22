import { useCallback, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { TextInput } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ActionRow, Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { playServiceAudio } from "../serviceAudio";
import { useServiceCommand } from "../useServiceCommand";
import { resumeListening } from "./resume";
import { LearningEntry } from "./LearningEntry";
import { useServiceQuery } from "../useServiceQuery";
import type {
  ListeningActiveSession, ListeningDailyModeStatus, ListeningDailySet, ListeningItem, ListeningLearningMode, ListeningSession, ListeningTaskType,
} from "./listeningContracts";

const base = "/language-learning/listening";
const modeLabels: Record<ListeningLearningMode, string> = { DICTATION: "받아쓰기와 해석", COMPREHENSION: "내용 이해", SUMMARY: "요약" };
const modeTasks: Record<ListeningLearningMode, ListeningTaskType[]> = {
  DICTATION: ["DICTATION", "INTERPRETATION"], COMPREHENSION: ["COMPREHENSION"], SUMMARY: ["SUMMARY"],
};
const taskLabels: Partial<Record<ListeningTaskType, string>> = { DICTATION: "받아쓰기", INTERPRETATION: "해석", COMPREHENSION: "내용 이해", SUMMARY: "요약" };
const editable = (status: string) => status === "READY" || status === "IN_PROGRESS";
const working = (status: string) => ["SUBMITTED", "EVALUATING"].includes(status);

export default function ListeningScreen() {
  return (
    <ServicePage title="듣기 연습" description="음원을 듣고 답안을 제출해 보세요.">
      <LearningEntry><ListeningEntry /></LearningEntry>
    </ServicePage>
  );
}

// 홈에서 들어오더라도 세션 ID를 경로로 받지 않는다. 방금 조회한 값이 만료되면 일반 목록으로 돌아간다.
function ListeningEntry() {
  const { resume } = useLocalSearchParams<{ resume?: string }>();
  const { api, sessionKey } = useAuth();
  const path = base + "/sessions/active";
  const current = useQuery({
    queryKey: ["services", sessionKey, "learning", "listening-active", path],
    queryFn: ({ signal }) => api.request<ListeningActiveSession>(path, { signal }),
    enabled: resume === "active",
    refetchOnMount: "always",
    retry: false,
  });
  if (resume !== "active") return <ListeningHome />;

  if (!current.isFetchedAfterMount) return <RequestState pending />;
  const existing = current.isSuccess ? resumeListening(current.data, current.dataUpdatedAt) : undefined;
  return <ListeningHome initial={existing?.sessionId} />;
}

// 현재 계정의 진행 세션을 초기값으로만 사용한다. 목록으로 돌아올 때에는 같은 세트를 다시 열지 않는다.
function ListeningHome({ initial }: { initial?: number }) {
  const { api, sessionKey } = useAuth();
  const [sessionId, setSessionId] = useState<number | null>(initial ?? null);
  const [dailyId, setDailyId] = useState<number | null>(null);
  const command = useServiceCommand();
  const statuses = useServiceQuery<ListeningDailyModeStatus[]>(["learning", "listening-modes"], base + "/today/status");
  const active = useServiceQuery<ListeningActiveSession>(["learning", "listening-active"], base + "/sessions/active");
  // 준비 세트를 선택한 동안만 조회하고, 생성 또는 TTS가 남아 있을 때만 주기적으로 갱신한다.
  const daily = useQuery({
    queryKey: ["services", sessionKey, "listening-daily", dailyId],
    enabled: dailyId !== null && sessionId === null,
    queryFn: ({ signal }) => api.request<ListeningDailySet>(base + "/daily-sets/" + dailyId, { signal }),
    refetchInterval: query => {
      const set = query.state.data;
      return !query.state.error && set && (
        set.status === "GENERATING"
        || set.generationInProgress
        || set.items.some(item => item.status === "TTS_PENDING")
      ) ? 2500 : false;
    },
  });
  if (sessionId) return <ListeningPractice sessionId={sessionId} onBack={() => {
    setSessionId(null);
    setDailyId(null);
    void active.refetch();
    void statuses.refetch();
  }} />;

  const existing = active.data?.active ? active.data.session : null;
  const dailySet = daily.data;
  return (
    <>
      <RequestState pending={statuses.isLoading || active.isLoading} error={statuses.error || active.error} retry={() => {
        void statuses.refetch(); void active.refetch();
      }} />
      <RequestState error={command.error} />
      {existing && <ActionRow title="진행 중인 듣기 이어 하기" description={existing.completedItemCount + "문항 완료"}
        onPress={() => setSessionId(existing.sessionId)} />}
      {!existing && (Object.keys(modeLabels) as ListeningLearningMode[]).map(mode => {
        const status = statuses.data?.find(value => value.learningMode === mode);
        return (
          <ActionRow key={mode} title={modeLabels[mode]}
            description={status?.dailySetId ? status.readyItemCount + "/" + status.targetItemCount + "문항 준비" : "오늘 문제 준비"}
            onPress={() => {
              // 진행 세션 확인이 끝난 다음 완료 세션과 기존 준비 세트를 순서대로 확인한다.
              // 재개할 대상이 모두 없을 때만 같은 모드 키로 생성 요청을 보낸다.
              if (command.busy || !active.isSuccess) return;
              if (status?.completed && status.latestSessionId) {
                setSessionId(status.latestSessionId);
                return;
              }
              if (status?.dailySetId) {
                setDailyId(status.dailySetId);
                return;
              }

              void command.run((client, signal, key) => client.request<ListeningDailySet>(base + "/daily-sets", {
                method: "POST", body: { learningMode: mode, idempotencyKey: key("daily:" + mode) }, signal,
              }), value => { setDailyId(value.dailySetId); void statuses.refetch(); });
            }} />
        );
      })}
      {dailyId && <RequestState pending={daily.isLoading} error={daily.error} retry={() => { void daily.refetch(); }} />}
      {!existing && dailySet && (
        <ServiceCard>
          <ServiceText heading>{modeLabels[dailySet.learningMode]}</ServiceText>
          <ServiceText>{dailySet.readyItemCount}/{dailySet.targetItemCount}문항 준비</ServiceText>
          {dailySet.failureReason && <Button secondary label="문제 준비 다시 시도" disabled={command.busy} onPress={() => {
            void command.run((client, signal) => client.request(base + "/daily-sets/" + dailySet.dailySetId + "/retry-generation", {
              method: "POST", signal,
            }), async () => { await daily.refetch(); });
          }} />}
          <Button label="듣기 시작" disabled={!dailySet.readyItemCount || command.busy} onPress={() => {
            void command.run((client, signal, key) => client.request<ListeningSession>(base + "/sessions", {
              method: "POST", signal, body: {
                dailySetId: dailySet.dailySetId, selectedTaskTypes: modeTasks[dailySet.learningMode],
                idempotencyKey: key("session:" + dailySet.dailySetId)
              },
            }), value => { setSessionId(value.sessionId); });
          }} />
        </ServiceCard>
      )}
    </>
  );
}

// 지정된 듣기 세션을 조회해 문항 이동·답안 화면과 완료 동작을 제공한다.
// 평가나 문항 생성이 진행 중인 동안 세션을 다시 조회한다.
function ListeningPractice({ sessionId, onBack }: { sessionId: number; onBack: () => void }) {
  const { api, sessionKey } = useAuth();
  const [selected, setSelected] = useState<number | null>(null);
  const [startedAt] = useState(Date.now);
  const command = useServiceCommand();
  const sessionPath = base + "/sessions/" + sessionId;
  const result = useQuery({
    queryKey: ["services", sessionKey, "listening", sessionId],
    queryFn: ({ signal }) => api.request<ListeningSession>(sessionPath, { signal }),
    refetchInterval: query => !query.state.error && query.state.data && (
      query.state.data.status === "EVALUATING"
      || query.state.data.generationInProgress
      || query.state.data.attempts.some(attempt => working(attempt.status))
    ) ? 2500 : false,
  });
  const session = result.data;
  // 사용자가 고른 문항을 우선 유지한다. 선택이 사라졌으면 작성 가능한 문항부터 보여 준다.
  const attempts = session?.attempts ?? [];
  const selectedAttempt = attempts.find(item => item.itemId === selected) ?? attempts.find(item => editable(item.status)) ?? attempts.at(0);
  const index = attempts.indexOf(selectedAttempt!);
  const itemPath = selectedAttempt ? sessionPath + "/items/" + selectedAttempt.itemId : null;
  const item = useServiceQuery<ListeningItem>(["learning", "listening-item"], itemPath);

  // 생성 목표에 도달하고 작성 가능한 문항이 남지 않았을 때만 완료 요청을 연다.
  const completed = session?.status === "COMPLETED";
  const canComplete = session
    && !completed
    && session.status !== "ABANDONED"
    && attempts.length > 0
    && attempts.length >= (session.targetItemCount ?? attempts.length)
    && attempts.every(attempt => !editable(attempt.status));
  return (
    <>
      <Button secondary label="듣기 목록" onPress={onBack} />
      <RequestState pending={result.isLoading} error={result.error} retry={() => { void result.refetch(); }} />
      <RequestState error={command.error} />
      {session && <ServiceText>{completed ? "듣기 완료" : "듣기 진행 중"} · 완료 {session.completedItemCount} · 평가 {session.evaluatedItemCount}</ServiceText>}
      {selectedAttempt && <ServiceText heading>{index + 1}/{attempts.length}번 문항</ServiceText>}
      <RequestState pending={item.isLoading} error={item.error} retry={() => { void item.refetch(); }} />
      {item.data && session && item.data.itemId === selectedAttempt?.itemId && (
        <ListeningQuestion key={item.data.attempt.attemptId} item={item.data}
          refresh={async () => { await item.refetch(); await result.refetch(); }} />
      )}
      {index > 0 && <Button secondary label="이전 문항" onPress={() => setSelected(attempts[index - 1].itemId)} />}
      {index >= 0 && index + 1 < attempts.length && (
        <Button secondary label="다음 문항" onPress={() => setSelected(attempts[index + 1].itemId)} />
      )}
      {canComplete && <Button label="듣기 마치기" disabled={command.busy} onPress={() => {
        void command.run((client, signal) => client.request(sessionPath + "/complete", {
          method: "POST", body: { actualDurationMs: Date.now() - startedAt }, signal,
        }), async () => { await result.refetch(); });
      }} />}
    </>
  );
}

// 단일 듣기 시도의 재생·답안·정답 표시를 맡는다. 서버 변경 성공 뒤 refresh로 문항과 세션을 갱신한다.
function ListeningQuestion({ item, refresh }: { item: ListeningItem; refresh: () => Promise<void> }) {
  const { api } = useAuth();
  const { colors } = useAppTheme();
  const command = useServiceCommand();
  const [drafts, setDrafts] = useState<Partial<Record<ListeningTaskType, string>>>({});
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [startedAt] = useState(Date.now);
  const audio = useRef<AbortController | null>(null);
  const attempt = item.attempt;
  const attemptPath = base + "/attempts/" + attempt.attemptId;

  // 현재 시도에서 선택된 과제만 표시하고, 편집 중인 답안을 서버에 저장된 값보다 우선한다.
  const tasks = attempt.tasks.filter(task => task.status !== "NOT_SELECTED" && taskLabels[task.taskType]);
  const values = tasks.map(task => (drafts[task.taskType] ?? task.answerText ?? "").trim());

  // 화면에서 벗어나면 이 문항이 소유한 오디오 요청과 재생을 중단한다.
  useFocusEffect(useCallback(() => () => { audio.current?.abort(); audio.current = null; setPlaying(false); }, []));

  // 보통 또는 저속 재생 하나만 시작한다. 요청·기록·재생은 한 취소 신호를 쓰며 실패는 이 문항에 표시한다.
  async function play(slow: boolean) {
    if (audio.current) return;

    const controller = new AbortController();
    audio.current = controller;
    setPlaying(true);
    setAudioError(false);
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      // 내려받기에 성공한 음원만 재생 기록 대상으로 삼는다.
      const sound = await api.requestAudio(base + "/items/" + item.itemId + "/audio", controller.signal);

      // 실제로 소리를 내기 전에 이 시도의 재생 종류를 서버에 남겨 웹과 같은 이력을 유지한다.
      await api.request(base + "/sessions/" + item.sessionId + "/items/" + item.itemId + "/playbacks", {
        method: "POST", body: { attemptId: attempt.attemptId, playbackType: slow ? "SLOW" : "NORMAL", clientEventId: randomUUID() },
        signal: controller.signal,
      });
      await playServiceAudio(sound, controller.signal, slow ? 0.75 : 1);
    } catch {
      if (!controller.signal.aborted) setAudioError(true);
    } finally {
      // 늦게 끝난 이전 재생이 새 재생의 버튼 상태를 초기화하지 않도록 소유권을 확인한다.
      clearTimeout(timer);
      if (audio.current === controller) {
        audio.current = null;
        setPlaying(false);
      }
    }
  }

  return (
    <ServiceCard>
      <ServiceText heading>{item.question ?? "음원을 들은 뒤 답하세요."}</ServiceText>
      {playing ? <Button secondary label="듣기 중지" onPress={() => audio.current?.abort()} /> : (
        <>
          <Button secondary label="음원 재생" disabled={!item.playable || command.busy} onPress={() => { void play(false); }} />
          <Button secondary label="느리게 듣기" disabled={!item.playable || command.busy} onPress={() => { void play(true); }} />
        </>
      )}
      {audioError && <ServiceText>음원을 재생하지 못했어요.</ServiceText>}
      {tasks.map((task, index) => (
        <ServiceCard key={task.taskResponseId}>
          <ServiceText heading>{taskLabels[task.taskType]}</ServiceText>
          {task.taskType === "COMPREHENSION" && item.options.length > 0 ? item.options.map(option => (
            <Button key={option.key} label={option.text} secondary={values[index] !== option.key}
              disabled={!editable(attempt.status) || command.busy}
              onPress={() => setDrafts({ ...drafts, [task.taskType]: option.key })} />
          )) : (
            <TextInput accessibilityLabel={taskLabels[task.taskType]} value={drafts[task.taskType] ?? task.answerText ?? ""}
              onChangeText={value => setDrafts({ ...drafts, [task.taskType]: value })} editable={editable(attempt.status) && !command.busy}
              multiline maxLength={3000}
              style={{ minHeight: 70, color: colors.ink, borderColor: colors.line, borderWidth: 1, borderRadius: 10, padding: 10 }} />
          )}
          {task.evaluation && (
            <>
              <ServiceText>점수 {task.evaluation.score ?? "평가 불가"}</ServiceText>
              {task.evaluation.improvements.map((value, index) => <ServiceText key={index}>{value}</ServiceText>)}
              {task.evaluation.recommendedAnswers.map((value, index) => <ServiceText key={index}>예시 · {value}</ServiceText>)}
            </>
          )}
        </ServiceCard>
      ))}
      <RequestState error={command.error} />
      {editable(attempt.status) && tasks.length > 0 && (
        <Button label="듣기 답안 제출" disabled={values.some(value => !value) || playing || command.busy} onPress={() => {
          void command.run(async (client, signal, key) => {
            // 응답을 문항별로 저장한 뒤 동일 시도의 평가를 시작한다.
            for (const [index, task] of tasks.entries()) {
              const answer = values[index];
              await client.request(attemptPath + "/responses/" + task.taskType, {
                method: "POST", body: { answer, assistanceUsage: [], idempotencyKey: key(task.taskType + ":" + answer) }, signal,
              });
            }
            return client.request(attemptPath + "/submit", {
              method: "POST", body: { idempotencyKey: key("submit"), actualDurationMs: Date.now() - startedAt }, signal,
            });
          }, refresh);
        }} />
      )}
      {!editable(attempt.status) && !attempt.answerRevealed && <Button secondary label="정답 보기" disabled={command.busy} onPress={() => {
        void command.run((client, signal) => client.request(attemptPath + "/answer", { method: "POST", signal }), refresh);
      }} />}
      {attempt.answerRevealed && item.sourceText && <ServiceText>{item.sourceText}</ServiceText>}
    </ServiceCard>
  );
}
