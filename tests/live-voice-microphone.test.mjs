import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { createApiClient, ApiError } from "../src/api/client.ts";

const require = createRequire(import.meta.url);
const voice = new URL("../src/features/services/voice/", import.meta.url);
const apiBaseUrl = "https://qa.invalid/api/v1";
const sessionPath = "/api/v1/voice/sessions";
const sessionId = "qa-mic-session";

// 실제 화면과 소켓 코드를 로드하되, 장치와 네트워크만 테스트 대역으로 연결한다.
function load(file, mocks) {
  const source = fs.readFileSync(new URL(file, voice), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", "WebSocket", outputText)(
    id => Object.hasOwn(mocks, id) ? mocks[id] : require(id), module, module.exports, mocks.WebSocket,
  );
  return module.exports;
}

// 화면의 함수 컴포넌트가 사용하는 제한된 React 훅을 한 번 마운트하고 상태 슬롯을 재사용한다.
function createHooks() {
  const values = [];
  const effects = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = initial;
      return [values[index], update => {
        values[index] = typeof update === "function" ? update(values[index]) : update;
      }];
    },
    useRef(initial) {
      const index = cursor++;
      values[index] ??= { current: initial };
      return values[index];
    },
    useCallback(callback) {
      return callback;
    },
    useEffect(effect) {
      const index = cursor++;
      if (index in values) return;
      values[index] = true;
      effects.push(effect());
    },
  };

  return { react, render(Component) { cursor = 0; return Component(); }, unmount() {
    effects.forEach(dispose => dispose?.());
  } };
}

// JSX 안의 버튼과 텍스트를 찾아 사용자 동작과 결과를 검사한다.
function* nodes(element) {
  if (Array.isArray(element)) {
    for (const child of element) yield* nodes(child);
  } else if (element && typeof element === "object" && "props" in element) {
    yield element;
    yield* nodes(element.props.fixedHeader);
    yield* nodes(element.props.children);
  } else if (typeof element === "string") {
    yield element;
  }
}

// 화면에서 실제 API 클라이언트, URL 생성기와 PCM 변환기를 통과하는 테스트 세션을 준비한다.
function fixture({ sessionError, captureError = false, socketError = false } = {}) {
  const hooks = createHooks();
  const requests = [];
  const routes = [];
  const frames = [];
  const stateListeners = new Set();
  let permissionResolve;
  let streamStarts = 0;
  let streamStops = 0;
  let onBuffer;
  let socket;
  const AppState = { currentState: "active", addEventListener(_event, listener) {
    stateListeners.add(listener);
    return { remove: () => stateListeners.delete(listener) };
  } };

  class TestSocket {
    static OPEN = 1;
    static CLOSING = 2;
    readyState = 0;

    constructor(url) {
      assert.equal(url, "wss://qa.invalid" + sessionPath + "/" + sessionId + "/channels/SELF/stream?ticket=qa%20ticket");
      socket = this;
      queueMicrotask(() => {
        if (socketError) {
          this.onerror();
          return;
        }
        this.readyState = TestSocket.OPEN;
        this.event({ type: "STREAM_READY" });
      });
    }

    event(value) {
      this.onmessage?.({ data: JSON.stringify({ sessionId, channel: "SELF", ...value }) });
    }

    send(value) {
      if (typeof value === "string") {
        if (JSON.parse(value).type === "STREAM_CLOSE") this.event({ type: "STREAM_CLOSED" });
        return;
      }
      frames.push(value);
      this.event({ type: "TRANSCRIPT_FINAL", utteranceKey: "sample-1", sourceText: "おはようございます" });
      this.event({ type: "VOICE_PIPELINE_COMPLETED", utteranceKey: "sample-1", translatedText: "좋은 아침입니다" });
    }

    close() {
      this.readyState = 3;
      queueMicrotask(() => this.onclose?.());
    }
  }

  const api = createApiClient({ baseUrl: apiBaseUrl, accessToken: async () => "fixture-only", fetcher: async (url, init) => {
    assert.equal(url.origin, "https://qa.invalid");
    requests.push([init.method, url.pathname]);
    if (url.pathname === sessionPath) {
      assert.equal(init.headers.get("Authorization"), "Bearer fixture-only");
      assert.deepEqual(JSON.parse(init.body), {
        mode: "MIC", sourceLanguageMode: "AUTO", targetLanguage: "ko", saveTranscript: false, manualSourceLanguages: {},
      });
      if (sessionError) return Response.json({ body: { errorCode: sessionError } }, { status: 409 });
      return Response.json({ body: { id: sessionId } }, { status: 201 });
    }
    if (url.pathname.endsWith("/ticket")) return Response.json({ body: { ticket: "qa ticket" } });
    assert.ok(url.pathname.endsWith("/complete"));
    return Response.json({ body: { status: "COMPLETED" } });
  } });
  const stream = { async start() {
    if (captureError) throw new Error("Synthetic AudioRecord exception");
    streamStarts++;
  }, stop() { streamStops++; } };
  const jsxRuntime = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
  const signedIn = { status: "signedIn", api, sessionKey: "qa", isCurrentSession: () => true };
  const { LiveVoice } = load("LiveVoice.tsx", {
    react: hooks.react,
    "react/jsx-runtime": jsxRuntime,
    "react-native": { AppState, Switch: "Switch", View: "View" },
    "expo-audio": {
      requestRecordingPermissionsAsync: () => new Promise(resolve => { permissionResolve = resolve; }),
      setAudioModeAsync: async () => {},
      useAudioStream(options) { onBuffer = options.onBuffer; return { stream }; },
    },
    "expo-crypto": { randomUUID: () => "native-qa-id" },
    "@tanstack/react-query": { useQueryClient: () => ({ invalidateQueries: async () => {} }) },
    "@/api/client": { ApiError },
    "@/auth/AuthProvider": { useAuth: () => signedIn },
    "@/ui/components": { Button: "Button", Screen: "Screen" },
    "../ServicePage": { ServiceCard: "Card", ServiceText: "Text" },
    "./devicePlayback": { devicePlayback: null },
    "./VoiceChannelSocket": load("VoiceChannelSocket.ts", {
      WebSocket: TestSocket,
      "./voiceWebSocketUrl": load("voiceWebSocketUrl.ts", { "@/config/runtime": { runtime: { apiBaseUrl } } }),
    }),
    "./voicePcm": load("voicePcm.ts", {}),
  });
  const { default: VoiceScreen } = load("VoiceScreen.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "expo-router": { useRouter: () => ({ push: route => routes.push(route) }) },
    "react-native": { View: "View" },
    "@/auth/AuthProvider": { useAuth: () => signedIn },
    "@/ui/ServiceArt": { ServiceHeading: "ServiceHeading" },
    "@/ui/components": { BackButton: "BackButton", Button: "Button", PageHeading: "PageHeading" },
    "../ServicePage": { ServicePage: "ServicePage" },
    "./LiveVoice": { LiveVoice },
  });
  const view = () => hooks.render(() => LiveVoice(VoiceScreen().props));

  return {
    frames, requests, routes, view, dispose: hooks.unmount,
    get starts() { return streamStarts; },
    get stops() { return streamStops; },
    changeState(state) {
      AppState.currentState = state;
      [...stateListeners].forEach(listener => listener(state));
    },
    click(label) {
      const button = [...nodes(view())].find(node => node?.type === "Button" && node.props.label === label);
      assert.ok(button && !button.props.disabled, "Available button: " + label);
      button.props.onPress();
    },
    permission(granted) { permissionResolve({ granted }); },
    audio() { onBuffer({ data: new Float32Array(4800).fill(0.5).buffer, sampleRate: 48000, channels: 1 }); },
    event(value) { socket.event(value); },
    text() { return [...nodes(view())].filter(node => typeof node === "string").join(" "); },
  };
}

// Promise 체인이 완료되고 화면 상태가 갱신될 기회를 준다.
function flush() {
  return new Promise(resolve => setImmediate(resolve));
}

test("the microphone permission activity can return before the app becomes active", async t => {
  const app = fixture();
  t.after(app.dispose);
  app.click("마이크 번역 시작");
  app.changeState("background");
  app.permission(true);
  await flush();
  assert.equal(app.requests.length, 0, "No session is created while the app is in the background");

  app.changeState("active");
  await flush();
  assert.equal(app.starts, 1);
  assert.match(app.text(), /듣는 중/);
  app.audio();
  assert.equal(app.frames[0].byteLength, 3200);
  assert.equal(new DataView(app.frames[0]).getInt16(0, true), 16384);
  assert.match(app.text(), /おはようございます.*좋은 아침입니다/);

  app.click("번역 종료");
  await flush();
  assert.equal(app.stops, 1);
  assert.deepEqual(app.requests.map(([, path]) => path), [
    sessionPath, sessionPath + "/" + sessionId + "/channels/SELF/ticket", sessionPath + "/" + sessionId + "/complete",
  ]);
});

test("denying permission and cancelling foreground wait never create a server session", async t => {
  const app = fixture();
  t.after(app.dispose);
  app.click("마이크 번역 시작");
  app.permission(false);
  await flush();
  assert.match(app.text(), /마이크 권한을 허용/);

  app.click("마이크 번역 시작");
  app.changeState("background");
  app.permission(true);
  await flush();
  app.click("번역 종료");
  app.changeState("active");
  await flush();
  assert.equal(app.starts, 0);
  assert.deepEqual(app.requests, []);
});

test("leaving the app after microphone start finishes the owned session", async t => {
  const app = fixture();
  t.after(app.dispose);
  app.click("마이크 번역 시작");
  app.permission(true);
  await flush();
  assert.equal(app.starts, 1);

  app.changeState("background");
  await flush();
  assert.equal(app.stops, 1);
  assert.match(app.requests.at(-1)[1], /\/complete$/);
});

test("session conflict, socket failure and native capture failure show distinct messages", async t => {
  const cases = [
    [{ sessionError: "VOICE_ACTIVE_SESSION_EXISTS" }, /이미 실행 중인 음성 번역/],
    [{ socketError: true }, /음성 번역 서버에 연결하지 못했어요/],
    [{ captureError: true }, /마이크를 켜지 못했어요/],
  ];
  for (const [options, expected] of cases) {
    const app = fixture(options);
    t.after(app.dispose);
    app.click("마이크 번역 시작");
    app.permission(true);
    await flush();
    assert.match(app.text(), expected);
    assert.equal(app.starts, 0);
    if (!options.sessionError) assert.match(app.requests.at(-1)[1], /\/complete$/);
  }
});

test("the stop action stays outside the transcript and setup returns after stopping", async t => {
  // 준비: 이력 버튼은 별도 화면으로 이동한다.
  const app = fixture();
  t.after(app.dispose);
  app.click("번역 이력");
  assert.deepEqual(app.routes, ["/voice/history"]);
  assert.match(app.text(), /번역할 언어/);

  // 실행 및 검증: 준비와 번역 중에는 설정이 접히고 종료 버튼은 스크롤 밖에 있다.
  app.click("마이크 번역 시작");
  assert.equal(app.view().props.fixedHeader.props.label, "번역 종료");
  assert.doesNotMatch(app.text(), /번역할 언어|대화 내용 저장/);
  app.permission(true);
  await flush();
  const active = app.view();
  const scrollingButtons = [...nodes(active.props.children)].filter(node => node?.type === "Button");
  assert.deepEqual(scrollingButtons, []);
  assert.equal(active.props.fixedHeader.props.label, "번역 종료");

  // 검증: 세션을 마무리한 뒤 설정과 이력으로 다시 접근할 수 있다.
  app.click("번역 종료");
  const stopping = app.view();
  assert.equal(stopping.props.fixedHeader.props.disabled, true);
  assert.doesNotMatch(app.text(), /번역할 언어/);
  await flush();
  assert.equal(app.view().props.fixedHeader, undefined);
  assert.match(app.text(), /번역할 언어/);
  app.click("번역 이력");
  assert.deepEqual(app.routes, ["/voice/history", "/voice/history"]);
});

test("new utterances appear first and delayed results update their existing position", async t => {
  // 준비: 마이크와 소켓은 테스트 대역에서 실행한다.
  const app = fixture();
  t.after(app.dispose);
  app.click("마이크 번역 시작");
  app.permission(true);
  await flush();

  // 실행: 먼저 말한 발화의 번역은 다음 발화를 인식 중일 때 늦게 도착한다.
  app.event({ type: "TRANSCRIPT_FINAL", utteranceKey: "first", sourceText: "지금 가요" });
  app.event({ type: "TRANSCRIPT_PARTIAL", utteranceKey: "second", sourceText: "다음 발화 인식 중" });
  app.event({ type: "VOICE_PIPELINE_COMPLETED", utteranceKey: "first", translatedText: "今行きます" });

  // 검증: 최신 인식은 위에 남고, 두 번째 발화가 확정되면 같은 카드의 내용이 바뀐다.
  assert.match(app.text(), /다음 발화 인식 중.*지금 가요.*今行きます/);
  app.event({ type: "TRANSCRIPT_FINAL", utteranceKey: "second", sourceText: "다음 발화 확정" });
  app.event({ type: "VOICE_PIPELINE_COMPLETED", utteranceKey: "second", translatedText: "次の発話です" });
  app.event({ type: "TRANSCRIPT_PARTIAL", utteranceKey: "second", sourceText: "늦은 부분 인식" });
  assert.match(app.text(), /다음 발화 확정.*次の発話です.*지금 가요.*今行きます/);
  assert.doesNotMatch(app.text(), /다음 발화 인식 중|늦은 부분 인식/);
  app.event({ type: "TRANSCRIPT_PARTIAL", utteranceKey: "silence", sourceText: "임시 인식" });
  app.event({ type: "NO_SPEECH", utteranceKey: "silence" });
  assert.doesNotMatch(app.text(), /임시 인식/);
  app.click("번역 종료");
  await flush();
});
