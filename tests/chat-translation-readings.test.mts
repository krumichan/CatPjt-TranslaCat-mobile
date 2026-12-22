import assert from "node:assert/strict";
import test from "node:test";

import type { ChatLanguageSettings, ChatMessage } from "../src/domain/chat/types.ts";
import { batchReadingTexts, japaneseTranslationText, translationRubyRuns } from "../src/features/chat/translationReadings.ts";

test("화면에 표시하는 완료된 일본어 번역만 루비 대상으로 삼는다", () => {
  // 준비
  const translation = { id: "1", languageCode: "ja", status: "COMPLETED", translatedContent: "東京", completedAt: null } as const;
  const message = { status: "SENT", messageType: "TEXT", senderType: "USER", contentVisibility: "VISIBLE",
    content: "日本語の原文", translations: [translation, { ...translation, id: "2", languageCode: "ko", translatedContent: "도쿄" }] } as ChatMessage;
  const language = { showTranslation: true, showOriginal: true, translationLanguageCode: "ja" } as ChatLanguageSettings;

  // 검증: 원문·다른 번역·숨김·삭제·대기 상태는 읽기 요청 대상에서 제외한다.
  assert.equal(japaneseTranslationText(message, language), "東京");
  assert.equal(japaneseTranslationText(message, { ...language, translationLanguageCode: "ko" }), null);
  assert.equal(japaneseTranslationText(message, { ...language, showTranslation: false }), null);
  assert.equal(japaneseTranslationText({ ...message, contentVisibility: "BLOCKED" }, language), null);
  assert.equal(japaneseTranslationText({ ...message, status: "DELETED" }, language), null);
  assert.equal(japaneseTranslationText({ ...message, translations: [{ ...translation, status: "PENDING" }] }, language), null);
  assert.equal(japaneseTranslationText({ ...message, translations: [] }, language), null);
});

test("서버가 제공한 위치와 표면형이 번역문과 일치할 때만 읽기를 표시한다", () => {
  const text = "🔒東京\n<ruby>";
  const span = { startOffset: 2, surface: "東京", reading: "とうきょう" };

  assert.deepEqual(translationRubyRuns(text, [span]), [
    { text: "🔒" }, { text: "東京", reading: "とうきょう" }, { text: "\n<ruby>" },
  ]);
  assert.equal(translationRubyRuns(text, [{ ...span, startOffset: 1 }]), undefined);
  assert.equal(translationRubyRuns(text, [{ ...span, surface: "大阪" }]), undefined);
  assert.equal(translationRubyRuns(text, [span, span]), undefined);
  assert.equal(translationRubyRuns(text, []), undefined);
});

test("읽기 요청은 중복을 제거하고 서버의 건수와 길이 예산 안에서 묶는다", () => {
  const long = ["字".repeat(3000), "漢".repeat(3000), "都".repeat(3000)];
  assert.deepEqual(batchReadingTexts([...long, long[0]]), [long.slice(0, 2), long.slice(2)]);
  assert.deepEqual(batchReadingTexts(Array.from({ length: 13 }, (_, index) => "文" + index)).map(batch => batch.length), [12, 1]);
});
