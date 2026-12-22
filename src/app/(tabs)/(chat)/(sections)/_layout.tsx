import { Tabs, useRouter } from "expo-router";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BrandWordmark } from "@/ui/Brand";
import { TabIcon } from "@/ui/TabIcon";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";

export const unstable_settings = { initialRouteName: "index" };

type SectionBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

// 선택된 채팅 탭과 설정 진입점을 표시한다. 탭 이벤트에서 전환을 막으면 기존 탭을 유지한다.
function ChatSectionBar({ state, descriptors, emitter, navigateToTab }: SectionBarProps) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.header}>
      <View style={styles.headerContent}>
        <View style={styles.brandRow}>
          <BrandWordmark width={146} />
          <Pressable accessibilityRole="button" accessibilityLabel="채팅 설정" onPress={() => router.push("/chat-settings")}
            style={({ pressed }) => [styles.gear, pressed && styles.pressed]}>
            <TabIcon kind="gear" color={colors.chat} />
          </Pressable>
        </View>
        <View accessibilityRole="tablist" accessibilityLabel="채팅 메뉴" style={styles.sections}>
          {state.routes.map((route, index) => {
            const selected = index === state.index;
            return (
              <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected }}
                onPress={() => {
                  // 탐색 전에 탭 이벤트를 발행해 화면이 현재 상태를 유지하겠다는 요청을 처리할 수 있게 한다.
                  const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                  if (!selected && !event.defaultPrevented) navigateToTab(route.key);
                }}
                style={({ pressed }) => [styles.section, selected && styles.selected, pressed && styles.pressed]}>
                <Text style={[styles.label, selected && styles.selectedLabel]}>{descriptors[route.key].options.title}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}

/** 대화·친구·공개방을 하나의 상단 탐색으로 묶고 뒤로 가면 첫 탭을 복원한다. */
export default function ChatSectionsLayout() {
  const { colors } = useAppTheme();
  return (
    <Tabs backBehavior="initialRoute" tabBar={props => <ChatSectionBar {...props} />}
      screenOptions={{ headerShown: false, tabBarPosition: "top", sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="index" options={{ title: "대화" }} />
      <Tabs.Screen name="friends" options={{ title: "친구" }} />
      <Tabs.Screen name="open" options={{ title: "오픈채팅" }} />
    </Tabs>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  header: { backgroundColor: colors.background, borderBottomWidth: 1, borderBottomColor: colors.line },
  headerContent: { alignSelf: "center", width: "100%", maxWidth: 680, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10, gap: 10 },
  brandRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  gear: {
    width: 46, height: 46, borderRadius: 15, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.surface, alignItems: "center", justifyContent: "center"
  },
  sections: { flexDirection: "row", borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: 4, gap: 4 },
  section: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: 12, paddingHorizontal: 4, paddingVertical: 8, alignItems: "center", justifyContent: "center" },
  selected: { backgroundColor: colors.chatSoft },
  label: { color: colors.muted, fontWeight: "600", fontSize: 14, textAlign: "center" },
  selectedLabel: { color: colors.chat, fontWeight: "800" },
  pressed: { opacity: 0.72 },
}));
