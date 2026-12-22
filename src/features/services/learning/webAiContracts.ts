export const webAiBase = "/language-learning/web-ai";

export const areaLabels = {
  WRITING_TRANSLATION: "번역 작문", WRITING_GUIDED: "조건 작문", WRITING_FREE: "자유 작문",
  READING_COMPREHENSION: "내용 이해", READING_STRUCTURE: "문장 구조", READING_CONTEXT_INFERENCE: "문맥 추론",
  SPEAKING_READ_ALOUD: "낭독", SPEAKING_GUIDED: "조건 말하기", SPEAKING_FREE: "자유 말하기",
  LISTENING_DICTATION: "받아쓰기", LISTENING_COMPREHENSION: "듣기 이해", LISTENING_SUMMARY: "듣기 요약",
};
export type AreaCode = keyof typeof areaLabels;
export type Keyword = { key: string; text: string; canonicalKey: string | null };
export type Allocation = { code: string; easy: number; standard: number; hard: number };
export type PlanFields = {
  id: string; name: string; timezone: string; time: string; recurrence: "DAILY" | "WEEKLY" | "MONTHLY";
  weekdays: number[]; monthDays: number[]; includeLastDay: boolean; areas: Allocation[];
  keywordMode: "DEFAULT" | "CUSTOM"; keywords: Keyword[]; focus: string; enabled: boolean; revision?: number;
};
export type Plan = PlanFields & { revision: number };
export type Run = { id: string; planId: string; prompt: string };
type SubmittedItem = {
  itemId: string; areaCode: string; difficulty: string; promptText: string; answerText: string;
  passageText?: string | null; sourceText?: string | null; requiredIntents: string[]; externalScore?: number | null;
  externalFeedbackMarkdown: string; keywordKeys: string[];
};
export type ImportBody = { runId: string; submissionId: string; originalFeedbackMarkdown: string; items: SubmittedItem[] };
export type WebAiResult = {
  id: string; runId: string; status: string; planName: string; learningDate?: string; createdAt: string;
  originalFeedbackMarkdown: string;
  items: {
    item: SubmittedItem; status: string; officialScore: number | null; reason?: string | null;
    feedback?: {
      summary?: string; strengths?: string[]; improvements?: string[]; corrections?: {
        original: string; corrected: string; explanation: string;
      }[]; recommendedAnswers?: string[]; explanation?: string
    };
  }[];
};

export function planPath(id: string) {
  return webAiBase + "/plans/" + encodeURIComponent(id);
}

export function planRequest(plan: PlanFields) {
  // 요청에는 폼 데이터와 동시 수정 검사용 리비전만 넣는다. 학습 언어는 서버 공통 설정을 따른다.
  const { id, name, timezone, time, recurrence, weekdays, monthDays, includeLastDay,
    areas, keywordMode, keywords, focus, enabled, revision } = plan;
  return {
    id, name: name.trim(), timezone: timezone.trim(), time, recurrence, weekdays, monthDays,
    includeLastDay, areas, keywordMode, keywords, focus: focus.trim(), enabled, revision
  };
}

/** 일정·문항·키워드 설정에서 첫 번째 오류를 사용자에게 표시할 문자열로 반환한다. 검사를 마치면 null이다. */
export function planIssue(plan: PlanFields): string | null {
  if (!plan.name.trim()) return "계획 이름을 입력해 주세요.";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(plan.time)) return "실행 시각을 HH:mm 형식으로 입력해 주세요.";

  // 이름과 시간의 입력 형태를 검사한 뒤 시간대와 반복의 실제 범위를 확인한다.
  try { new Intl.DateTimeFormat("ko", { timeZone: plan.timezone.trim() }); }
  catch { return "시간대를 Asia/Seoul 같은 형식으로 입력해 주세요."; }
  if (plan.recurrence === "WEEKLY" && !plan.weekdays.length) return "요일을 선택해 주세요.";
  if (plan.recurrence === "MONTHLY"
    && !plan.monthDays.length
    && !plan.includeLastDay) return "날짜나 말일을 선택해 주세요.";
  if (plan.areas.some(area => !Object.hasOwn(areaLabels, area.code))) return "이전 영역을 제거하고 세부 연습 유형으로 다시 선택해 주세요.";

  // 지원하는 연습 영역을 확인한 뒤 각 배분의 수량을 비교한다. 커스텀 키워드가 필요하면 마지막에 선택을 확인한다.
  const counts = plan.areas.flatMap(({ easy, standard, hard }) => [easy, standard, hard]);
  if (counts.some(count => !Number.isSafeInteger(count) || count < 0)) return "문항 수를 0 이상의 정수로 입력해 주세요.";
  if (!counts.some(count => count > 0)) return "연습 유형과 문항 수를 정해 주세요.";
  if (plan.keywordMode === "CUSTOM" && !plan.keywords.length) return "이 계획에 사용할 키워드를 선택해 주세요.";
  return null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(x => typeof x === "string");
const text = (value: unknown): value is string => typeof value === "string";
const optionalText = (value: unknown): value is string | null | undefined => value == null || text(value);

/** 외부 AI가 반환한 결과 JSON을 내부 제출 모델로 해석한다. 같은 회차·제출 ID와 답안 내용을 보존하고 중복·형식 오류는 거절한다. */
export function parseWebAiImport(raw: string): ImportBody {
  // JSON 블록의 바깥 표시만 제거한다. 재전송할 회차, 제출 ID와 답안은 그대로 보존한다.
  const input: unknown = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*\n?/i, "").replace(/\n?\x60{3}\s*$/, ""));
  if (!isRecord(input)) throw new Error("INVALID_RESULT_JSON");

  const { runId, submissionId, originalFeedbackMarkdown, items } = input;
  if (
    !text(runId)
    || !runId.trim()
    || !text(submissionId)
    || !submissionId.trim()
    || !text(originalFeedbackMarkdown)
    || !Array.isArray(items)
    || items.length < 1
    || items.length > 10
  ) throw new Error("INVALID_RESULT_JSON");

  // 회차 봉투와 일괄 크기를 먼저 확인하고 각 답안의 유형, 원문, 피드백과 선택적 외부 점수를 검사한다.
  const normalized = items.map((item: unknown): SubmittedItem => {
    if (!isRecord(item)) throw new Error("INVALID_RESULT_JSON");

    const { itemId, areaCode, difficulty, promptText, answerText, passageText, sourceText,
      requiredIntents = [], externalScore, externalFeedbackMarkdown = "", keywordKeys = [] } = item;
    if (!text(itemId) || !itemId.trim() || !text(areaCode) || !text(difficulty)
      || !["EASY", "STANDARD", "HARD"].includes(difficulty) || !text(promptText) || !text(answerText)
      || !optionalText(passageText) || !optionalText(sourceText) || !strings(requiredIntents)
      || (externalScore != null && (typeof externalScore !== "number" || !Number.isFinite(externalScore)))
      || !text(externalFeedbackMarkdown) || !strings(keywordKeys)) throw new Error("INVALID_RESULT_JSON");
    return {
      itemId, areaCode, difficulty, promptText, answerText, passageText, sourceText, requiredIntents,
      externalScore, externalFeedbackMarkdown, keywordKeys
    };
  });

  // 항목의 전체 값을 해석한 뒤 같은 회차에서 문항 ID가 중복되지 않는지 확인한다.
  if (new Set(normalized.map(item => item.itemId)).size !== normalized.length) throw new Error("INVALID_RESULT_JSON");
  return { runId, submissionId, originalFeedbackMarkdown, items: normalized };
}

export const resultStatus: Record<string, string> = {
  PENDING: "검증 대기", PROCESSING: "검증 중", VERIFIED: "검증 완료", PARTIAL: "일부 검증 완료",
  SUCCEEDED: "검증 완료", SUCCESS: "검증 완료", FAILED: "검증 실패", REJECTED: "검증 거부", COACHING: "학습 피드백",
};
