import { Stack } from "expo-router";
import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation";
import { StatusBar } from "expo-status-bar";

import { AppProviders } from "@/providers/AppProviders";
import { AppLanguageProvider } from "@/ui/AppLanguageProvider";
import { AppThemeProvider, useAppTheme } from "@/ui/ThemeProvider";

export const unstable_settings = { initialRouteName: "(tabs)" };

// 현재 앱 테마를 탐색 화면과 상태 표시줄에 적용한다. 로그인은 별도 모달 경로로 연다.
function AppNavigation() {
  const { mode, colors } = useAppTheme();
  const baseTheme = mode === "dark" ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider value={{
      ...baseTheme, colors: {
        primary: colors.blue, background: colors.background, card: colors.surface,
        text: colors.ink, border: colors.line, notification: colors.danger,
      }
    }}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="sign-in" options={{ presentation: "modal", title: "로그인" }} />
        <Stack.Screen name="chat/[roomId]" options={{ title: "대화방" }} />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return <AppThemeProvider><AppLanguageProvider><AppProviders><AppNavigation /></AppProviders></AppLanguageProvider></AppThemeProvider>;
}
