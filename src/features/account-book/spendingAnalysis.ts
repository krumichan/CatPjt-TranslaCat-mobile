import type { SpendingAnalysisPeriod, SpendingAnalysisResponse } from "./analysis-types.ts";

export function analysisLocale(locale: string): "ko" | "ja" | "en" {
  return locale === "ko" || locale === "en" ? locale : "ja";
}

/** 유효한 선택 월을 분석 입력으로 옮긴다. 기간이 없거나 범위를 벗어나면 검사 시점의 기기 연·월을 사용한다. */
export function initialAnalysisInputs(selectedMonth: string, now = new Date()) {
  const match = /^(\d{4})-(\d{2})$/.exec(selectedMonth);
  const valid = match && Number(match[1]) >= 2000 && Number(match[1]) <= 9998 && Number(match[2]) >= 1 && Number(match[2]) <= 12;
  const year = valid ? match[1] : String(now.getFullYear());
  const month = valid ? match[2] : String(now.getMonth() + 1).padStart(2, "0");
  return { monthValue: `${year}-${month}`, yearValue: year };
}

/** 월간·연간 화면 입력의 형식을 확인해 API 기간을 반환한다. 지원 연도나 달을 벗어나면 null이다. */
export function parseAnalysisPeriod(
  periodType: SpendingAnalysisPeriod["periodType"],
  monthValue: string,
  yearValue: string
): SpendingAnalysisPeriod | null {
  if (periodType === "MONTHLY") {
    const match = /^(\d{4})-(\d{2})$/.exec(monthValue);
    if (!match
      || Number(match[1]) < 2000
      || Number(match[1]) > 9998
      || Number(match[2]) < 1
      || Number(match[2]) > 12) return null;
    return { periodType, year: Number(match[1]), month: Number(match[2]) };
  }
  if (!/^\d{4}$/.test(yearValue) || Number(yearValue) < 2000 || Number(yearValue) > 9998) return null;
  return { periodType, year: Number(yearValue) };
}

export function analysisScopeKey(accountBookId: number, period: SpendingAnalysisPeriod | null, locale: string) {
  return period ? `${accountBookId}:${period.periodType}:${period.year}:${period.month ?? "ALL"}:${locale}` : "INVALID";
}

export function matchesAnalysisPeriod(response: SpendingAnalysisResponse, period: SpendingAnalysisPeriod, accountBookId: number) {
  return response.periodType === period.periodType && response.year === period.year
    && (response.month ?? undefined) === period.month
    && response.findings.every(finding => finding.evidenceTransactions.every(transaction =>
      transaction.accountBookId === accountBookId && transaction.type === "EXPENSE"));
}

/** 분석 응답의 종료 경계를 UTC 달력에서 하루 빼 화면 날짜로 바꾼다. 시각 변환이 유효하지 않으면 원문을 유지한다. */
export function inclusiveAnalysisEnd(endExclusive: string) {
  const date = new Date(`${endExclusive.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return endExclusive;

  // 기기 시간대가 바뀌어도 월 경계가 이동하지 않도록 UTC 달력에서 전날을 계산한다.
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** 화면에서 동시에 분석 하나만 소유하도록 조정한다. 취소 뒤에는 지연 응답의 원래 요청 객체가 더 이상 유효하지 않다. */
export function createAnalysisRequestCoordinator() {
  let active: { controller: AbortController; scope: string } | null = null;
  return {
    /** 기간·언어 범위의 취소 핸들을 열고 현재 요청을 저장한다. 이미 실행 중이면 null이다. */
    start(scope: string) {
      if (active) return null;

      active = { controller: new AbortController(), scope };
      return active;
    },
    isCurrent(request: { controller: AbortController; scope: string }) {
      return active === request && !request.controller.signal.aborted;
    },
    finish(request: { controller: AbortController; scope: string }) {
      if (active === request) active = null;
    },
    cancel() {
      active?.controller.abort();
      active = null;
    },
  };
}
