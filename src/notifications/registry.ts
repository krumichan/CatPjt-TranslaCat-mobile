import { ApiError, type createApiClient } from "../api/client.ts";
import type { PushInstallation } from "./installation.ts";

export type PushRegistration = {
  installationId: string; accountBindingId: string; generation: number; tokenVersion: number;
};
export type PushConfiguration = {
  platform: "android" | "ios"; appEnvironment: "development" | "preview" | "production"; projectId: string;
};
export type PushRegistry = {
  register(installation: PushInstallation, expoPushToken: string): Promise<PushRegistration>;
  disable(installation: PushInstallation): Promise<void>;
};

/** 값이 Expo에 등록할 수 있는 두 푸시 토큰 형식 중 하나인지 확인한다. */
export function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{1,256}\]$/.test(value);
}

/** 제공된 세션 API와 앱 환경으로 설치 등록·해제 요청을 보낸다. 작업마다 취소 신호와 기한을 새로 만든다. */
export function createPushRegistry(api: ReturnType<typeof createApiClient>, config: PushConfiguration): PushRegistry {
  // 요청이 끝나거나 예외를 내면 타이머를 제거해 늦은 취소가 남아 있지 않게 한다.
  async function bounded<T>(path: string, method: "PUT" | "DELETE", body: unknown): Promise<T> {
    const cancellation = new AbortController();
    const timer = setTimeout(() => cancellation.abort(), 12_000);
    try {
      return await api.request<T>(path, { method, body, signal: cancellation.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** Expo 토큰을 이 설치 세대에 연결한다. 서버 바인딩이 정확히 같은 설치와 세대에 대응할 때만 반환한다. */
    async register(installation, expoPushToken) {
      if (!isExpoPushToken(expoPushToken)) throw new ApiError(0, "INVALID_PUSH_TOKEN");
      const response = await bounded<PushRegistration>(`/users/me/push-installations/${installation.installationId}`, "PUT", {
        provider: "expo", expoPushToken, ...config,
        installationProof: installation.installationProof, generation: installation.generation,
      });
      // 서버의 opaque binding만 계정 경계에 연결한다. 로컬 sessionKey나 사용자 ID를 대체 값으로 쓰지 않는다.
      if (
        !response
        || response.installationId !== installation.installationId
        || response.generation !== installation.generation
        || !Number.isSafeInteger(response.tokenVersion)
        || response.tokenVersion < 1
        || typeof response.accountBindingId !== "string"
        || !/^[A-Za-z0-9_-]{1,128}$/.test(response.accountBindingId)
      ) {
        throw new ApiError(0, "INVALID_PUSH_REGISTRATION");
      }
      return {
        installationId: response.installationId, accountBindingId: response.accountBindingId,
        generation: response.generation, tokenVersion: response.tokenVersion,
      };
    },
    /** 호출자가 보관한 설치 증명과 세대로 해당 등록을 해제한다. 서버 거절은 호출자에게 전달한다. */
    async disable(installation) {
      await bounded(`/users/me/push-installations/${installation.installationId}`, "DELETE", {
        installationProof: installation.installationProof, generation: installation.generation,
      });
    },
  };
}
