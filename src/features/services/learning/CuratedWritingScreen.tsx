import { useState } from "react";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { ApiError } from "@/api/client";
import { runtime } from "@/config/runtime";
import { Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { LearningEntry, LearningRequestState } from "./LearningEntry";
import { useServiceQuery } from "../useServiceQuery";
import { AdvancedWritingQuestion } from "./AdvancedWritingQuestion";
import { curatedBase, localParagraphQa, parseWritingDate, validateCuratedSet, writingModes, type WritingMode, type WritingSet } from "./advancedWritingContracts";
import { LearningInput } from "./LearningInput";
import type { LanguageLearningUserSetting } from "./settingContracts";

const writingErrors: Record<string, string> = {
  WRITING_SET_NOT_FOUND: "선택한 날짜와 유형의 검수 작문 이력이 없어요.",
  WRITING_CONTENT_NOT_AVAILABLE: "현재 유형과 난이도에서 제공할 승인 문항이 부족해요.",
  WRITING_REPRACTICE_REQUIRED: "새 문항이 부족해요. 검수 문항 다시 연습을 선택할 수 있어요.",
  WRITING_ITEM_STALE: "문항이 변경됐어요. 검수 작문을 다시 열어 최신 문항을 확인해 주세요.",
  WRITING_REVIEW_EXPIRED: "이 작문의 복습 기간이 지났어요.",
  WRITING_REGENERATION_LIMIT: "오늘의 문항 교체 횟수를 모두 사용했어요.",
  LL_WRITING_REMOTE_DISABLED: "운영 서버에 검수 작문이 아직 연결되지 않았어요.",
};

export default function CuratedWritingScreen() {
  return (
    <ServicePage title="검수 작문" description="검수한 문항을 풀고 참고 답안과 체크리스트로 작성한 문장을 돌아보세요.">
      {(runtime.curatedWriting || localParagraphQa(runtime.apiBaseUrl, runtime.environment)) ? <LearningEntry><CuratedWritingGate /></LearningEntry> : (
        <ServiceCard><ServiceText>검수 작문은 운영 서버 연결과 승인 문항이 준비된 뒤 이용할 수 있어요.</ServiceText></ServiceCard>
      )}
    </ServicePage>
  );
}

// 학습 설정을 읽어 한국어 원문·일본어 학습 조합을 확인한 경우에만 검수 작문 화면을 연다.
function CuratedWritingGate() {
  const router = useRouter();
  const setting = useServiceQuery<LanguageLearningUserSetting>(["learning", "settings"], "/language-learning/settings");
  if (!setting.isSuccess) return <RequestState pending={setting.isLoading} error={setting.error} retry={() => { void setting.refetch(); }} />;
  if (!setting.data.configured || setting.data.originLanguage !== "ko" || setting.data.learningLanguage !== "ja") {
    return (
      <ServiceCard>
        <ServiceText>검수 작문은 기준 언어 한국어, 학습 언어 일본어로 설정했을 때 열려요.</ServiceText>
        <Button label="학습 설정 열기" secondary onPress={() => router.push("/learning/settings")} />
      </ServiceCard>
    );
  }
  return <CuratedWritingWorkspace />;
}

// 쓰기 유형별 다섯 문항과 날짜별 이력을 조회한다. 현재 문항의 초안은 리비전별로 보존하고 이력 화면에서는 제출을 열지 않는다.
function CuratedWritingWorkspace() {
  const command = useServiceCommand();
  const [mode, setMode] = useState<WritingMode>("TRANSLATION");
  const [set, setSet] = useState<WritingSet | null>(null);
  const [history, setHistory] = useState(false);
  const [date, setDate] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const validDate = parseWritingDate(date);
  const writingError = command.error instanceof ApiError
    ? writingErrors[command.error.serverCode ?? ""] ?? (command.error.status === 404 ? writingErrors.LL_WRITING_REMOTE_DISABLED : undefined)
    : undefined;

  // 요청의 쓰기 유형과 문항 구조가 확인된 뒤 화면을 갱신한다. 조회 결과와 제출 가능 모드가 다른 상태로 남지 않게 함께 전환한다.
  function load(path: string, body?: object, historyView = false) {
    void command.run(async (api, signal) => {
      const next = validateCuratedSet(await api.request<WritingSet>(curatedBase + path, {
        method: body ? "POST" : "GET", body, signal,
      }));
      if (next.writingType !== mode) throw new Error("WRITING_CURATED_CONTRACT_INVALID");
      return next;
    }, next => { setSet(next); setHistory(historyView); });
  }

  return (
    <>
      <ServiceCard>
        <ServiceText>다섯 문항을 풀고 참고 답안으로 확인하는 연습이에요.</ServiceText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {(Object.keys(writingModes) as WritingMode[]).map(type => <Button key={type} label={writingModes[type]}
            secondary={type !== mode} disabled={command.busy} onPress={() => {
              if (type !== mode) { setMode(type); setSet(null); setHistory(false); }
            }} />)}
        </View>
        <Button label="검수 작문 시작·이어하기" disabled={command.busy} onPress={() => load("/sets", { writingType: mode, rePractice: false })} />
        <Button label="검수 문항 다시 연습" secondary disabled={command.busy} onPress={() => load("/sets", { writingType: mode, rePractice: true })} />
        <LearningInput label="검수 작문 이력 날짜" value={date} maxLength={10} placeholder="YYYY-MM-DD"
          editable={!command.busy} onChangeText={setDate} />
        <Button label="검수 작문 이력 보기" secondary disabled={command.busy || !validDate}
          onPress={() => { if (validDate) load("/history/" + validDate + "?writingType=" + mode, undefined, true); }} />
      </ServiceCard>
      <LearningRequestState pending={command.busy} error={writingError ? undefined : command.error} />
      {writingError && <ServiceCard><ServiceText>{writingError}</ServiceText></ServiceCard>}
      {set && (
        <>
          <ServiceText heading>{set.learningDate} · {history ? "이전 검수 작문" : writingModes[set.writingType]}</ServiceText>
          <ServiceText>제출 {set.items.filter(item => item.answered).length}/{set.sentenceCount}</ServiceText>
          {!history && set.items.some(item => item.canSubmit) && (
            <Button label="미응답 문항 교체" secondary disabled={command.busy}
              onPress={() => load("/sets/" + set.dailySetId + "/replace", { rePractice: set.rePractice })} />
          )}
          {set.items.map(item => {
            // 문항 교체가 같은 위치에 들어와도 이전 초안이 재사용되지 않게 세트·문항·리비전을 묶는다.
            const key = set.dailySetId + ":" + item.itemId + ":" + item.contentRevision;
            return <AdvancedWritingQuestion key={key} item={item} answer={drafts[key] ?? ""} busy={command.busy} maxLength={3000}
              readOnly={history} onChange={value => setDrafts(current => ({ ...current, [key]: value }))}
              onSubmit={answer => load("/items/" + item.itemId + "/answers", { answer, contentRevision: item.contentRevision })} />;
          })}
        </>
      )}
    </>
  );
}
