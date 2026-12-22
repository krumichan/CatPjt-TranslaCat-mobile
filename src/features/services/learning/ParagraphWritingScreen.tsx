import { useState } from "react";
import { View } from "react-native";

import { runtime } from "@/config/runtime";
import { Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { useServiceQuery } from "../useServiceQuery";
import { AdvancedWritingQuestion } from "./AdvancedWritingQuestion";
import {
  localParagraphQa, paragraphBase, parseWritingDate, validateParagraphConfig, validateParagraphPlan,
  validateParagraphPreview, writingModes, type ParagraphConfig, type ParagraphPlan, type ParagraphPreview,
  type WritingMode
} from "./advancedWritingContracts";
import { LearningInput } from "./LearningInput";

/** 로컬 검수 설정이 허용된 환경에서만 문단 작문 화면을 연다. 그 외 환경은 안내만 표시한다. */
export default function ParagraphWritingScreen() {
  const localQa = localParagraphQa(runtime.apiBaseUrl, runtime.environment);
  return (
    <ServicePage title="문단 작문 QA" description="로컬 검수 환경에서 문단 단위로 연습하고 피드백을 확인하세요.">
      {localQa ? <ParagraphGate /> : <ServiceCard><ServiceText>문단 작문은 로컬 검수 환경에서 열려요.</ServiceText></ServiceCard>}
    </ServicePage>
  );
}

// 문단 작문 설정을 서버에서 읽고 범위·페이지 크기 계약을 확인한 뒤 편집 화면을 연다.
function ParagraphGate() {
  const query = useServiceQuery<ParagraphConfig>(["learning", "paragraph", "config"], paragraphBase + "/config");
  if (!query.data) return <RequestState pending={query.isLoading} error={query.error} retry={() => { void query.refetch(); }} />;

  try {
    validateParagraphConfig(query.data);
  } catch {
    return <ServiceText>서버의 문단 작문 QA 설정을 확인해 주세요.</ServiceText>;
  }


  return <ParagraphWorkspace config={query.data} />;
}

// 검증된 설정으로 미리보기·편집과 읽기 전용 이력 조회를 제공한다.
// 저장 요청은 현재 계획이나 문항의 리비전을 사용하고, 초안은 문항과 콘텐츠 리비전별로 구분한다.
function ParagraphWorkspace({ config }: { config: ParagraphConfig }) {
  const command = useServiceCommand();
  const [mode, setMode] = useState<WritingMode>("TRANSLATION");
  const [target, setTarget] = useState(String(config.defaultTargetItemCount));
  const [rePractice, setRePractice] = useState(false);
  const [preview, setPreview] = useState<ParagraphPreview | null>(null);
  const [plan, setPlan] = useState<ParagraphPlan | null>(null);
  const [history, setHistory] = useState(false);
  const [date, setDate] = useState("");
  const [page, setPage] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 숫자 문자열의 형식을 먼저 제한한 뒤 서버 설정 범위와 비교해 미리보기·목표 변경을 제어한다.
  const targetCount = Number(target);
  const validTarget = /^\d+$/.test(target)
    && Number.isSafeInteger(targetCount)
    && targetCount >= config.minTargetItemCount
    && targetCount <= config.maxTargetItemCount;
  const input = { writingType: mode, targetItemCount: targetCount, rePractice };
  const validDate = parseWritingDate(date);
  const pages = Math.max(1, Math.ceil((plan?.items.length ?? 0) / config.pageSize));

  // 요청 본문이 있으면 계획 변경을 POST하고, 없으면 지정 경로를 조회한다.
  // 잘못된 모드나 응답은 오류로 남기며, 성공한 계획만 선택 화면과 페이지에 반영한다.
  function load(path: string, body?: object, historyView = history) {
    void command.run(async (api, signal) => {
      // 계획 형식과 현재 쓰기 모드를 확인해 다른 모드의 응답으로 작성 중인 화면을 덮지 않는다.
      const next = validateParagraphPlan(await api.request<ParagraphPlan>(paragraphBase + path, {
        method: body ? "POST" : "GET", body, signal,
      }));
      if (next.writingType !== mode) throw new Error("WRITING_PARAGRAPH_CONTRACT_INVALID");
      return next;
    }, next => {
      // 세트가 바뀌면 첫 페이지로 돌아가고, 갱신으로 문항 수가 줄면 마지막 페이지 이하로 맞춘다.
      if (plan?.dailySetId !== next.dailySetId) setPage(0);
      setPage(current => Math.min(current, Math.max(0, Math.ceil(next.items.length / config.pageSize) - 1)));
      setPlan(next);
      setHistory(historyView);
      setPreview(null);
    });
  }

  return (
    <>
      <ServiceCard>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {(Object.keys(writingModes) as WritingMode[]).map(type => <Button key={type} label={writingModes[type]}
            secondary={type !== mode} disabled={command.busy} onPress={() => {
              if (type !== mode) { setMode(type); setPreview(null); setPlan(null); setHistory(false); setConfirmDelete(false); }
            }} />)}
        </View>
        <LearningInput label="목표 문항 수" keyboardType="number-pad" value={target} editable={!command.busy}
          onChangeText={value => { setTarget(value); setPreview(null); }} />
        <ServiceText>선택 가능 {config.minTargetItemCount}~{config.maxTargetItemCount}문항</ServiceText>
        <Button secondary={!rePractice} label="이전 문항 다시 연습" disabled={command.busy}
          onPress={() => { setRePractice(!rePractice); setPreview(null); }} />
        <Button label="문단 작문 문항 미리보기" disabled={command.busy || !validTarget} onPress={() => {
          setPreview(null);
          void command.run(async (api, signal) => validateParagraphPreview(await api.request<ParagraphPreview>(paragraphBase + "/preview", {
            method: "POST", body: input, signal,
          }), input), setPreview);
        }} />
        {preview && (
          <>
            <ServiceText>준비된 문항 {preview.acquiredItemCount}/{preview.targetItemCount} · 부족 {preview.remainingItemCount}문항</ServiceText>
            {preview.shortages.map((row, index) => <ServiceText key={index}>{row.difficulty} · 난이도 {row.targetBand} · {row.missingCount}문항 부족</ServiceText>)}
            {preview.canStart && <Button label={preview.requiresPartialConsent ? "준비된 문항으로 시작" : "문단 작문 시작"}
              disabled={command.busy} onPress={() => load("", { ...input, allowPartial: preview.requiresPartialConsent }, false)} />}
          </>
        )}
        <LearningInput label="문단 작문 이력 날짜" value={date} maxLength={10} placeholder="YYYY-MM-DD"
          editable={!command.busy} onChangeText={setDate} />
        <Button label="문단 작문 이력 보기" secondary disabled={command.busy || !validDate} onPress={() => {
          if (validDate) load("/history/" + validDate + "?writingType=" + mode, undefined, true);
        }} />
      </ServiceCard>
      <RequestState pending={command.busy} error={command.error} />
      {plan && (
        <>
          <ServiceCard>
            <ServiceText heading>{plan.learningDate} · 문단 작문</ServiceText>
            <ServiceText>문항 {plan.acquiredItemCount}/{plan.targetItemCount} · 제출 {plan.submittedItemCount} · 피드백 {plan.feedbackCompletedItemCount}</ServiceText>
            <Button label="문단 작문 상태 새로고침" secondary disabled={command.busy} onPress={() => load("/" + plan.dailySetId)} />
            {!history && (
              <>
                <Button label="문단 작문 목표 늘리기" secondary disabled={command.busy || !validTarget || targetCount <= plan.targetItemCount}
                  onPress={() => load("/" + plan.dailySetId + "/target", { targetItemCount: targetCount, planRevision: plan.planRevision })} />
                <Button label="부족한 문항 이어서 준비" secondary disabled={command.busy || plan.remainingItemCount === 0}
                  onPress={() => load("/" + plan.dailySetId + "/restore", { planRevision: plan.planRevision })} />
                <Button label="문단 작문 계획 삭제" secondary disabled={command.busy} onPress={() => setConfirmDelete(!confirmDelete)} />
                {confirmDelete && <Button label="문단 작문 삭제 확인" disabled={command.busy} onPress={() => {
                  void command.run(async (api, signal) => {
                    const result = await api.request<{ dailySetId: number; deleted: boolean }>(paragraphBase + "/" + plan.dailySetId + "/delete", {
                      method: "POST", body: { planRevision: plan.planRevision }, signal,
                    });

                    // 서버가 화면에 열려 있던 세트의 삭제를 확인한 뒤에만 계획 화면을 닫는다.
                    if (result.dailySetId !== plan.dailySetId || result.deleted !== true)
                      throw new Error("WRITING_PARAGRAPH_CONTRACT_INVALID");
                  }, () => { setPlan(null); setConfirmDelete(false); });
                }} />}
              </>
            )}
          </ServiceCard>
          {plan.items.slice(page * config.pageSize, (page + 1) * config.pageSize).map(item => {
            const key = plan.dailySetId + ":" + item.itemId + ":" + item.contentRevision;
            return <AdvancedWritingQuestion key={key} item={item} answer={drafts[key] ?? ""} busy={command.busy}
              maxLength={config.answerMaxLength} readOnly={history} onChange={value => setDrafts(current => ({ ...current, [key]: value }))}
              onSubmit={answer => load("/items/" + item.itemId + "/answers", { answer, contentRevision: item.contentRevision })}
              onRetry={answerId => load("/answers/" + answerId + "/feedback/retry", {})} />;
          })}
          {pages > 1 && (
            <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8 }}>
              <Button label="이전 페이지" secondary disabled={command.busy || page === 0} onPress={() => setPage(page - 1)} />
              <ServiceText>{page + 1}/{pages}</ServiceText>
              <Button label="다음 페이지" secondary disabled={command.busy || page + 1 === pages} onPress={() => setPage(page + 1)} />
            </View>
          )}
        </>
      )}
    </>
  );
}
