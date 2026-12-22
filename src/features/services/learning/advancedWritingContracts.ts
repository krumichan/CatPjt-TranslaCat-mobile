export const curatedBase = "/language-learning/writing/curated";
export const paragraphBase = curatedBase + "/plans";
export const writingModes = { TRANSLATION: "번역 작문", GUIDED: "조건 작문", FREE: "자유 작문" };
export type WritingMode = keyof typeof writingModes;
type Difficulty = "REVIEW" | "NORMAL" | "CHALLENGE";
type FeedbackLine = { originText: string; learningText: string };
export type WritingItem = {
  itemId: number; originText: string; contentRevision: string; difficulty: Difficulty;
  providedFacts: string[]; requiredIntents: string[]; responseConstraints: string[]; taskRequirements?: string[];
  canSubmit: boolean; answered: boolean; workload?: { sourceCharacterCount: number };
  reference?: { checklist: string[]; referenceAnswers: string[]; alternativeNote: string; isOnlyCorrectAnswer: false } | null;
  attempts: {
    answerId: number; answer: string; feedback?: {
      status: "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED" | "UNCERTAIN"; canRetry: boolean;
      result: {
        resultPolicy: "REFERENCE_ONLY"; observations: (FeedbackLine & { status: string; answerQuotes: string[] })[];
        necessaryCorrections: (FeedbackLine & { original: string; replacement: string })[];
        optionalAlternatives: (FeedbackLine & { original: string; replacement: string })[];
        uncertainties: FeedbackLine[]
      } | null;
    }
  }[];
};
export type WritingSet = {
  dailySetId: number; learningDate: string; writingType: WritingMode; policyVersion: string; resultPolicy: "REFERENCE_ONLY";
  sentenceCount: number; generatedItemCount: number; replacementCount: number; rePractice: boolean;
  status: "READY" | "PARTIAL" | "COMPLETED" | "BLOCKED"; items: WritingItem[];
};
export type ParagraphConfig = {
  policyVersion: string; defaultTargetItemCount: number; minTargetItemCount: number; maxTargetItemCount: number;
  pageSize: number; answerMaxLength: number; qaOnly: boolean;
};
export type ParagraphPreview = {
  policyVersion: string; resultPolicy: "REFERENCE_ONLY"; writingType: WritingMode; rePractice: boolean; qaOnly: boolean;
  targetItemCount: number; acquiredItemCount: number; remainingItemCount: number;
  desiredDistribution: Record<Difficulty, number>; actualDistribution: Record<Difficulty, number>;
  shortages: { difficulty: Difficulty; targetBand: number; missingCount: number }[];
  canStart: boolean; requiresPartialConsent: boolean;
};
export type ParagraphPlan = WritingSet & Omit<ParagraphPreview, "canStart" | "requiresPartialConsent" | "qaOnly"> & {
  planRevision: number; submittedItemCount: number; feedbackCompletedItemCount: number;
};
const paragraphPolicy = "curated-writing-variable-n-v1";
const integer = (value: number, min: number) => Number.isSafeInteger(value) && value >= min;
const publicId = (value: number) => Number.isSafeInteger(value) && value < 0;
const validItemIds = (items: WritingItem[]) => items.every(item =>
  publicId(item.itemId) && item.attempts.every(attempt => publicId(attempt.answerId)));

export function localParagraphQa(base: string | null, environment: string) {
  // 웹의 문단 QA 범위를 따른다. 운영 URL이나 preview/production에서는 화면 진입과 조회를 모두 막는다.
  if (environment !== "development" || !base) return false;

  try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname); }
  catch { return false; }
}

/** YYYY-MM-DD 형식으로 실제 UTC 달력에 존재하는 날짜만 반환한다. 입력 형식이나 날짜가 잘못되면 null이다. */
export function parseWritingDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;

  // 형식 통과 뒤 정규화한 날짜를 원본과 대조해 없는 날짜가 다음 달로 이월되며 통과하지 않게 한다.
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

export function validateCuratedSet(set: WritingSet) {
  if (set.policyVersion !== "curated-writing-v1" || set.resultPolicy !== "REFERENCE_ONLY"
    || set.sentenceCount !== 5 || set.generatedItemCount !== 5 || set.items.length !== 5
    || !publicId(set.dailySetId) || !validItemIds(set.items)) throw new Error("WRITING_CURATED_CONTRACT_INVALID");
  return set;
}

export function validateParagraphConfig(config: ParagraphConfig) {
  if (config.policyVersion !== paragraphPolicy || config.qaOnly !== true || !integer(config.minTargetItemCount, 1)
    || !integer(config.defaultTargetItemCount, config.minTargetItemCount)
    || !integer(config.maxTargetItemCount, config.defaultTargetItemCount)
    || !integer(config.pageSize, 1) || !integer(config.answerMaxLength, 1)) throw new Error("WRITING_PARAGRAPH_CONTRACT_INVALID");
  return config;
}

function validateCounts(value: ParagraphPreview | ParagraphPlan) {
  const { targetItemCount, acquiredItemCount, remainingItemCount } = value;
  if (value.policyVersion !== paragraphPolicy || value.resultPolicy !== "REFERENCE_ONLY"
    || !integer(targetItemCount, 1) || !integer(acquiredItemCount, 0) || !integer(remainingItemCount, 0)
    || acquiredItemCount + remainingItemCount !== targetItemCount) throw new Error("WRITING_PARAGRAPH_CONTRACT_INVALID");
}

/** 조회 결과가 요청한 쓰기 유형·개수·복습 여부와 같을 때 반환한다. QA 전용과 부분 제공 동의 조건이 맞지 않으면 오류다. */
export function validateParagraphPreview(preview: ParagraphPreview, input: {
  writingType: WritingMode; targetItemCount: number; rePractice: boolean;
}) {
  validateCounts(preview);

  // 공통 정책·수량을 먼저 검사하고, 그다음 현재 입력과 동의 범위가 달라지지 않았는지 대조한다.
  if (
    preview.qaOnly !== true
    || preview.writingType !== input.writingType
    || preview.targetItemCount !== input.targetItemCount
    || preview.rePractice !== input.rePractice
    || preview.requiresPartialConsent !== (preview.remainingItemCount > 0)
  ) {
    throw new Error("WRITING_PARAGRAPH_CONTRACT_INVALID");
  }
  return preview;
}

/** 저장한 문단 연습의 수량, 공개 ID, 리비전과 제출 수를 대조한다. 미리보기와 공통인 수량 계약도 별도로 확인한다. */
export function validateParagraphPlan(plan: ParagraphPlan) {
  validateCounts(plan);

  // 얻은 개수와 실제 항목 수가 맞고 제출 수도 그 안에 있을 때만 연습 화면이 리비전과 문항을 채택한다.
  if (
    !publicId(plan.dailySetId)
    || !validItemIds(plan.items)
    || !integer(plan.planRevision, 1)
    || plan.items.length !== plan.acquiredItemCount
    || plan.generatedItemCount !== plan.acquiredItemCount
    || plan.sentenceCount !== plan.targetItemCount
    || !integer(plan.submittedItemCount, 0)
    || plan.submittedItemCount > plan.acquiredItemCount
  ) {
    throw new Error("WRITING_PARAGRAPH_CONTRACT_INVALID");
  }
  return plan;
}
