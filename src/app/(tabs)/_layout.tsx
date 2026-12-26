import { Tabs } from "expo-router";
import { StyleSheet, Text, View, useWindowDimensions, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { runtime } from "@/config/runtime";
import { TabIcon, type IconKind } from "@/ui/TabIcon";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";
import { useNotifications } from "@/notifications/NotificationProvider";

export const unstable_settings = { initialRouteName: "(chat)" };

// 선택 상태에 맞는 아이콘 색과 강조를 적용한다. 탐색에서 받은 색 문자열이 있으면 우선 사용한다.
function NavigationIcon({ kind, color, focused }: { kind: IconKind; color: ColorValue | null; focused: boolean }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const iconColor = typeof color === "string" ? color : focused ? colors.chat : colors.muted;
  return (
    <View style={[styles.icon, focused && styles.activeIcon]}>
      <TabIcon kind={kind} color={iconColor} />
    </View>
  );
}

/** 앱 하단 탐색과 채팅 알림 수를 표시한다. 표시 언어와 시스템 글자 크기에 맞춰 필요한 탭 높이를 확보한다. */
export default function TabsLayout() {
  const { language, t } = useAppLanguage();
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { attentionCount } = useNotifications();
  const insets = useSafeAreaInsets();
  const { fontScale, width } = useWindowDimensions();
  // 하단 탭의 라벨이 큰 글자 설정에서도 잘리지 않도록 높이를 확보한다.
  const tabCount = runtime.services.ledger ? 4 : 3;
  const labelLines = Math.max(1, Math.ceil(44 * fontScale / Math.max(1, width / tabCount - 12)));
  const labelExtraHeight = Math.ceil(Math.max(0, 16 * fontScale * labelLines * (language === "jpko" ? 2 : 1) - 16));

  // 시스템 글자 확대분을 라벨 높이에 더하고 홈 표시줄 여백을 별도로 확보한다.
  return (
    <Tabs backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.chat,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          height: 74 + labelExtraHeight + insets.bottom,
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 8),
        },
        tabBarLabelPosition: "below-icon",
        tabBarHideOnKeyboard: true,
        tabBarLabel: ({ children, color }) => <Text style={[styles.tabLabel, { color }]}>{children}</Text>,
        tabBarLabelStyle: {
          fontSize: 11,
          lineHeight: 16,
          fontWeight: "600",
          marginTop: 5,
          flexShrink: 0,
        },
        tabBarItemStyle: { paddingBottom: 0 },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="(chat)" options={{
        title: t("채팅", "チャット"), tabBarBadge: attentionCount ? (attentionCount > 99 ? "99+" : attentionCount) : undefined,
        tabBarIcon: ({ color, focused }) => <NavigationIcon kind="chat" color={color} focused={focused} />
      }} />
      <Tabs.Screen name="ledger" options={{
        ...(runtime.services.ledger ? {} : { href: null }),
        title: t("가계부", "家計簿"),
        tabBarIcon: ({ color, focused }) => <NavigationIcon kind="ledger" color={color} focused={focused} />,
      }} />
      <Tabs.Screen name="services" options={{ title: t("홈", "ホーム"), tabBarIcon: ({ color, focused }) => <NavigationIcon kind="services" color={color} focused={focused} /> }} />
      <Tabs.Screen name="settings" options={{ title: t("설정", "設定"), tabBarIcon: ({ color, focused }) => <NavigationIcon kind="settings" color={color} focused={focused} /> }} />
    </Tabs>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  icon: { minWidth: 54, height: 34, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  activeIcon: { backgroundColor: colors.chatSoft },
  tabLabel: { fontSize: 11, lineHeight: 16, fontWeight: "600", marginTop: 5, flexShrink: 0, textAlign: "center", alignSelf: "stretch" },
}));
