import { useEffect, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";

import { useAuth } from "@/auth/AuthProvider";

/** 활성 로그인 세션에서만 서비스 명령을 한 번에 하나 실행한다. 종료된 화면의 요청은 취소하고 늦은 응답을 표시하지 않는다. */
export function useServiceCommand() {
  const { api, isCurrentSession, sessionKey } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const active = useRef<AbortController | null>(null);
  const keys = useRef(new Map<string, string>());
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  // 실행·취소 신호와 작업별 요청 키를 전달한다. 성공한 서버 명령의 키만 비우고 같은 세션의 응답만 콜백에 보낸다.
  async function run<T>(
    work: (
      api: ReturnType<typeof useAuth>["api"],
      signal: AbortSignal,
      key: (scope: string) => string
    ) => Promise<T>,
    onSuccess: (result: T) => void | Promise<void>
  ) {
    if (active.current || !isCurrentSession(sessionKey)) return;

    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(null);
    const timer = setTimeout(() => controller.abort(), 65_000);
    const used = new Set<string>();
    try {
      // 같은 화면에서 응답을 잃은 동작은 재시도 시 같은 서버 멱등 키를 사용한다.
      const result = await work(api, controller.signal, scope => {
        used.add(scope);
        const value = keys.current.get(scope) ?? randomUUID();
        keys.current.set(scope, value);
        return value;
      });

      // 전송이 성공한 키는 새 요청에 쓰지 않는다. 콜백은 실행이 같은 활성 세션에 남아 있을 때만 호출한다.
      for (const scope of used) keys.current.delete(scope);
      if (active.current === controller && isCurrentSession(sessionKey)) await onSuccess(result);
    } catch (failure) {
      if (active.current === controller && isCurrentSession(sessionKey)) setError(failure);
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  return { run, busy, error };
}
