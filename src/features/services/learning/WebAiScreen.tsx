import * as Clipboard from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/auth/AuthProvider";
import { runtime } from "@/config/runtime";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { useServiceQuery } from "../useServiceQuery";
import { LearningInput } from "./LearningInput";
import type { LanguageLearningUserSetting } from "./settingContracts";
import { WebAiPlanEditor } from "./WebAiPlanEditor";
import { buildScheduledPrompt, type WebAiConnection } from "./webAiScheduledPrompt";
import {
  parseWebAiImport, planPath, planRequest, resultStatus, webAiBase,
  type Keyword, type Plan, type PlanFields, type Run, type WebAiResult
} from "./webAiContracts";

export default function WebAiScreen() {
  return (
    <ServicePage title="외부 AI 학습 계획" description="저장된 계획으로 학습을 준비하고, 외부 AI가 만든 결과를 가져오세요.">
      <WebAiWorkspace />
    </ServicePage>
  );
}

// 계정의 학습 계획을 만들거나 변경하고 외부 결과를 접수한다. 접수 직후에는 서버가 돌려준 검증 상태를 표시한다.
function WebAiWorkspace() {
  const router = useRouter();
  const { sessionKey } = useAuth();
  const cache = useQueryClient();
  const command = useServiceCommand();
  const plans = useServiceQuery<{ plans: Plan[] }>(["learning", "web-ai", "plans"], webAiBase + "/plans");
  const setting = useServiceQuery<LanguageLearningUserSetting>(["learning", "settings"], "/language-learning/settings");
  const keywords = useServiceQuery<{ candidates: Keyword[] }>(["learning", "effective-keywords"], "/language-learning/keywords/effective");
  const results = useServiceQuery<{ results: WebAiResult[] }>(["learning", "web-ai", "results"], webAiBase + "/results");
  const [draft, setDraft] = useState<PlanFields | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [json, setJson] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 계획 생성과 회차 준비에는 설정된 언어 쌍과 최소 하나의 유효 키워드가 필요하다.
  const selected = plans.data?.plans.find(plan => plan.id === selectedId);
  const ready = !!setting.data?.configured
    && !!setting.data.originLanguage
    && !!setting.data.learningLanguage
    && (keywords.data?.candidates.length ?? 0) > 0;

  // 결과 목록을 먼저 갱신하고, 다른 학습 화면도 같은 계정의 새 상태를 조회하도록 무효화한다.
  const refreshHistory = async () => {
    await results.refetch();
    for (const type of ["history", "dashboard"]) {
      await cache.invalidateQueries({ queryKey: ["services", sessionKey, "learning", type] });
    }
  };

  if (detailId) return <ResultDetail key={detailId} id={detailId} onBack={() => setDetailId(null)} onUpdate={refreshHistory} />;

  // 붙여 넣은 JSON을 검사해 서버로 보낸다. 접수 성공 후에만 원문 입력을 비우고 이력을 갱신한다.
  function importResult() {
    let body;
    try {
      body = parseWebAiImport(json);
    } catch {
      setNotice("결과 JSON의 형식을 확인해 주세요. 한 번에 답안 1~10개를 가져올 수 있어요.");
      return;
    }


    setNotice("");
    void command.run((api, signal) => api.request<WebAiResult>(webAiBase + "/results", { method: "POST", body, signal }), async value => {
      setJson("");
      setNotice("학습 결과 접수 · " + (resultStatus[value.status] ?? value.status));
      await refreshHistory();
    });
  }

  return (
    <>
      <RequestState error={command.error} />
      <RequestState pending={command.busy} />
      <RequestState pending={plans.isLoading} error={plans.error} retry={() => { void plans.refetch(); }} />
      <ServiceCard>
        <ServiceText heading>저장된 학습 계획</ServiceText>
        <RequestState pending={setting.isLoading || keywords.isLoading} error={setting.error ?? keywords.error}
          retry={() => { void setting.refetch(); void keywords.refetch(); }} />
        {setting.isSuccess && keywords.isSuccess && !ready && (
          <>
            <ServiceText>학습 언어 설정과 유효한 공통 키워드가 있어야 새 계획과 회차를 준비할 수 있어요. 공통 키워드는 웹 언어학습에서 설정할 수 있어요.</ServiceText>
            <Button secondary label="학습 설정 열기" onPress={() => router.push("/learning/settings")} />
          </>
        )}
        {plans.data?.plans.length === 0 && <ServiceText>저장된 학습 계획이 없어요.</ServiceText>}
        {plans.data?.plans.map(plan => (
          <ActionRow key={plan.id} title={plan.name} description={plan.time + " · " + plan.timezone + " · " + (plan.enabled ? "활성" : "일시 중지")}
            onPress={() => { if (!command.busy) { setSelectedId(plan.id); setDraft(null); setConfirmDelete(false); } }} />
        ))}
        <Button label="새 학습 계획" disabled={command.busy || !plans.isSuccess || !ready} onPress={() => {
          setSelectedId(null);
          setDraft({
            id: randomUUID(), name: "", timezone: setting.data?.timezone ?? "Asia/Seoul", time: "18:00",
            recurrence: "DAILY", weekdays: [], monthDays: [], includeLastDay: false, areas: [],
            keywordMode: "DEFAULT", keywords: [], focus: "", enabled: true
          });
        }} />
      </ServiceCard>
      {draft && <WebAiPlanEditor key={draft.id} initial={draft} candidates={keywords.data?.candidates ?? []}
        busy={command.busy} onClose={() => setDraft(null)} onSave={value => {
          void command.run((api, signal) => api.request<Plan>(value.revision === undefined ? webAiBase + "/plans" : planPath(value.id), {
            method: value.revision === undefined ? "POST" : "PUT", body: planRequest(value), signal,
          }), async saved => {
            await plans.refetch();
            setSelectedId(saved.id);
            setDraft(null);
          });
        }} />}
      {selected && !draft && (
        <>
          <ServiceCard>
            <ServiceText heading>{selected.name}</ServiceText>
            <Button secondary label="선택한 계획 편집" disabled={command.busy} onPress={() => setDraft(selected)} />
            {!confirmDelete ? <Button secondary label="계획 삭제" disabled={command.busy} onPress={() => setConfirmDelete(true)} /> : (
              <>
                <ServiceText>이 계획을 삭제하고 외부 AI 연결을 끊을까요?</ServiceText>
                <Button label="학습 계획 삭제 확인" disabled={command.busy} onPress={() => {
                  void command.run((api, signal) => api.request(planPath(selected.id), { method: "DELETE", signal }), async () => {
                    setSelectedId(null);
                    setConfirmDelete(false);
                    await plans.refetch();
                  });
                }} />
                <Button secondary label="삭제 취소" disabled={command.busy} onPress={() => setConfirmDelete(false)} />
              </>
            )}
          </ServiceCard>
          <PlanTransfer key={selected.id + ":" + selected.revision} plan={selected} ready={ready} command={command} />
        </>
      )}
      <ServiceCard>
        <ServiceText heading>학습 결과 가져오기</ServiceText>
        <ServiceText>외부 AI가 준 결과 JSON을 붙여 넣으세요. 접수 후 서버 검증이 진행돼요.</ServiceText>
        <LearningInput label="외부 AI 결과 JSON" multiline value={json} maxLength={2 * 1024 * 1024}
          autoCapitalize="none" autoCorrect={false} editable={!command.busy} onChangeText={setJson} />
        <Button label="학습 결과 가져오기" disabled={command.busy || !json.trim()} onPress={importResult} />
        {!!notice && <ServiceText>{notice}</ServiceText>}
      </ServiceCard>
      <ServiceCard>
        <ServiceText heading>외부 AI 결과 이력</ServiceText>
        <RequestState pending={results.isLoading} error={results.error} retry={() => { void results.refetch(); }} />
        {results.data?.results.length === 0 && <ServiceText>저장된 외부 AI 결과가 없어요.</ServiceText>}
        {results.data?.results.map(result => (
          <ActionRow key={result.id} title={result.planName}
            description={(result.learningDate ?? result.createdAt.slice(0, 10)) + " · " + (resultStatus[result.status] ?? result.status)}
            onPress={() => { if (!command.busy) setDetailId(result.id); }} />
        ))}
      </ServiceCard>
    </>
  );
}

// 지정 계획의 수동 회차와 예약 연결을 관리한다. 키가 담긴 프롬프트는 이 화면 상태에 두고 명시적으로 복사한다.
function PlanTransfer({ plan, ready, command }: { plan: Plan; ready: boolean; command: ReturnType<typeof useServiceCommand> }) {
  const [run, setRun] = useState<Run | null>(null);
  const [scheduled, setScheduled] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"connect" | "revoke" | null>(null);
  const [notice, setNotice] = useState("");
  const locked = command.busy;
  const path = planPath(plan.id);

  // 이 계획의 실행 키로 수동 회차를 준비하고, 일치하는 계획 ID와 복사할 프롬프트를 확인한 뒤 표시한다.
  function prepare() {
    setNotice("");
    void command.run(async (api, signal, key) => {
      const next = await api.request<Run>(path + "/runs", { method: "POST", body: { executionKey: key(path) }, signal });
      if (next.planId !== plan.id || !next.id || !next.prompt.trim()) throw new Error("INVALID_WEB_AI_RUN");
      return next;
    }, setRun);
  }

  // 사용자 동작으로 프롬프트를 OS 클립보드에 쓴다. 쓰기 성공이 확인된 뒤 복사 완료를 알린다.
  function copy(value: string) {
    void command.run(async () => {
      if (!await Clipboard.setStringAsync(value)) throw new Error("CLIPBOARD_UNAVAILABLE");
    }, () => { setNotice("프롬프트를 복사했어요."); });
  }

  // 예약 연결을 발급·교체하거나 해제한다. 서버 응답을 놓치면 이전 연결 키를 계속 표시하지 않는다.
  function updateConnection(action: "connect" | "revoke") {
    // 교체·해제 응답을 잃어도 이전 키를 다시 복사하지 않도록 먼저 폐기한다.
    setScheduled(null);
    setConfirm(null);
    setNotice("");
    void command.run(async (api, signal) => {
      if (action === "revoke") {
        await api.request(path + "/connection", { method: "DELETE", signal });
        return null;
      }

      // 해제는 기존 예약을 끌 수 있게 두고, 발급은 기능·서버 주소·계획 준비 여부를 모두 확인한다.
      if (!runtime.webAiScheduledDelivery
        || !runtime.apiBaseUrl
        || !ready
        || !plan.enabled) throw new Error("WEB_AI_SCHEDULING_UNAVAILABLE");

      const connection = await api.request<WebAiConnection>(path + "/connection", { method: "POST", signal });
      // 확인된 연결 정보로만 새 예약 프롬프트를 만든다.
      return buildScheduledPrompt(connection, plan, runtime.apiBaseUrl);
    }, prompt => {
      setScheduled(prompt);
      setNotice(action === "revoke" ? "연결 키를 해제했어요." : "예약 프롬프트를 준비했어요.");
    });
  }

  return (
    <ServiceCard>
      <ServiceText heading>외부 AI로 학습하기</ServiceText>
      <ServiceText>수동 회차를 만들고 프롬프트를 복사해 원하는 AI에 붙여 넣으세요.</ServiceText>
      <Button label={run ? "새 수동 회차 만들기" : "수동 회차 준비"} disabled={locked || !ready || !plan.enabled}
        onPress={prepare} />
      {run && <Button label="수동 학습 프롬프트 복사" disabled={locked} onPress={() => copy(run.prompt)} />}
      {runtime.webAiScheduledDelivery ? (
        <>
          <ServiceText>예약과 인증된 HTTPS 요청을 지원하는 외부 AI에서 프롬프트로 예약을 설정하세요. 연결 키는 그 도구에만 전달하세요.</ServiceText>
          <Button secondary label="예약 연결 키 발급·교체" disabled={locked || !ready || !plan.enabled} onPress={() => setConfirm("connect")} />
          {scheduled && !confirm && <Button label="연결 키가 포함된 예약 프롬프트 복사" disabled={locked || !ready || !plan.enabled}
            onPress={() => copy(scheduled)} />}
        </>
      ) : <ServiceText>앱에서는 수동 프롬프트 복사와 결과 JSON 가져오기를 지원해요.</ServiceText>}
      <Button secondary label="예약 연결 키 해제" disabled={locked} onPress={() => setConfirm("revoke")} />
      {confirm && (
        <>
          <ServiceText>계획에 연결된 기존 키가 있다면 더 이상 사용할 수 없어요.</ServiceText>
          <Button label={confirm === "connect" ? "연결 키 발급 확인" : "연결 키 해제 확인"}
            disabled={locked || (confirm === "connect" && (!ready || !plan.enabled))} onPress={() => updateConnection(confirm)} />
          <Button secondary label="변경 취소" disabled={locked} onPress={() => setConfirm(null)} />
        </>
      )}
      {!!notice && <ServiceText>{notice}</ServiceText>}
    </ServiceCard>
  );
}

// 결과 ID의 서버 평가와 외부 AI의 잠정 결과를 표시한다. 실패한 평가만 재시도하고 성공하면 상세와 목록을 갱신한다.
function ResultDetail({ id, onBack, onUpdate }: { id: string; onBack: () => void; onUpdate: () => Promise<void> }) {
  const path = webAiBase + "/results/" + encodeURIComponent(id);
  const query = useServiceQuery<WebAiResult>(["learning", "web-ai", "result"], path);
  const command = useServiceCommand();
  const [showOriginal, setShowOriginal] = useState(false);
  const result = query.data;
  return (
    <>
      <Button label="결과 목록으로" secondary disabled={command.busy} onPress={onBack} />
      <RequestState pending={query.isLoading || command.busy} error={query.error ?? command.error} retry={() => { void query.refetch(); }} />
      {result && (
        <ServiceCard>
          <ServiceText heading>{result.planName}</ServiceText>
          <ServiceText>{resultStatus[result.status] ?? result.status}</ServiceText>
          <Button secondary label="결과 상태 새로고침" disabled={command.busy} onPress={() => { void query.refetch(); }} />
          {result.items.some(({ status }) => status === "FAILED") && (
            <Button secondary label="실패한 검증 다시 시도" disabled={command.busy} onPress={() => {
              void command.run((api, signal) => api.request(path + "/retry", { method: "POST", signal }), async () => {
                // 현재 상세에서 실패 상태를 먼저 갱신하고 호출 화면의 목록·집계에도 변경을 반영한다.
                await query.refetch();
                await onUpdate();
              });
            }} />
          )}
          {result.originalFeedbackMarkdown && <Button secondary label={showOriginal ? "원본 피드백 닫기" : "외부 AI 원본 피드백"}
            onPress={() => setShowOriginal(!showOriginal)} />}
          {showOriginal && <ServiceText>{result.originalFeedbackMarkdown}</ServiceText>}
        </ServiceCard>
      )}
      {result?.items.map(({ item, status, officialScore, feedback }) => (
        <ServiceCard key={item.itemId}>
          <ServiceText heading>{item.promptText}</ServiceText>
          <ServiceText>답안 · {item.answerText}</ServiceText>
          <ServiceText>{resultStatus[status] ?? status}{officialScore == null ? "" : " · 공식 " + officialScore + "점"}</ServiceText>
          {item.externalScore != null && <ServiceText>외부 AI 잠정 점수 {item.externalScore}점</ServiceText>}
          {feedback?.summary && <ServiceText>{feedback.summary}</ServiceText>}
          {feedback?.explanation && <ServiceText>{feedback.explanation}</ServiceText>}
          {(feedback?.corrections ?? []).map((row, index) =>
            <ServiceText key={index}>{row.original} → {row.corrected} · {row.explanation}</ServiceText>)}
          {[...(feedback?.strengths ?? []), ...(feedback?.improvements ?? []), ...(feedback?.recommendedAnswers ?? [])]
            .map((line, index) => <ServiceText key={index}>{line}</ServiceText>)}
          {!!item.externalFeedbackMarkdown && <ServiceText>{item.externalFeedbackMarkdown}</ServiceText>}
        </ServiceCard>
      ))}
    </>
  );
}
