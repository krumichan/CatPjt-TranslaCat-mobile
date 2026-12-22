import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, createApiClient } from "../src/api/client.ts";
import type { OcrImage, WordEntry } from "../src/features/services/image-translation/contracts.ts";
import { fullImage, imageArea, imageFrame, regionOnImage, toImagePoint } from "../src/features/services/image-translation/imageGeometry.ts";
import { listWords, replaceWord, translateExpression } from "../src/features/services/image-translation/serviceApi.ts";
import { normalizeWord, validWord } from "../src/features/services/image-translation/wordForm.ts";

const pair = { sourceLanguage: "ja", targetLanguage: "ko" } as const;
const draft = { ...pair, sourceText: "入口", targetText: "입구", context: null, sourceLabel: null };
const id = "6280d227-196e-4170-adcf-a45e8fc29bed";
const entry: WordEntry = { ...draft, id, version: 3, sourceKind: "SCREENSHOT_PICKER", createdAt: "2026-11-22T00:00:00Z", updatedAt: "2026-11-22T00:00:00Z" };

test("contain 좌표는 여백을 건너뛰고 선택 모서리의 방향을 정규화한다", () => {
  // 가로 이미지가 정사각형 화면 가운데 표시되는 조건을 만든다.
  const frame = imageFrame(300, 300, 400, 200);

  // 검은 여백과 이미지 좌측 모서리의 실제 탭을 변환한다.
  assert.equal(toImagePoint(10, 74, frame), null);
  assert.deepEqual(toImagePoint(0, 75, frame), [0, 0]);

  // 같은 대각선의 반대 선택 순서에서 한 사각형을 만든다.
  assert.deepEqual(imageArea([0.9, 0.8], [0.2, 0.3]), [0.2, 0.3, 0.9, 0.8]);
});

test("OCR에서 회전·확대된 업로드 crop의 점을 전체 이미지로 되돌린다", () => {
  // 400x200 crop을 직각 회전해 200x400으로 보고한 서버 결과를 준비한다.
  const result = {
    schemaVersion: 1, imageId: id, coordinateSpace: "image-pixels-top-left",
    image: { widthPx: 200, heightPx: 400, inputToImage: [0, -1, 200, 1, 0, 0] },
    status: "OK", regions: [],
  } satisfies OcrImage;
  const polygon = [[100, 100], [150, 100], [150, 300], [100, 300]] as const;

  // 보정된 서버 점을 역변환하고 전체 원본 중 선택된 영역에 배치한다.
  const placed = regionOnImage(result, polygon, [0.25, 0.25, 0.75, 0.75], { width: 400, height: 200 });

  // 특이 행렬에서는 화면 오버레이를 생성하지 않는다.
  assert.deepEqual(placed, [0.375, 0.375, 0.625, 0.5]);
  assert.equal(regionOnImage({
    ...result, image: { ...result.image, inputToImage: [0, 0, 200, 0, 0, 0] },
  }, polygon, fullImage, { width: 400, height: 200 }), null);
});

test("번역 ID가 바뀐 응답을 폐기하고 요청에는 원문만 담는다", async () => {
  // 서버 응답에서 다른 ID를 보내 이전 화면의 결과를 재현한다.
  let posted: unknown;
  const api = createApiClient({
    baseUrl: "https://be.example.test/api/v1", accessToken: async () => "test-token",
    fetcher: async (_url, init) => {
      posted = JSON.parse(String(init?.body));
      return Response.json({ body: {
        requestId: "old-request", segments: [{ id: "selected", status: "TRANSLATED", translatedText: "예전 표현" }],
      } });
    },
  });

  // 현재 화면은 요청 ID가 일치하는 응답만 사용할 수 있다.
  await assert.rejects(translateExpression(api, new AbortController().signal, id, pair, "入口", "STILL"), /TRANSLATION_FAILED/);
  assert.deepEqual(posted, { requestId: id, mode: "STILL", ...pair, segments: [{ id: "selected", text: "入口" }] });
});

test("단어장 목록은 언어 커서를 인코딩하고 수정은 비교 버전과 충돌 ID를 전달한다", async () => {
  // 조회와 조건부 수정의 HTTP 모양 및 충돌 응답을 준비한다.
  const requests: { url: string; headers: Headers }[] = [];
  const api = createApiClient({
    baseUrl: "https://be.example.test/api/v1", accessToken: async () => "test-token",
    fetcher: async (url, init) => {
      requests.push({ url: String(url), headers: new Headers(init?.headers) });
      if (init?.method === "PUT") {
        return Response.json({ body: { errorCode: "DUPLICATE_ENTRY", existingEntryId: id } }, { status: 409 });
      }
      return Response.json({ body: { items: [], nextCursor: null } });
    },
  });
  const signal = new AbortController().signal;

  // 사용자 확인 버전으로 요청하고 충돌의 공개 항목 ID를 가져온다.
  await listWords(api, signal, pair, "cursor+/=");
  await assert.rejects(replaceWord(api, signal, entry, draft), (error: unknown) => {
    return error instanceof ApiError && error.status === 409 && error.conflictingEntryId === id;
  });

  // 계정 토큰과 ETag를 요청 헤더에서 확인하고 필터를 함께 전송했는지 확인한다.
  assert.equal(requests[0].url, "https://be.example.test/api/v1/wordbook/entries?limit=20&sourceLanguage=ja&targetLanguage=ko&cursor=cursor%2B%2F%3D");
  assert.equal(requests[1].headers.get("If-Match"), '"3"');
  assert.equal(requests[1].headers.get("Authorization"), "Bearer test-token");
});

test("저장 길이의 유니코드 경계와 선택 필드의 빈 값을 처리한다", () => {
  // 선택 필드 공백과 서로게이트 쌍을 가진 원어를 준비한다.
  const withSpaces = { ...draft, context: "   ", sourceLabel: "   " };

  // API에서 null로 읽는 값과 코드 포인트 상한을 검증한다.
  assert.deepEqual(normalizeWord(withSpaces), draft);
  assert(validWord({ ...draft, sourceText: "🙂".repeat(200) }));
  assert(!validWord({ ...draft, sourceText: "🙂".repeat(201) }));
});
