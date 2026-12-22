import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { Platform, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ActionRow, Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { appendRecording, AudioClip, VoiceAnswer, type VoiceRecording } from "../ServiceAudioControls";
import { useServiceCommand } from "../useServiceCommand";
import { LearningEntry } from "./LearningEntry";
import { useServiceQuery } from "../useServiceQuery";
import type {
  ConversationStartMode, SpeakingEvaluation, SpeakingPracticeMode, SpeakingSession, SpeakingSessionDetail,
  SpeakingTopic, SpeakingTurn, SpeakingTurnUploadGrant,
} from "./speakingContracts";

const base = "/language-learning/speaking";
const modes: Record<SpeakingPracticeMode, string> = { READ_ALOUD: "소리 내어 읽기", GUIDED: "조건에 맞춰 말하기", FREE: "자유 대화" };
const problemCount = 5;
const maximumAttempts = 3;
type SpeakingSetting = {
  configured: boolean; dailySpeakingGoalMinutes: number; minDailySpeakingGoalMinutes: number;
  maxDailySpeakingGoalMinutes: number; speakingVoiceId: string | null; speakingPlaybackSpeed: string | null;
};

export default function SpeakingScreen() {
  return (
    <ServicePage title="말하기 연습" description="말한 내용을 녹음해 제출하고 피드백을 확인하세요.">
      <LearningEntry><SpeakingHome /></LearningEntry>
    </ServicePage>
  );
}

// 진행 중인 말하기 세션이 있으면 이어서 열고, 없으면 학습 설정을 확인한 뒤 새 세션을 준비한다.
function SpeakingHome() {
  const [id, setId] = useState<number | null>(null);
  const active = useServiceQuery<SpeakingSessionDetail | null>(["learning", "speaking-active"], base + "/sessions/active");
  const settings = useServiceQuery<SpeakingSetting>(["learning", "settings"], "/language-learning/settings");
  if (id) return <SpeakingSessionView key={id} id={id} onBack={() => { setId(null); void active.refetch(); }} />;

  // 활성 세션 조회가 끝나기 전에는 새 세션을 열 수 없게 해 중복 시작을 방지한다.
  const existing = active.data;
  return (
    <>
      <RequestState pending={active.isLoading || settings.isLoading} error={active.error || settings.error} retry={() => {
        void active.refetch(); void settings.refetch();
      }} />
      {existing && <ActionRow title="진행 중인 말하기 이어 하기" description={modes[existing.session.practiceMode]}
        onPress={() => setId(existing.session.id)} />}
      {active.isSuccess && !existing && settings.data?.configured && <SpeakingStart setting={settings.data} onStart={setId} />}
      {settings.data && !settings.data.configured && <ServiceText>학습 설정에서 사용할 언어를 먼저 정해 주세요.</ServiceText>}
    </>
  );
}

// 계정 설정을 초기값으로 말하기 요청을 만든다. 서버가 세션을 발급한 뒤 그 ID를 부모 화면으로 넘긴다.
function SpeakingStart({ setting, onStart }: { setting: SpeakingSetting; onStart: (id: number) => void }) {
  const { colors } = useAppTheme();
  const [mode, setMode] = useState<SpeakingPracticeMode>("GUIDED");
  const [topicId, setTopicId] = useState<number | null>(null);
  const [customTopic, setCustomTopic] = useState("");
  const [goal, setGoal] = useState("");
  const [persona, setPersona] = useState("");
  const [start, setStart] = useState<ConversationStartMode>("AI_FIRST");
  const [voice, setVoice] = useState(setting.speakingVoiceId || "marin");
  const [speed, setSpeed] = useState(setting.speakingPlaybackSpeed || "NORMAL");
  const command = useServiceCommand();
  const topics = useServiceQuery<SpeakingTopic[]>(["learning", "speaking-topics"], base + "/topics");
  const inputStyle = { minHeight: 48, padding: 12, color: colors.ink, borderColor: colors.line, borderWidth: 1, borderRadius: 10 };
  const selected = topics.data?.find(item => item.id === topicId);
  const targetMinutes = Math.max(
    setting.minDailySpeakingGoalMinutes,
    Math.min(setting.maxDailySpeakingGoalMinutes, setting.dailySpeakingGoalMinutes)
  );
  return (
    <ServiceCard>
      <ServiceText heading>오늘의 말하기</ServiceText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(Object.keys(modes) as SpeakingPracticeMode[]).map(value => <Button key={value} secondary={value !== mode}
          label={modes[value]} disabled={command.busy} onPress={() => setMode(value)} />)}
      </View>
      <ServiceText>주제 · {customTopic.trim() || selected?.title || "추천 주제"}</ServiceText>
      <RequestState pending={topics.isLoading} error={topics.error} retry={() => { void topics.refetch(); }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button secondary={topicId !== null} label="추천 주제" disabled={command.busy} onPress={() => { setTopicId(null); setCustomTopic(""); }} />
        {topics.data?.map(topic => <Button key={topic.id} secondary={topicId !== topic.id} label={topic.title}
          disabled={command.busy} onPress={() => { setTopicId(topic.id); setCustomTopic(""); }} />)}
      </View>
      {mode === "FREE" && (
        <>
          <TextInput accessibilityLabel="사용자 주제" placeholder="직접 정할 주제" placeholderTextColor={colors.muted}
            value={customTopic} onChangeText={setCustomTopic} style={inputStyle} maxLength={120} editable={!command.busy} />
          <TextInput accessibilityLabel="대화 목표" placeholder="대화 목표" placeholderTextColor={colors.muted}
            value={goal} onChangeText={setGoal} style={inputStyle} maxLength={200} editable={!command.busy} />
          <TextInput accessibilityLabel="상대 역할" placeholder="상대 역할" placeholderTextColor={colors.muted}
            value={persona} onChangeText={setPersona} style={inputStyle} maxLength={200} editable={!command.busy} />
          {customTopic.trim() && <Button secondary label={start === "AI_FIRST" ? "AI가 먼저 말해요" : "내가 먼저 말해요"}
            onPress={() => setStart(start === "AI_FIRST" ? "USER_FIRST" : "AI_FIRST")} />}
        </>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button secondary label={"음성 · " + voice} onPress={() => setVoice(voice === "marin" ? "cedar" : "marin")} />
        <Button secondary label={speed === "SLOW" ? "느린 말하기" : "보통 속도"} onPress={() => setSpeed(speed === "SLOW" ? "NORMAL" : "SLOW")} />
      </View>
      <RequestState error={command.error} />
      <Button label="말하기 시작" disabled={command.busy} onPress={() => {
        // 자유 대화에서만 직접 입력한 주제·목표·역할을 보낸다. 주제를 먼저 확정해 시작 방식과 요청 키를 정한다.
        const custom = mode === "FREE" ? customTopic.trim() || null : null;
        const body = {
          topicId: custom ? null : topicId, keywordBasedTopic: !custom && !topicId, customTopic: custom,
          goal: mode === "FREE" ? goal.trim() || null : null, persona: mode === "FREE" ? persona.trim() || null : null,
          practiceMode: mode, conversationStartMode: custom ? start : "AI_FIRST",
          correctionMode: mode === "FREE" ? "CONVERSATION" : "COACHING",
          targetMinutes, voiceId: voice, playbackSpeed: speed
        };
        void command.run((client, signal, key) => client.request<SpeakingSession>(base + "/sessions", {
          method: "POST", signal, body: { ...body, idempotencyKey: key(JSON.stringify(body)) },
        }), session => onStart(session.id));
      }} />
    </ServiceCard>
  );
}

// 해당 말하기 세션의 발화·녹음 제출·평가를 관리한다. 녹음 제출 전에 현재 차례에 대한 서버 승인이 필요하다.
function SpeakingSessionView({ id, onBack }: { id: number; onBack: () => void }) {
  const { api, sessionKey } = useAuth();
  const [recording, setRecording] = useState<VoiceRecording | null>(null);
  const [recordingVersion, setRecordingVersion] = useState(0);
  const command = useServiceCommand();
  const path = base + "/sessions/" + id;
  const result = useQuery({
    queryKey: ["services", sessionKey, "speaking", id],
    queryFn: ({ signal }) => api.request<SpeakingSessionDetail>(path, { signal }),
    refetchInterval: query => !query.state.error && query.state.data && (
      query.state.data.session.status === "EVALUATING"
      || query.state.data.turns.some(turn => turn.status === "PROCESSING")
    ) ? 2500 : false,
  });
  const detail = result.data;
  const session = detail?.session;
  const turns = detail?.turns ?? [];
  const active = session?.status === "IN_PROGRESS";
  const needsProblem = session?.practiceMode === "READ_ALOUD";

  // 낭독은 평가가 끝난 문항에서 다음 번호를 정한다. 일반 발화의 전체 한도와 낭독 문항의 재시도 한도를 함께 적용한다.
  const finishedProblems = new Set(detail?.readAloudProblemEvaluations?.map(item => item.problemIndex) ?? []);
  const problem = Math.min(problemCount, finishedProblems.size + 1);
  const problemTurns = turns.filter(turn => turn.problemIndex === problem);
  const turnIndex = Math.max(session?.completedTurns ?? 0, ...turns.map(turn => turn.turnIndex)) + 1;
  const canRecord = active
    && turnIndex <= (session?.maxTurns ?? 0)
    && (
      !needsProblem
      || (finishedProblems.size < problemCount && problemTurns.length < maximumAttempts)
    );
  const latest = turns.at(-1);
  const guide = latest?.promptGuide ?? session?.openingPromptGuide;
  const evalResult = useServiceQuery<SpeakingEvaluation | null>(["learning", "speaking-evaluation"],
    session?.status === "EVALUATED" && session.resultKind !== "SESSION_COACHING" ? path + "/evaluation" : null);

  async function refresh() {
    await result.refetch();
  }

  return (
    <>
      <Button secondary label="말하기 목록" onPress={onBack} />
      <RequestState pending={result.isLoading} error={result.error} retry={() => { void result.refetch(); }} />
      <RequestState error={command.error} />
      {session && (
        <ServiceCard>
          <ServiceText heading>{modes[session.practiceMode]}</ServiceText>
          <ServiceText>{session.topicTitle ?? session.customTopic ?? "오늘의 말하기"}</ServiceText>
          {needsProblem && <ServiceText>낭독 문항 {problem}/{problemCount} · 시도 {problemTurns.length}/{maximumAttempts}</ServiceText>}
          {session.openingAssistantText && <ServiceText>{session.openingAssistantText}</ServiceText>}
          {session.openingAssistantAudioUrl && <AudioClip path={path + "/audio/opening"} label="시작 안내 듣기" />}
          {guide?.scriptText && <ServiceText>{guide.scriptText}</ServiceText>}
          {guide && [...guide.providedFacts, ...guide.requiredIntents, ...guide.responseConstraints]
            .map((value, index) => <ServiceText key={index}>{value}</ServiceText>)}
        </ServiceCard>
      )}
      {turns.map(turn => (
        <ServiceCard key={turn.id}>
          <ServiceText heading>{turn.turnIndex}번째 발화</ServiceText>
          <ServiceText>{turn.transcript ?? (turn.status === "PROCESSING" ? "음성 처리 중" : "인식 결과 없음")}</ServiceText>
          {turn.assistantText && <ServiceText>{turn.assistantText}</ServiceText>}
          {turn.assistantAudioUrl && <AudioClip path={path + "/turns/" + turn.id + "/audio"} label="응답 듣기" />}
        </ServiceCard>
      ))}
      {canRecord && (
        <ServiceCard>
          <VoiceAnswer key={recordingVersion} onChange={setRecording} disabled={command.busy} />
          <Button label="말하기 녹음 제출" disabled={!recording || recording.durationMs < 1000 || command.busy} onPress={() => {
            if (!recording) return;

            void command.run(async (client, signal, key) => {
              // 먼저 차례와 낭독 시도를 서버에서 승인받는다. 응답이 현재 차례와 일치할 때만 녹음을 전송한다.
              const grant = await client.request<SpeakingTurnUploadGrant>(path + "/turns/upload-url", {
                method: "POST", signal, body: {
                  turnIndex, problemIndex: needsProblem ? problem : null,
                  attemptIndex: needsProblem ? problemTurns.length + 1 : null, idempotencyKey: key("turn:" + turnIndex)
                },
              });
              if (!grant.uploadToken
                || grant.turnIndex !== turnIndex
                || !Number.isSafeInteger(grant.turnId)) throw new Error("INVALID_SPEAKING_GRANT");
              // 업로드 URL을 따르지 않고 현재 BE의 확인된 multipart 경로로만 보낸다.
              const formData = new FormData();
              const context = JSON.stringify({
                turnId: grant.turnId, uploadToken: grant.uploadToken,
                durationSeconds: Math.max(1, Math.round(recording.durationMs / 1000)), assistanceUsage: [], rerecord: false
              });

              // 웹에는 JSON Blob을, 기기에는 임시 JSON 파일을 넣어 같은 multipart 문맥을 전달한다.
              let metadata: File | undefined;
              try {
                if (Platform.OS === "web") formData.append("context", new Blob([context], { type: "application/json" }), "context.json");
                else {
                  metadata = new File(Paths.cache, "speaking-context-" + randomUUID() + ".json");
                  metadata.create();
                  metadata.write(context);
                  formData.append("context", { uri: metadata.uri, name: "context.json", type: "application/json" } as unknown as Blob);
                }
                await appendRecording(formData, recording);
                return await client.request<SpeakingTurn>(path + "/turns", { method: "POST", formData, signal });
              } finally {
                // 실패나 취소에도 이 제출용 캐시 파일은 남기지 않는다.
                if (metadata?.exists) metadata.delete();
              }
            }, async () => {
              // 성공 후에만 이전 녹음과 입력 컴포넌트를 비운 뒤 서버의 진행 상태를 다시 읽는다.
              setRecording(null);
              setRecordingVersion(value => value + 1);
              await refresh();
            });
          }} />
        </ServiceCard>
      )}
      {active && needsProblem && finishedProblems.size < problemCount
        && problemTurns.some(turn => turn.transcript && !turn.excludedFromEvaluation) && (
          <Button secondary label="이 문항 평가" disabled={command.busy} onPress={() => {
            void command.run((client, signal) => client.request(path + "/read-aloud/problems/" + problem + "/evaluate", {
              method: "POST", signal,
            }), refresh);
          }} />
        )}
      {active && (!needsProblem || finishedProblems.size >= problemCount) && <Button label="말하기 마치기" disabled={command.busy} onPress={() => {
        void command.run((client, signal) => client.request(path + "/complete", {
          method: "POST", body: { skipEvaluation: false }, signal,
        }), refresh);
      }} />}
      {session?.status === "EVALUATING" && <ServiceText>말하기 결과를 평가 중이에요.</ServiceText>}
      {detail?.readAloudProblemEvaluations?.map(item => <ServiceText key={item.problemIndex}>
        {item.problemIndex}번 평가 · {item.overallScore ?? "점수 없음"}
      </ServiceText>)}
      {detail?.coachingResult?.items.map(item => <ServiceCard key={item.observationId}>
        <ServiceText>{item.message}</ServiceText>
        {item.suggestedExpression && <ServiceText>{item.suggestedExpression}</ServiceText>}
      </ServiceCard>)}
      <RequestState error={evalResult.error} retry={() => { void evalResult.refetch(); }} />
      {evalResult.data && <ServiceCard>
        <ServiceText heading>말하기 평가 {evalResult.data.overallScore ?? "–"}</ServiceText>
        {evalResult.data.metrics.map(metric => <ServiceText key={metric.metricType}>
          {metric.metricType} · {metric.score ?? "–"}{metric.summary ? " · " + metric.summary : ""}
        </ServiceText>)}
      </ServiceCard>}
    </>
  );
}
