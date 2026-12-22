import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/auth/AuthProvider";

export function useServiceQuery<T>(key: readonly unknown[], path: string | null) {
  const auth = useAuth();
  // 캐시와 네트워크 요청을 현재 앱 로그인 세션에 묶는다.
  return useQuery({
    queryKey: ["services", auth.sessionKey, ...key, path],
    queryFn: ({ signal }) => auth.api.request<T>(path!, { signal }),
    enabled: auth.status === "signedIn" && path !== null,
  });
}
