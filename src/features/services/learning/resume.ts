import type { ListeningSession } from "./listeningContracts";

type Session = Pick<ListeningSession, "sessionId" | "status" | "completedItemCount" | "targetItemCount" | "resumableUntil">;

/** 서버가 진행 중으로 확인한 듣기 세트 중 재개 기한과 남은 문항을 충족하는 항목만 홈에 제공한다. */
export function resumeListening(value: { active: boolean; session: Session | null } | undefined, now: number) {
  const item = value?.active && value.session;
  if (!item || !Number.isSafeInteger(item.sessionId) || item.sessionId < 1
    || (item.status !== "READY" && item.status !== "IN_PROGRESS")
    || !Number.isInteger(item.completedItemCount) || item.completedItemCount < 0) return;

  // 기한을 해석할 수 없거나 마지막 응답이 끝난 세트는 이어하기를 안내하지 않는다.
  const until = Date.parse(item.resumableUntil);
  if (!Number.isFinite(until) || until <= now
    || (item.targetItemCount !== undefined && item.completedItemCount >= item.targetItemCount)) return;
  return { ...item, until };
}

export type PracticeDomain = "READING" | "VOCABULARY";
export type TodayStatus = { mode: string; answeredCount: number; questionCount: number };

const reading = ["COMPREHENSION", "STRUCTURE", "CONTEXT_INFERENCE"] as const;
type Reading = typeof reading[number];
export type PracticeMode = Reading | "CONTEXTUAL_CHOICE";

// 경로 파라미터만으로 연습 세트를 열지 않는다. 오늘 남은 문항이 있는 서버 응답의 모드만 이어서 연다.
export function resumeMode(domain: PracticeDomain, entries?: TodayStatus[], requested?: string): PracticeMode | undefined {
  const allowed: readonly PracticeMode[] = domain === "READING" ? reading : ["CONTEXTUAL_CHOICE"];
  return allowed.find(mode => (!requested || mode === requested) && entries?.some(item =>
    item.mode === mode && Number.isInteger(item.answeredCount) && Number.isInteger(item.questionCount)
    && item.answeredCount >= 0 && item.questionCount > item.answeredCount));
}
