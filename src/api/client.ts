import type { AccessTokenProvider } from "../auth/token-provider.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly serverCode?: string;
  readonly retryAfterSeconds?: number;
  readonly conflictingEntryId?: string;

  /** 호출자가 사용할 상태와 정제된 오류 메타데이터를 보관한다. 원본 서버 본문을 Error 메시지로 사용하지 않는다. */
  constructor(
    status: number,
    code: string,
    serverCode?: string,
    retryAfterSeconds?: number,
    conflictingEntryId?: string
  ) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.serverCode = serverCode;
    this.retryAfterSeconds = retryAfterSeconds;
    this.conflictingEntryId = conflictingEntryId;
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  formData?: FormData;
  authenticated?: boolean;
  signal?: AbortSignal;
  idempotencyKey?: string;
  ifMatch?: string;
};

/**
 * 기준 URL의 공개 API만 호출하는 JSON·오디오 클라이언트를 만든다.
 * 인증 요청은 성공 응답을 소비하기 전까지 세션 일치 검사를 수행한다.
 * 통신·취소·HTTP 실패는 화면에 전달할 ApiError로 정리하며, 실패한 요청을 여기서 재전송하지 않는다.
 */
export function createApiClient({
  baseUrl,
  accessToken,
  fetcher = fetch,
  assertCurrentSession,
  onUnauthorized,
}: {
  baseUrl: string | null;
  accessToken: AccessTokenProvider;
  fetcher?: typeof fetch;
  assertCurrentSession?: () => void;
  onUnauthorized?: (failedToken: string) => void;
}) {
  // 기준 URL 내부의 경로, 요청 옵션, Accept 미디어 형식을 받아 성공한 Response를 반환한다.
  // 인증이 필요한 요청의 토큰이 없거나 경로·버전이 잘못되면 fetch를 호출하기 전에 실패한다.
  async function send(path: string, options: RequestOptions, accept: string): Promise<Response> {
    // 설정과 경로를 먼저 검사하여 외부 주소로 인증 토큰이 전달되지 않게 한다.
    if (!baseUrl) throw new ApiError(0, "API_NOT_CONFIGURED");
    if (!path.startsWith("/") || path.startsWith("//")) {
      throw new ApiError(0, "INVALID_API_PATH");
    }
    if (options.formData !== undefined && (
      options.body !== undefined
      || typeof FormData === "undefined"
      || !(options.formData instanceof FormData)
    )) {
      throw new ApiError(0, "INVALID_MULTIPART_BODY");
    }

    // 상대 경로를 해석한 결과도 기준 origin과 prefix 안에 있는지 확인한 뒤 인증 헤더를 준비한다.
    const base = new URL(baseUrl.replace(/\/$/, "") + "/");
    const url = new URL(path.slice(1), base);
    if (
      url.origin !== base.origin
      || !url.pathname.startsWith(base.pathname)
      || url.username
      || url.password
      || url.hash
    ) {
      throw new ApiError(0, "INVALID_API_PATH");
    }

    // 계정 전환과 refresh 처리는 token provider가 소유한다. 클라이언트에서 자동 재시도하지 않는다.
    const headers = new Headers({ Accept: accept });
    // 허용한 중복 방지 키와 버전 형식만 추가한다. 인증 및 주소 헤더는 클라이언트가 소유한다.
    if (options.idempotencyKey !== undefined) {
      if (!/^[A-Za-z0-9._:-]{8,100}$/.test(options.idempotencyKey)) throw new ApiError(0, "INVALID_IDEMPOTENCY_KEY");

      headers.set("Idempotency-Key", options.idempotencyKey);
    }
    if (options.ifMatch !== undefined) {
      if (!/^[1-9][0-9]{0,18}$/.test(options.ifMatch)) throw new ApiError(0, "INVALID_RESOURCE_VERSION");

      headers.set("If-Match", '"' + options.ifMatch + '"');
    }

    // 토큰 제공자가 응답하기 전에 계정이 바뀔 수 있어 비동기 호출의 앞뒤에서 세션을 확인한다.
    let requestToken: string | null = null;
    if (options.authenticated !== false) {
      assertCurrentSession?.();
      const token = await accessToken();
      requestToken = token;
      assertCurrentSession?.();
      if (!token) throw new ApiError(401, "SIGN_IN_REQUIRED");

      headers.set("Authorization", "Bearer " + token);
    }

    // multipart boundary는 네이티브 fetch에 맡긴다. JSON 본문인 경우에만 Content-Type을 직접 지정한다.
    if (options.body !== undefined) headers.set("Content-Type", "application/json");

    let response: Response;
    try {
      response = await fetcher(url, {
        method: options.method ?? "GET",
        headers,
        body: options.formData
          ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
        signal: options.signal,
        // 분리 서비스도 Core 공개 입구의 Bearer만 사용한다. 브라우저 세션 쿠키를 전송하지 않는다.
        credentials: "omit",
        redirect: "error",
      });
    } catch {
      throw new ApiError(0, options.signal?.aborted ? "REQUEST_ABORTED" : "NETWORK_UNAVAILABLE");
    }

    // 계정 전환 후 도착한 응답이 새 세션에 적용되지 않도록 응답 처리 전에 다시 확인한다.
    if (options.authenticated !== false) assertCurrentSession?.();
    // 원문 오류와 사용자 메시지는 Error 및 로그에 반사하지 않는다.
    if (!response.ok) {
      if (response.status === 401 && requestToken) onUnauthorized?.(requestToken);
      let serverCode: string | undefined;
      let retryAfterSeconds: number | undefined;
      let conflictingEntryId: string | undefined;
      try {
        const failure = await response.json() as {
          body?: { errorCode?: unknown; retryAfterSeconds?: unknown; existingEntryId?: unknown };
        };
        const allowed = new Set([
          "AUTH_INVALID_CREDENTIALS", "AUTH_INVALID_INPUT", "AUTH_EMAIL_INVALID", "AUTH_PASSWORD_INVALID",
          "AUTH_PASSWORD_ATTEMPTS_EXCEEDED", "AUTH_TOKEN_INVALID", "INVALID_REFRESH_TOKEN", "REFRESH_TOKEN_EXPIRED",
          "AUTH_EMAIL_ALREADY_REGISTERED", "ACCOUNT_ALREADY_EXISTS", "ACCOUNT_LINK_REQUIRED", "REGISTRATION_CONFLICT",
          "AUTH_EMAIL_ACCOUNT_MISMATCH", "AUTH_EMAIL_SEND_FAILED", "AUTH_EMAIL_CHALLENGE_REPLACED",
          "AUTH_EMAIL_RESEND_TOO_SOON", "AUTH_EMAIL_HOURLY_LIMIT", "AUTH_EMAIL_DAILY_LIMIT",
          "AUTH_EMAIL_CODE_UNAVAILABLE", "AUTH_EMAIL_CODE_EXPIRED", "AUTH_EMAIL_CODE_ATTEMPTS_EXCEEDED",
          "AUTH_EMAIL_CODE_INVALID", "AUTH_EMAIL_VERIFICATION_INVALID", "AUTH_EMAIL_UNAVAILABLE", "AUTH_PASSWORD_RESET_INVALID",
          "AUTH_NICKNAME_INVALID", "AUTH_BIRTH_DATE_INVALID",
          "OPEN_INVITATION_INVALID_REQUEST", "OPEN_INVITATION_NOT_ALLOWED", "OPEN_INVITATION_REQUEST_CONFLICT",
          "OPEN_INVITATION_RATE_LIMITED", "OPEN_INVITATION_ROOM_CLOSED", "OPEN_INVITATION_MEMBER_ACCESS_DENIED",
          "OPEN_INVITATION_TARGET_UNAVAILABLE", "OPEN_INVITATION_NOT_FOUND",
          "WRITING_SET_NOT_FOUND", "WRITING_CONTENT_NOT_AVAILABLE", "WRITING_REPRACTICE_REQUIRED",
          "WRITING_ITEM_STALE", "WRITING_REVIEW_EXPIRED", "WRITING_REGENERATION_LIMIT",
          "LANGUAGE_LEARNING_SETTING_NOT_CONFIGURED", "LANGUAGE_LEARNING_LEVEL_TEST_REQUIRED", "LEVEL_TEST_REQUIRED",
          "LL_WRITING_REMOTE_DISABLED",
          "VOICE_ACTIVE_SESSION_EXISTS", "VOICE_DAILY_LIMIT_EXCEEDED", "VOICE_ROLE_NOT_ALLOWED",
          "INVALID_INPUT", "AUTH_REQUIRED", "NOT_FOUND", "IDEMPOTENCY_CONFLICT", "DUPLICATE_ENTRY",
          "STALE_VERSION", "VERSION_REQUIRED", "IMAGE_TOO_LARGE", "UNSUPPORTED_IMAGE", "RATE_LIMITED",
          "TEMPORARILY_UNAVAILABLE", "DEADLINE_EXCEEDED",
        ]);
        if (typeof failure?.body?.errorCode === "string" && allowed.has(failure.body.errorCode)) serverCode = failure.body.errorCode;
        const retry = failure?.body?.retryAfterSeconds;
        if (typeof retry === "number"
          && Number.isInteger(retry)
          && retry >= 0
          && retry <= 86400) retryAfterSeconds = retry;
        const conflictId = failure?.body?.existingEntryId;
        if (serverCode === "DUPLICATE_ENTRY" && typeof conflictId === "string"
          && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(conflictId)) {
          conflictingEntryId = conflictId;
        }
      } catch { /* 빈 인증 거절 응답도 안전한 HTTP 오류로 처리한다. */ }

      // 수치 본문이 유효하지 않을 때만 서버의 정수 초 헤더를 보조값으로 사용한다.
      const retryAfterHeader = response.headers.get("Retry-After");
      if (retryAfterSeconds === undefined && retryAfterHeader && /^[0-9]{1,5}$/.test(retryAfterHeader)
        && Number(retryAfterHeader) <= 86400) {
        retryAfterSeconds = Number(retryAfterHeader);
      }
      throw new ApiError(response.status, "HTTP_" + response.status, serverCode, retryAfterSeconds, conflictingEntryId);
    }
    return response;
  }

  return {
    /** 확인된 경로의 JSON 응답에서 body를 반환한다. 본문 없는 204는 빈 결과로 처리하고 세션이 바뀐 본문은 넘기지 않는다. */
    async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
      const response = await send(path, options, "application/json");
      if (response.status === 204) return undefined as T;

      let envelope: unknown;
      try { envelope = await response.json(); } catch { throw new ApiError(response.status, "INVALID_API_RESPONSE"); }
      // 파싱이 끝날 때까지 계정이 같았는지 재확인한 뒤, 공통 응답의 body만 호출자에게 공개한다.
      if (options.authenticated !== false) assertCurrentSession?.();
      if (!envelope || typeof envelope !== "object" || !("body" in envelope)) {
        throw new ApiError(response.status, "INVALID_API_RESPONSE");
      }
      return (envelope as { body: T }).body;
    },
    /** 인증된 오디오를 내려받아 검증한 MIME, 파일 확장자와 바이트를 반환한다. 형식·용량 오류에서는 재생 데이터를 만들지 않는다. */
    async requestAudio(path: string, signal?: AbortSignal) {
      const response = await send(path, { signal }, "audio/*");
      const contentType = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
      const extensions: Record<string, string> = {
        "audio/wav": "wav", "audio/x-wav": "wav", "audio/vnd.wave": "wav",
        "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/m4a": "m4a",
        "audio/ogg": "ogg", "audio/webm": "webm",
      };
      const extension = contentType && Object.hasOwn(extensions, contentType) ? extensions[contentType] : null;
      const maxBytes = 12 * 1024 * 1024;
      // 지원 형식과 선언된 크기를 먼저 걸러 본문 읽기를 줄인다. 실제 크기는 헤더와 별개로 아래에서 확인한다.
      if (!extension || Number(response.headers.get("Content-Length")) > maxBytes) {
        throw new ApiError(response.status, "INVALID_AUDIO_RESPONSE");
      }

      // 재생 파일을 만들기 전에 본문 크기와 다운로드를 시작한 세션을 다시 확인한다.
      const data = await response.arrayBuffer();
      assertCurrentSession?.();
      if (data.byteLength === 0 || data.byteLength > maxBytes) {
        throw new ApiError(response.status, "INVALID_AUDIO_RESPONSE");
      }
      return { data, extension, contentType: contentType! };
    },
  };
}
