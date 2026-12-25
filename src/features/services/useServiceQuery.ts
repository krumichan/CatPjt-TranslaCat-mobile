import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/auth/AuthProvider";

/** 서비스 조회와 쓰기 후 캐시 갱신이 같은 로그인·경로를 가리키도록 키를 만든다. */
export function serviceQueryKey(sessionKey: string | null, key: readonly unknown[], path: string | null) {
  return ["services", sessionKey, ...key, path] as const;
}

export function useServiceQuery<T>(key: readonly unknown[], path: string | null) {
  const auth = useAuth();
  // 캐시와 네트워크 요청을 현재 앱 로그인 세션에 묶는다.
  return useQuery({
    queryKey: serviceQueryKey(auth.sessionKey, key, path),
    queryFn: ({ signal }) => auth.api.request<T>(path!, { signal }),
    enabled: auth.status === "signedIn" && path !== null,
  });
}
