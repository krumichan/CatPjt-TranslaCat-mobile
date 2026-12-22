import assert from "node:assert/strict";
import test from "node:test";

import { learningPrerequisiteForError, learningReadiness } from "../src/features/services/learning/learningReadiness.ts";
import { defaultReaderView, novelDisplayRuns, rubyRuns, segmentRuns } from "../src/features/services/novel/displayText.ts";
import { appText, isAppLanguage } from "../src/ui/appLanguage.ts";

test("루비 원문과 읽기를 보존하고 다른 마크업은 텍스트로 남긴다", () => {
  assert.deepEqual(rubyRuns('前<ruby><rb>漢</rb><rp>（</rp><rt>かん</rt><rp>）</rp><rb>字</rb><rt>じ</rt></ruby><br />&lt;b&gt;'), [
    { text: "前" }, { text: "漢", reading: "かん" }, { text: "字", reading: "じ" }, { text: "\n<b>" },
  ]);
  assert.deepEqual(rubyRuns('<img src="test">&amp;'), [{ text: '<img src="test">&' }]);
  assert.deepEqual(rubyRuns("<ruby>突き<rt>つき</rt></ruby>刺<rt>さ</rt></ruby>さる"), [
    { text: "突き", reading: "つき" }, { text: "刺", reading: "さ" }, { text: "さる" },
  ]);
});

test("소설 본문은 구조화된 루비를 우선하고 구 응답은 원문이 일치할 때 주석을 복원한다", () => {
  const source = { plainJa: "猫猫の話", rawJa: "<ruby>猫猫<rt>マオマオ</rt></ruby>の話" };
  assert.deepEqual(segmentRuns(source), [{ text: "猫猫", reading: "マオマオ" }, { text: "の話" }]);
  assert.deepEqual(segmentRuns({ ...source, rubyTokens: [{ startOffset: 0, endOffset: 2, text: "猫猫", reading: "ねこねこ" }] }),
    [{ text: "猫猫", reading: "ねこねこ" }, { text: "の話" }]);
  assert.deepEqual(segmentRuns({ ...source, rawJa: "<ruby>本<rt>ほん</rt></ruby>" }), [{ text: "猫猫の話" }]);
});

test("시스템 언어는 제목과 기본 읽기 모드에 적용되고 번역이 없으면 원문을 유지한다", () => {
  const value = { ja: "猫", rawJa: "<ruby>猫<rt>ねこ</rt></ruby>", ko: "고양이" };
  const source = { text: "猫", reading: "ねこ" };
  assert.deepEqual(novelDisplayRuns(value, "ko"), [{ text: "고양이" }]);
  assert.deepEqual(novelDisplayRuns(value, "jp"), [source]);
  assert.deepEqual(novelDisplayRuns(value, "jpko"), [source, { text: "\n" }, { text: "고양이" }]);
  assert.deepEqual(novelDisplayRuns(value, "ko", "en"), [source]);
  assert.deepEqual(novelDisplayRuns({ ...value, ko: null }, "ko"), [source]);
  assert.deepEqual(["ko", "jp", "jpko"].filter(isAppLanguage).map(defaultReaderView), ["translation", "source", "both"]);
  assert.equal(isAppLanguage("ja"), false);
  assert.equal(appText("jpko", "설정", "設定"), "設定\n설정");
});

test("설정을 저장하고 최초 평가가 완료된 계정에만 연습을 연다", () => {
  const configured = { configured: true };
  const active = { profileState: "ACTIVE", initialLevelTestCompleted: true } as const;
  assert.equal(learningReadiness({ configured: false }, active), "settings");
  assert.equal(learningReadiness(configured, undefined), "checking");
  assert.equal(learningReadiness(configured, { profileState: "LEVEL_TEST_REQUIRED", initialLevelTestCompleted: false }), "level");
  assert.equal(learningReadiness(configured, { profileState: "CALIBRATING", initialLevelTestCompleted: false }), "level");
  assert.equal(learningReadiness(configured, { ...active, profileState: "CALIBRATING" }), "ready");
  assert.equal(learningReadiness(configured, active), "ready");
  assert.equal(learningPrerequisiteForError("LANGUAGE_LEARNING_SETTING_NOT_CONFIGURED"), "settings");
  assert.equal(learningPrerequisiteForError("LANGUAGE_LEARNING_LEVEL_TEST_REQUIRED"), "level");
  assert.equal(learningPrerequisiteForError("LEVEL_TEST_REQUIRED"), "level");
  assert.equal(learningPrerequisiteForError("WRITING_CONTENT_NOT_AVAILABLE"), undefined);
});
