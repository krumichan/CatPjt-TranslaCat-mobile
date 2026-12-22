import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { bookError } from "./model";
import { createAccountBookService, type AccountBookService } from "./service";

/** 로그인된 계정의 장부 조회를 캐시에서 분리한다. 요청의 AbortSignal을 실제 읽기 함수에 전달한다. */
export function useBookQuery<T>(key: unknown[], load: (service: AccountBookService, signal: AbortSignal) => Promise<T>, enabled = true) {
  const auth = useAuth();
  const service = useMemo(() => createAccountBookService(auth.api), [auth.api]);
  // 로그인 전엔 조회하지 않고, 계정 전환 시 캐시 키가 바뀌도록 세션 키를 앞에 둔다.
  return useQuery({
    queryKey: ["ledger", auth.sessionKey, ...key], queryFn: ({ signal }) => load(service, signal),
    enabled: enabled && auth.status === "signedIn", retry: false, staleTime: 15_000
  });
}

/**
 * 현재 로그인 계정에서 가계부 변경 작업을 한 건씩 실행하는 컨트롤러를 반환한다.
 * 화면 종료나 계정 전환 뒤 도착한 결과는 성공 콜백과 화면 표시로 전달하지 않는다.
 */
export function useBookAction() {
  const auth = useAuth();
  const client = useQueryClient();
  const service = useMemo(() => createAccountBookService(auth.api), [auth.api]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const mounted = useRef(false);

  // 화면이 제거되면 먼저 결과 반영을 차단한 뒤 요청 취소를 알린다.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort();
    };
  }, []);

  const cancel = useCallback(() => pending.current?.abort(), []);
  // 작업과 선택적 성공 콜백을 받는다. 기본 제한은 45초이며, 미실행·취소·실패는 false로 알려준다.
  async function run<T>(
    work: (s: AccountBookService, signal: AbortSignal) => Promise<T>,
    onSuccess?: (value: T) => void,
    timeoutMs = 45_000
  ) {
    if (pending.current || auth.status !== "signedIn") return false;

    // 작업을 시작한 계정 키와 취소 신호를 고정해 상호 다른 세션의 변경 결과를 섞지 않는다.
    const controller = new AbortController();
    const key = auth.sessionKey;
    pending.current = controller;
    let timedOut = false;
    const deadline = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    setBusy(true);
    setError(null);
    try {
      // 폼을 닫거나 계정이 바뀌면 이전 계정의 성공 알림과 데이터를 발행하지 않는다.
      const value = await work(service, controller.signal);
      if (!mounted.current || controller.signal.aborted || !auth.isCurrentSession(key)) return false;

      // 작업에 해당하는 계정의 조회만 갱신하고, 갱신 도중 계정이 바뀌면 성공 콜백을 생략한다.
      await client.invalidateQueries({ queryKey: ["ledger", key] });
      if (!mounted.current || !auth.isCurrentSession(key)) return false;

      onSuccess?.(value);
      return true;
    } catch (failure) {
      // 사용자가 화면에서 취소한 작업은 조용히 끝내고, 제한 시간 초과는 현재 화면에 알려준다.
      if (
        mounted.current
        && (!controller.signal.aborted || timedOut)
        && auth.isCurrentSession(key)
      ) {
        const message = bookError(failure, true);
        setError(message);
        Alert.alert("처리 결과 확인", message);
      }
      return false;
    } finally {
      // 어떤 경로로 종료돼도 타이머와 이 요청의 소유권을 반환해 다음 작업이 실행될 수 있게 한다.
      clearTimeout(deadline);
      if (pending.current === controller) pending.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  return { run, busy, error, clearError: () => setError(null), cancel };
}

export function confirmBookAction(title: string, message: string, action: () => void) {
  Alert.alert(title, message, [{ text: "취소", style: "cancel" }, { text: "확인", style: "destructive", onPress: action }]);
}
