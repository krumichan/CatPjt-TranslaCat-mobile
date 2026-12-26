import assert from "node:assert/strict";
import test from "node:test";

import { activeLine, applySavedMark, indexEpisodes, listeningQueue, type Episode, type Mark } from "../src/features/services/listening/model.ts";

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

test("듣기 목록은 기존 순서와 첫 회차를 유지하고 사라진 표시를 건너뛴다", () => {
  // 카탈로그 중복과 더 이상 열 수 없는 표시를 포함한다.
  const line = { speaker: "蓮", ja: "雨", ko: "비", reading: "あめ", startMs: 0, endMs: 1200 };
  const rain: Episode = { id: "rain", title: "Rain", kind: "world", level: "N4", lines: [line, line] };
  const day: Episode = { ...rain, id: "day" };
  const catalog = [rain, day, { ...rain, title: "Duplicate" }];
  const marks: Mark[] = [
    { episode: "day", line: 1, kind: "saved" }, { episode: "gone", line: 0, kind: "saved" },
    { episode: "rain", line: 0, kind: "rewind" }, { episode: "rain", line: 1, kind: "saved" },
    { episode: "rain", line: 2, kind: "saved" },
  ];

  // 각 탭은 하나의 공통 회차 색인으로 변환한다.
  const index = indexEpisodes(catalog);
  const all = listeningQueue("all", catalog, index, marks);
  const saved = listeningQueue("saved", catalog, index, marks);
  const rewind = listeningQueue("rewind", catalog, index, marks);

  assert.equal(index.get("rain"), rain);
  assert.deepEqual(all.map(item => item.entry), catalog);
  assert.deepEqual(saved, [{ entry: day, line: 1 }, { entry: rain, line: 1 }]);
  assert.deepEqual(rewind, [{ entry: rain, line: 0 }]);
});

test("저장 확인은 읽은 캐시에만 반영하고 다른 종류와 순서를 보존한다", () => {
  // 같은 회차와 대사에 저장·다시 듣기 표시가 함께 있을 수 있다.
  const mark: Mark = { episode: "rain", line: 0, kind: "saved" };
  const rewind: Mark = { ...mark, kind: "rewind" };
  const existing = [rewind];

  // 성공한 저장, 같은 요청 재수락, 삭제를 순서대로 반영한다.
  const saved = applySavedMark(existing, mark, true);
  const repeated = applySavedMark(saved, mark, true);
  const removed = applySavedMark(repeated, mark, false);

  assert.deepEqual(saved, [mark, rewind]);
  assert.equal(repeated, saved);
  assert.deepEqual(removed, [rewind]);
  assert.deepEqual(existing, [rewind]);
  assert.equal(applySavedMark(undefined, mark, true), undefined);
  assert.deepEqual(applySavedMark(null, mark, true), [mark]);
  assert.equal(applySavedMark(null, mark, false), null);
});
