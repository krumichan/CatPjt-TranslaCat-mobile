import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { HomeProvider } from "@/features/services/home/HomeProvider";
import { AuthProvider } from "@/auth/AuthProvider";
import { NotificationProvider } from "@/notifications/NotificationProvider";

/** 앱 수명의 조회 캐시와 인증·알림을 조립한다. 인증을 먼저 제공해 알림 등록이 현재 로그인 세션을 사용할 수 있게 한다. */
export function AppProviders({ children }: { children: ReactNode }) {
  // 인증 및 전송 재시도는 후속 세션 경계에서 결정한다. 전역 자동 재전송은 사용하지 않는다.
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 15_000 },
      mutations: { retry: false },
    },
  }));

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <HomeProvider><NotificationProvider>{children}</NotificationProvider></HomeProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
