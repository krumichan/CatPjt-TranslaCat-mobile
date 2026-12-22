import { useEffect, useState } from "react";
import { useFocusedActive } from "@/realtime/useActivity";
import { learningReadiness } from "../learning/learningReadiness";
import type { LevelTestStatus } from "../learning/levelContracts";
import type { ListeningActiveSession } from "../learning/listeningContracts";
import { resumeListening, resumeMode, type PracticeDomain, type TodayStatus } from "../learning/resume";
import type { LanguageLearningUserSetting } from "../learning/settingContracts";
import { useServiceQuery } from "../useServiceQuery";

// 설정과 초기 레벨을 확인한 뒤에만 오늘의 읽기·어휘 진행도를 읽는다. 홈에서 새 세트를 만들지 않는다.
function useProgress(domain: PracticeDomain, enabled: boolean) {
  const status = useServiceQuery<TodayStatus[]>(["learning", "practice-status"],
    enabled ? "/language-learning/practice/today/status?domain=" + domain : null);
  if (!enabled || !status.isSuccess || status.isFetching) return;

  const mode = resumeMode(domain, status.data);
  const item = status.data?.find(entry => entry.mode === mode);
  if (mode && item) return { ...item, domain, mode };
}

/** 이어하기 홈이 보일 때에만 현재 계정의 학습 상태를 확인한다. 설정 누락과 조회 실패는 일반 바로가기로 복구한다. */
export function useHomePractice(resume: boolean) {
  const focused = useFocusedActive();
  const enabled = resume && focused;
  const settings = useServiceQuery<LanguageLearningUserSetting>(["learning", "settings"],
    enabled ? "/language-learning/settings" : null);
  const configured = enabled && settings.isSuccess && settings.data?.configured;
  const level = useServiceQuery<LevelTestStatus>(["learning", "level-status"],
    configured ? "/language-learning/level-test/status" : null);
  const ready = configured && settings.data && level.isSuccess && learningReadiness(settings.data, level.data) === "ready";

  // 듣기 문제의 재개 기한이 지나면 별도 새로고침 없이 다음 허용 영역으로 바꾼다.
  const active = useServiceQuery<ListeningActiveSession>(["learning", "listening-active"],
    ready ? "/language-learning/listening/sessions/active" : null);
  const [clock, setClock] = useState(Date.now);
  const session = resumeListening(ready && active.isSuccess ? active.data : undefined, Math.max(clock, active.dataUpdatedAt));
  const until = session?.until;
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => setClock(Date.now()), Math.min(2_147_483_647, Math.max(1, until - Date.now())));
    return () => clearTimeout(timer);
  }, [clock, until]);

  // 진행 중인 듣기가 없으면 읽기·어휘 중 이미 답을 제출한 모드를 먼저 제시한다.
  const reading = useProgress("READING", !!ready && !session);
  const vocabulary = useProgress("VOCABULARY", !!ready && !session);
  if (session) return {
    domain: "LISTENING" as const,
    answeredCount: session.completedItemCount,
    questionCount: session.targetItemCount,
  };
  return reading?.answeredCount ? reading : vocabulary?.answeredCount ? vocabulary : reading ?? vocabulary;
}
