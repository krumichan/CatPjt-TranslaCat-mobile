import assert from "node:assert/strict";
import test from "node:test";

import { createApiClient } from "../src/api/client.ts";
import { localParagraphQa, parseWritingDate, validateCuratedSet, validateParagraphPlan, validateParagraphPreview,
  type ParagraphPlan, type ParagraphPreview, type WritingSet } from "../src/features/services/learning/advancedWritingContracts.ts";
import { parseWebAiImport, planRequest, type Plan, type PlanFields } from "../src/features/services/learning/webAiContracts.ts";
import { buildScheduledPrompt } from "../src/features/services/learning/webAiScheduledPrompt.ts";

const item = { itemId: "question-1", areaCode: "WRITING_GUIDED", difficulty: "STANDARD",
  promptText: "문항", answerText: " 答え ", externalFeedbackMarkdown: "# 전체 피드백" };
const submission = { runId: "run-1", submissionId: "same-id", originalFeedbackMarkdown: "**원본**", items: [item] };

test("검수 작문의 이력 없음과 운영 경로 미지원 응답을 구분한다", async () => {
  const path = "/language-learning/writing/curated/history/2026-11-08?writingType=TRANSLATION";
  const api = createApiClient({
    baseUrl: "https://fixture.invalid/api/v1", accessToken: async () => "synthetic",
    fetcher: async () => new Response(JSON.stringify({ body: { errorCode: "WRITING_SET_NOT_FOUND" } }), { status: 404 }),
  });
  const missingRoute = createApiClient({
    baseUrl: "https://fixture.invalid/api/v1", accessToken: async () => "synthetic",
    fetcher: async () => new Response("Not found", { status: 404 }),
  });
  await assert.rejects(api.request(path), { status: 404, serverCode: "WRITING_SET_NOT_FOUND" });
  await assert.rejects(missingRoute.request(path), { status: 404, serverCode: undefined });
});

test("외부 AI 코드 블록 가져오기는 재전송 ID와 학습 답안을 보존하고 연결 키를 제거한다", () => {
  const payload = JSON.stringify({ ...submission, connectionToken: "synthetic-only" });
  const parsed = parseWebAiImport("\x60\x60\x60json\n" + payload + "\n\x60\x60\x60");
  assert.equal(parsed.runId, "run-1");
  assert.equal(parsed.submissionId, "same-id");
  assert.equal(parsed.items[0].answerText, " 答え ");
  assert.equal(parsed.originalFeedbackMarkdown, "**원본**");
  assert.deepEqual(parsed.items[0].keywordKeys, []);
  assert.ok(!("connectionToken" in parsed));
});

test("외부 AI 가져오기는 빈 답안 목록, 중복 문항, 서버 배치 초과를 막는다", () => {
  for (const items of [[], [item, item], Array.from({ length: 11 }, (_, i) => ({ ...item, itemId: "item-" + i }))]) {
    assert.throws(() => parseWebAiImport(JSON.stringify({ ...submission, items })), /INVALID_RESULT_JSON/);
  }
});

test("저장된 계획 편집은 리비전을 보존하고 과거 학습 언어를 전송하지 않는다", () => {
  const plan: PlanFields & { originLanguage: string } = { id: "plan-1", name: " 오늘 연습 ", timezone: "Asia/Seoul",
    time: "18:00", recurrence: "DAILY", weekdays: [], monthDays: [], includeLastDay: false, areas: [],
    keywordMode: "DEFAULT", keywords: [], focus: "", enabled: true, revision: 4, originLanguage: "ja" };
  const request = planRequest(plan);
  assert.equal(request.revision, 4);
  assert.equal(request.name, "오늘 연습");
  assert.ok(!("originLanguage" in request));
});

test("예약 프롬프트는 같은 계획의 HTTPS 주소만 쓰고 요청 제한과 같은 ID로 재시도하도록 안내한다", () => {
  const plan: Plan = { id: "plan-1", name: "일본어", timezone: "Asia/Seoul", time: "18:00", recurrence: "WEEKLY",
    weekdays: [1, 3], monthDays: [], includeLastDay: false, areas: [], keywordMode: "DEFAULT",
    keywords: [], focus: "", enabled: true, revision: 4 };
  const api = "https://fixture.invalid/api/v1";
  const path = "/api/v1/language-learning/web-ai/external/";
  const connection = { planId: plan.id, token: "tcwa_" + "a".repeat(43), promptUrl: path + "prompt", resultUrl: path + "results" };

  // 합성 키와 올바른 공개 계약만 복사 대상이며, 재시도용 ID를 바꾸지 않는다.
  const prompt = buildScheduledPrompt(connection, plan, api);
  assert.ok(prompt.includes("https://fixture.invalid" + path + "prompt"));
  assert.ok(prompt.includes("Retry-After"));
  assert.ok(prompt.includes("같은 submissionId와 동일한 JSON"));
  for (const invalid of [
    { ...connection, planId: "another-plan" },
    { ...connection, token: "invalid" },
    { ...connection, promptUrl: "https://external.invalid" + path + "prompt" },
    { ...connection, resultUrl: path + "results?follow=1" },
    { ...connection, resultUrl: path + "prompt" },
  ]) assert.throws(() => buildScheduledPrompt(invalid, plan, api), /INVALID_WEB_AI_CONNECTION/);
  assert.throws(() => buildScheduledPrompt(connection, plan, api.replace("https:", "http:")), /INVALID_WEB_AI_CONNECTION/);
});

test("문단 작문은 루프백 개발 환경만 허용하고 날짜는 실제 달력 날짜를 사용한다", () => {
  assert.equal(localParagraphQa("http://127.0.0.1:2000/api/v1", "development"), true);
  assert.equal(localParagraphQa("https://217.142.230.186/api/v1", "development"), false);
  assert.equal(localParagraphQa("http://localhost:2000/api/v1", "production"), false);
  assert.equal(parseWritingDate("2026-02-29"), null);
  assert.equal(parseWritingDate("2028-02-29"), "2028-02-29");
});

test("문단 작문의 일부 확보 상태는 현재 폼 설정과 서버의 명시 동의를 확인한다", () => {
  const input = { writingType: "TRANSLATION" as const, rePractice: false, targetItemCount: 5 };
  const preview: ParagraphPreview = { ...input, policyVersion: "curated-writing-variable-n-v1", resultPolicy: "REFERENCE_ONLY",
    acquiredItemCount: 2, remainingItemCount: 3, qaOnly: true, canStart: true, requiresPartialConsent: true,
    desiredDistribution: { REVIEW: 1, NORMAL: 3, CHALLENGE: 1 }, actualDistribution: { REVIEW: 1, NORMAL: 1, CHALLENGE: 0 },
    shortages: [] };
  assert.equal(validateParagraphPreview(preview, input), preview);
  assert.throws(() => validateParagraphPreview(preview, { ...input, targetItemCount: 6 }));
  assert.throws(() => validateParagraphPreview({ ...preview, requiresPartialConsent: false }, input));
});

test("고정 문항과 문단 계획은 LL의 음수 공개 ID를 그대로 사용한다", () => {
  const items = Array.from({ length: 5 }, (_, index) => ({
    itemId: -100 - index, originText: "문항", contentRevision: "v2", difficulty: "NORMAL" as const,
    providedFacts: [], requiredIntents: [], responseConstraints: [], canSubmit: false, answered: true,
    attempts: [{ answerId: -200 - index, answer: "練習します。" }],
  }));
  const curated: WritingSet = { dailySetId: -1, learningDate: "2026-11-08", writingType: "TRANSLATION",
    policyVersion: "curated-writing-v1", resultPolicy: "REFERENCE_ONLY", sentenceCount: 5,
    generatedItemCount: 5, replacementCount: 0, rePractice: false, status: "COMPLETED", items };
  const distribution = { REVIEW: 1, NORMAL: 3, CHALLENGE: 1 };
  const paragraph: ParagraphPlan = { ...curated, dailySetId: -2, policyVersion: "curated-writing-variable-n-v1",
    targetItemCount: 5, acquiredItemCount: 5, remainingItemCount: 0, planRevision: 1, submittedItemCount: 5,
    feedbackCompletedItemCount: 0, desiredDistribution: distribution, actualDistribution: distribution, shortages: [] };

  assert.equal(validateCuratedSet(curated).dailySetId, -1);
  assert.equal(validateParagraphPlan(paragraph).items[0].attempts[0].answerId, -200);
  assert.throws(() => validateCuratedSet({ ...curated, dailySetId: 1 }));
  assert.throws(() => validateParagraphPlan({ ...paragraph, dailySetId: 0 }));
});
