import { Stack } from "expo-router";
import { useAppTheme } from "@/ui/ThemeProvider";

export const unstable_settings = { initialRouteName: "(sections)" };

export default function ChatLayout() {
  const { colors } = useAppTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="(sections)" />
      <Stack.Screen name="chat-settings" options={{ title: "채팅 설정" }} />
    </Stack>
  );
}
