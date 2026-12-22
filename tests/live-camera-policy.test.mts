import assert from "node:assert/strict";
import test from "node:test";

import { LiveFramePolicy, type LiveObservation, type LiveRegion } from "../src/features/image-translation-live/frame-policy.ts";

const CENTER: LiveRegion = { text: "  おすすめ  ", rect: { x: 0.42, y: 0.42, width: 0.2, height: 0.12 } };
const EDGE: LiveRegion = { text: "他の行", rect: { x: 0.08, y: 0.29, width: 0.1, height: 0.12 } };

// 고정 카메라 세대에서 지정한 영역이 나타나는 프레임을 만든다.
function frame(sequence: number, regions: LiveRegion[], epoch = 3): LiveObservation {
  return { epoch, sequence, regions, steady: true, ageMs: 10 };
}

test("requires two matching frames and selects the region nearest the guide center", () => {
  const policy = new LiveFramePolicy();

  policy.observe(frame(1, [EDGE, CENTER]), 100);
  assert.equal(policy.begin("early", 100), null);
  policy.observe(frame(2, [CENTER, EDGE]), 600);
  const request = policy.begin("current", 600);

  assert.equal(request?.text, "おすすめ");
  assert.equal(request?.sequence, 2);
  assert.equal(policy.begin("duplicate", 650), null);
});

test("uses the latest rectangle for a matching translation and expires it 1.5 seconds after capture", () => {
  const policy = new LiveFramePolicy();
  const latest = { ...CENTER, rect: { ...CENTER.rect, x: 0.43 } };
  policy.observe(frame(1, [CENTER]), 100);
  policy.observe(frame(2, [CENTER]), 600);
  const request = policy.begin("current", 600);
  assert.ok(request);

  policy.observe(frame(3, [latest]), 1_100);
  policy.complete(request, "추천", 1_200);

  assert.deepEqual(policy.display(1_200).source?.rect, latest.rect);
  assert.equal(policy.display(2_589).translation, "추천");
  assert.equal(policy.display(2_590).translation, null);
});

test("rejects late results when the same text re-enters the guide after scene changes", () => {
  const policy = new LiveFramePolicy();
  policy.observe(frame(1, [CENTER]), 100);
  policy.observe(frame(2, [CENTER]), 600);
  const stale = policy.begin("A-before-B", 600);
  assert.ok(stale);

  policy.observe(frame(3, [EDGE]), 1_000);
  policy.observe(frame(4, [CENTER]), 1_500);
  policy.observe(frame(5, [CENTER]), 1_900);
  const current = policy.begin("A-after-B", 1_900);
  assert.ok(current);
  policy.complete(stale, "obsolete", 1_950);

  assert.equal(policy.display(1_950).translation, null);
  assert.equal(policy.isCurrent(current), true);
  policy.complete(current, "새 번역", 1_960);
  assert.equal(policy.display(1_960).translation, "새 번역");
});

test("clears results on region movement and ignores old native geometry generations", () => {
  const policy = new LiveFramePolicy();
  policy.observe(frame(1, [CENTER]), 100);
  policy.observe(frame(2, [CENTER]), 600);
  const request = policy.begin("before-move", 600);
  assert.ok(request);
  policy.complete(request, "추천", 650);
  const moved = { ...CENTER, rect: { ...CENTER.rect, x: 0.12 } };

  policy.observe(frame(3, [moved]), 800);
  policy.changeEpoch(4);
  policy.observe(frame(100, [CENTER]), 1_100);
  policy.observe(frame(1, [CENTER], 4), 1_300);
  policy.observe(frame(2, [CENTER], 4), 1_500);

  assert.equal(policy.display(1_500).translation, null);
  assert.equal(policy.begin("rate-limited", 1_500), null);
  assert.equal(policy.begin("new-geometry", 1_600)?.requestId, "new-geometry");
});

test("uses recent stable observations again after a network failure", () => {
  const policy = new LiveFramePolicy();
  policy.observe(frame(1, [CENTER]), 100);
  policy.observe(frame(2, [CENTER]), 600);
  const request = policy.begin("first", 600);
  assert.ok(request);

  policy.fail(request, 800);
  assert.equal(policy.display(800).status, "network");
  policy.observe({ ...frame(3, [CENTER]), ageMs: 1_600 }, 1_200);
  policy.observe(frame(4, [CENTER]), 1_600);

  assert.equal(policy.begin("stale-sample", 1_600), null);
  policy.observe(frame(5, [CENTER]), 2_100);
  assert.equal(policy.begin("fresh-sample", 2_100)?.requestId, "fresh-sample");
});
