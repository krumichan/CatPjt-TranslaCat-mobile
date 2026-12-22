import { test } from "node:test";
import assert from "node:assert/strict";

import { ApiError, createApiClient } from "../src/api/client.ts";

const baseUrl = "https://example.invalid/api/v1";
const clip = new Uint8Array([82, 73, 70, 70]);
const signal = new AbortController().signal;

test("서비스 음원 요청은 동일한 공개 API와 현재 계정의 인증을 사용한다", async () => {
  // 준비
  const api = createApiClient({
    baseUrl, accessToken: async () => "fixture-token",
    fetcher: async (url, init) => {
      assert.equal(String(url), baseUrl + "/language-learning/listening/items/1/audio");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-token");
      assert.equal(new Headers(init?.headers).get("Accept"), "audio/*");
      assert.equal(init?.redirect, "error");
      assert.equal(init?.signal, signal);
      return new Response(clip, { headers: { "Content-Type": "audio/wav; charset=binary" } });
    },
  });

  // 실행·검증
  const audio = await api.requestAudio("/language-learning/listening/items/1/audio", signal);
  assert.equal(audio.extension, "wav");
  assert.deepEqual(new Uint8Array(audio.data), clip);
});

test("서비스 음원은 외부 경로와 HTML·빈 본문을 거부한다", async () => {
  // 준비
  let fetched = 0;
  const api = createApiClient({
    baseUrl, accessToken: async () => "fixture-token",
    fetcher: async () => {
      fetched++;
      return fetched === 1 ? new Response("<html>login</html>", { headers: { "Content-Type": "text/html" } })
        : new Response(new ArrayBuffer(0), { headers: { "Content-Type": "audio/wav" } });
    },
  });

  // 실행·검증
  await assert.rejects(api.requestAudio("//elsewhere.invalid/audio"), (error: ApiError) => error.code === "INVALID_API_PATH");
  assert.equal(fetched, 0);
  for (let count = 0; count < 2; count++) {
    await assert.rejects(api.requestAudio("/audio"), (error: ApiError) => error.code === "INVALID_AUDIO_RESPONSE");
  }
});

test("서비스 음원 본문이 늦게 도착하면 전환한 계정에 반환하지 않는다", async () => {
  // 준비
  let current = true;
  const api = createApiClient({
    baseUrl, accessToken: async () => "fixture-token",
    assertCurrentSession: () => { if (!current) throw new ApiError(0, "SESSION_CHANGED"); },
    fetcher: async () => {
      const response = new Response(clip, { headers: { "Content-Type": "audio/wav" } });
      const read = response.arrayBuffer.bind(response);
      response.arrayBuffer = async () => {
        const bytes = await read();
        current = false;
        return bytes;
      };
      return response;
    },
  });

  // 실행·검증
  await assert.rejects(api.requestAudio("/audio"), (error: ApiError) => error.code === "SESSION_CHANGED");
});
