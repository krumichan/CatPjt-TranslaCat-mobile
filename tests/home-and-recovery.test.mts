import assert from "node:assert/strict";
import test from "node:test";

import { ApiError } from "../src/api/client.ts";
import { resolveServiceAvailability } from "../src/config/service-availability.ts";
import { draftAfterSend } from "../src/features/chat/draft.ts";
import { createFriendActionSession, groupKey } from "../src/features/friends/action-session.ts";
import { defaultHome, readHome, recordVisit, swapShortcuts, visibleServices } from "../src/features/services/home/model.ts";
import { matchingWords } from "../src/features/services/image-translation/wordSearch.ts";
import { resumeListening, resumeMode } from "../src/features/services/learning/resume.ts";

test("홈 기본값, 기기별 선택과 이전 버전의 알 수 없는 바로가기 복원", () => {
  // 중복, 삭제된 경로, 잘못된 자료형을 넣어도 기존 순서가 유지되는지 확인한다.
  const settings = readHome(JSON.stringify({ layout: "translate", order: ["words", "words", "deleted", null, "photo"] }));
  assert.equal(settings.layout, "translate");
  assert.deepEqual(settings.order.slice(0, 2), ["words", "photo"]);
  assert.equal(settings.order.length, defaultHome.order.length);
  assert.equal(readHome("bad").layout, "resume");
  assert.deepEqual(readHome(null), defaultHome);

  // 권한과 공개 설정은 저장 순서에서 제거하지 않고 보여줄 때마다 다시 확인한다.
  const swapped = swapShortcuts(settings.order, "words", "photo");
  assert.equal(swapped[0], "photo");
  assert.equal(settings.order[0], "words");
  assert.equal(visibleServices(swapped, false, false).includes("novels"), false);
  assert.equal(visibleServices(swapped, true, false).includes("listening"), false);
  assert.ok(visibleServices(swapped, true, true).includes("novels"));
});

test("서비스 기록에는 내부 식별자를 보관하지 않고 소설 권한 철회 후에는 표시하지 않는다", () => {
  const recent = recordVisit(recordVisit([], "/account-books/8123"), "/novels/reader");
  assert.deepEqual(recent, ["novels", "ledger"]);
  assert.deepEqual(visibleServices(recent, false, false), ["ledger"]);
  assert.equal(recordVisit(recent, "/settings"), recent);
  assert.deepEqual(recordVisit(recent, "/ledger"), ["ledger", "novels"]);
});

test("선택 모듈 차단은 다른 바로가기·최근 기록과 이전 홈 설정을 보존한다", () => {
  const saved = readHome(JSON.stringify({ order: ["ledger", "voice", "chat", "learning", "support"] }));
  const disabled = resolveServiceAvailability(["ledger", "voice", "chat", "unknown"], true);
  const defaults = resolveServiceAvailability(undefined, false);

  // 비활성화한 상세 화면은 방문 기록을 바꾸지 않고 다른 서비스는 기존 순서로 연다.
  const visible = visibleServices(saved.order, false, disabled.listening, disabled);
  const recent = recordVisit([], "/learning/reading", disabled);

  assert.deepEqual(visible.slice(0, 3), ["chat", "learning", "support"]);
  assert.ok(visible.includes("listening"));
  assert.deepEqual(saved.order.slice(0, 3), ["ledger", "voice", "chat"]);
  assert.equal(recordVisit(recent, "/account-books/123", disabled), recent);
  assert.deepEqual(recordVisit(recent, "/friends", disabled), ["chat", "learning"]);
  assert.deepEqual(defaults, { photo: true, voice: true, words: true, ledger: true, novels: true, learning: true, listening: false });
  assert.equal(resolveServiceAvailability(["listening"], true).listening, false);
});

test("오늘 미완료인 허용 모드만 이어서 열고 종료·날짜 변경·임의 경로는 무시한다", () => {
  const status = [{ mode: "COMPREHENSION", answeredCount: 1, questionCount: 3 }];
  assert.equal(resumeMode("READING", status), "COMPREHENSION");
  assert.equal(resumeMode("READING", status, "STRUCTURE"), undefined);
  assert.equal(resumeMode("VOCABULARY", status), undefined);
  assert.equal(resumeMode("READING", []), undefined);
  assert.equal(resumeMode("READING", [{ ...status[0], answeredCount: 3 }]), undefined);
  assert.equal(resumeMode("READING", [{ ...status[0], mode: "UNKNOWN" }]), undefined);
});

test("진행 중인 듣기의 만료 시각과 남은 문항을 다시 확인한다", () => {
  const until = "2026-12-21T12:00:00Z";
  const now = Date.parse(until) - 1;
  const session = { sessionId: 1, status: "IN_PROGRESS" as const, completedItemCount: 2, targetItemCount: 4, resumableUntil: until };

  // 재개 시각 직전에는 허용하고 경계와 누락·종료 응답은 일반 목록으로 돌린다.
  assert.equal(resumeListening({ active: true, session }, now)?.sessionId, 1);
  assert.equal(resumeListening({ active: true, session }, now + 1), undefined);
  assert.equal(resumeListening({ active: false, session }, now), undefined);
  assert.equal(resumeListening({ active: true, session: { ...session, completedItemCount: 4 } }, now), undefined);
  assert.equal(resumeListening({ active: true, session: { ...session, resumableUntil: "" } }, now), undefined);
  assert.equal(resumeListening({ active: true, session: null }, now), undefined);
});

test("검색어가 비면 원래 페이지 순서를 사용하고 전각·문맥·뜻을 검색한다", () => {
  const items = [
    { sourceText: "ＯＫ", targetText: "좋아요", context: null },
    { sourceText: "駅", targetText: "역", context: "東京" },
  ];
  assert.equal(matchingWords(items, " "), items);
  assert.deepEqual(matchingWords(items, "ok"), [items[0]]);
  assert.deepEqual(matchingWords(items, "東京"), [items[1]]);
  assert.deepEqual(matchingWords(items, "좋아"), [items[0]]);
});

test("전송 결과를 알 수 없을 때만 별도로 보관하며 다음 입력과 확정 거절 본문을 지우지 않는다", () => {
  assert.equal(draftAfterSend("보낸 내용", "보낸 내용", false, true), "");
  assert.equal(draftAfterSend("다음 초안", "보낸 내용", false, true), "다음 초안");
  assert.equal(draftAfterSend("다음 초안", "보낸 내용", true, false), "다음 초안");
  assert.equal(draftAfterSend("거절됨", "거절됨", false, false), "거절됨");
});

test("방 생성 408·503 후 같은 요청만 보류하며 친구 요청과 다른 방 생성은 계속 허용한다", async () => {
  for (const code of [408, 503]) {
    const session = createFriendActionSession(() => true);
    const group = groupKey("독서", ["4", "9"]);
    let count = 0;

    // 두 개의 미확인 요청을 만든 뒤, 독립 작업과 중복 요청을 구분한다.
    await session.run(async () => { throw new ApiError(code, "HTTP_" + code); }, group);
    await session.run(async () => { throw new ApiError(code, "HTTP_" + code); }, "direct:1");
    const duplicate = await session.run(async () => ++count, groupKey(" 독서 ", ["9", "4"]));
    const accepted = await session.run(async () => ++count, false);
    const different = await session.run(async () => ++count, "direct:2");

    assert.equal(duplicate.kind, "ignored");
    assert.equal(accepted.kind, "success");
    assert.equal(different.kind, "success");
    assert.equal(count, 2);

    // 목록을 확인한 요청만 수동으로 다시 시도할 수 있다.
    session.reviewed([group]);
    assert.deepEqual(session.pendingRooms, ["direct:1"]);
    assert.equal((await session.run(async () => ++count, group)).kind, "success");
    assert.equal((await session.run(async () => ++count, "direct:1")).kind, "ignored");
    session.dispose();
  }
});

test("고양이 설정을 복원하고 이전 앱이나 예상 밖의 값은 흰색으로 표시한다", () => {
  const saved = readHome(JSON.stringify({ mascot: "ink", layout: "translate" }));

  assert.equal(saved.mascot, "ink");
  assert.equal(saved.layout, "translate");
  assert.equal(readHome("{}").mascot, "white");
  assert.equal(readHome('{"mascot":"invalid"}').mascot, "white");
});
