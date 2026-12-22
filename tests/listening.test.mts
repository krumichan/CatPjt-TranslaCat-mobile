import assert from "node:assert/strict";
import test from "node:test";

import { activeLine, type Episode } from "../src/features/services/listening/model.ts";

// 탐색과 대사 사이의 무음에서도 자막 경계를 확인한다.
test("listening caption follows the actual position", () => {
  const line = { speaker: "蓮", ja: "雨", ko: "비", reading: "あめ", startMs: 0, endMs: 1200 };
  const episode: Episode = {
    id: "rain", title: "Rain", kind: "world", level: "N4",
    lines: [line, { ...line, startMs: 1510, endMs: 3100 }],
  };

  // 실행
  const indexes = [0, 1.49, 1.51, 3, 1].map(time => activeLine(episode, time));

  // 검증
  assert.deepEqual(indexes, [0, 0, 1, 1, 0]);
});
