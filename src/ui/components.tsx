import type { ReactNode } from "react";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandWordmark } from "@/ui/Brand";
import { TabIcon, type IconKind } from "@/ui/TabIcon";
import { createThemedStyles, useAppTheme } from "./ThemeProvider";

export { BrandMark, BrandWordmark } from "@/ui/Brand";

/** 화면을 안전 영역 안에 놓는다. 세로 목록이 자체 스크롤을 소유하면 scroll을 false로 지정한다. */
export function Screen({ children, topInset = true, fixedHeader, scroll = true }: {
  children: ReactNode;
  topInset?: boolean;
  fixedHeader?: ReactNode;
  scroll?: boolean;
}) {
  const styles = useStyles();
  // 아래 시스템 영역과 콘텐츠 최소 여백을 함께 만족하도록 현재 기기의 안전 영역을 읽는다.
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={styles.screen} edges={topInset ? ["top", "left", "right"] : ["left", "right"]}>
      {fixedHeader && <View style={[styles.content, styles.fixedHeader]}>{fixedHeader}</View>}
      {scroll ? <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 16, 32) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.content}>{children}</View>
      </ScrollView> : (
        <View style={[styles.content, styles.listContent, { paddingBottom: insets.bottom }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

/** 공용 브랜드와 현재 서비스 이름을 표시한다. label을 생략하면 채팅으로 표시한다. */
export function AppHeader({ label = "채팅" }: { label?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.appHeader}>
      <BrandWordmark width={146} />
      <View style={styles.serviceBadge}>
        <View style={styles.serviceDot} />
        <Text style={styles.serviceLabel}>{label}</Text>
      </View>
    </View>
  );
}

export function StatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "success" | "warning";
}) {
  const styles = useStyles();
  return (
    <View style={[styles.statusBadge, tone === "success" && styles.successBadge, tone === "warning" && styles.warningBadge]}>
      <Text style={[styles.statusLabel, tone === "success" && styles.successLabel, tone === "warning" && styles.warningLabel]}>{label}</Text>
    </View>
  );
}

/** 화면 제목을 접근성 헤더로, 설명을 별도 본문으로 표시한다. */
export function PageHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.pageTitle}>
        {title}
      </Text>
      <Text style={styles.pageDescription}>{description}</Text>
    </View>
  );
}

/** 플랫폼 Pressable에 동작과 표시 상태를 연결한다. 비활성 상태와 펼침 상태를 보조 기술에도 전달한다. */
export function Button({
  label,
  onPress,
  secondary = false,
  disabled = false,
  leading,
  maxFontSizeMultiplier,
  expanded,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  leading?: ReactNode;
  maxFontSizeMultiplier?: number;
  expanded?: boolean;
}) {
  // 접근성 상태와 실제 비활성 상태의 출처를 맞춰 눌리지 않는 버튼이 동작 가능한 것으로 읽히지 않게 한다.
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondaryButton,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {leading && <View accessible={false} importantForAccessibility="no-hide-descendants">{leading}</View>}
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.buttonLabel, secondary && styles.secondaryButtonLabel]}>{label}</Text>
    </Pressable>
  );
}

/** 로그인 전 화면에 서비스 안내와 번역된 로그인 버튼을 표시한다. 버튼 동작은 onSignIn에 위임한다. */
export function EmptyCard({
  kind,
  title,
  description,
  onSignIn,
}: {
  kind: IconKind;
  title: string;
  description: string;
  onSignIn: () => void;
}) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { t } = useAppLanguage();
  return (
    <View style={styles.emptyCard}>
      <View style={styles.emptyArt} accessible={false}>
        <View style={styles.artHalo} />
        <View style={styles.artTile}>
          <View style={styles.artIcon}><TabIcon kind={kind} color={colors.blue} /></View>
        </View>
        <View style={styles.artDotOne} />
        <View style={styles.artDotTwo} />
      </View>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardDescription}>{description}</Text>
      <View style={styles.cardButton}>
        <Button label={t("로그인하고 시작하기", "ログインして始める")} onPress={onSignIn} />
      </View>
    </View>
  );
}

export function InfoCard({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.infoCard}>
      <Text style={styles.infoTitle}>{title}</Text>
      <Text style={styles.infoDescription}>{children}</Text>
    </View>
  );
}

/** 접근성 뒤로 가기 레이블을 제공하고 눌렀을 때만 호출자가 넘긴 탐색 동작을 실행한다. */
export function BackButton({ onPress }: { onPress: () => void }) {
  const { t } = useAppLanguage();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("이전 화면으로", "前の画面に戻る")}
      onPress={onPress}
      style={styles.backButton}
    >
      <Text style={styles.backArrow} accessible={false}>‹</Text>
      <Text style={styles.backLabel}>{t("돌아가기", "戻る")}</Text>
    </Pressable>
  );
}

/** 제목과 설명을 하나의 선택 행으로 표시한다. 보조 기술에는 장식 화살표 없이 단일 버튼으로 노출한다. */
export function ActionRow({
  title,
  description,
  onPress,
}: {
  title: ReactNode;
  description: ReactNode;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
    >
      <View style={styles.actionCopy}>
        <Text style={styles.actionTitle}>{title}</Text>
        <Text style={styles.actionDescription}>{description}</Text>
      </View>
      <Text style={styles.actionArrow} accessible={false}>›</Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scrollContent: { flexGrow: 1 },
  listContent: { flex: 1 },
  content: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    paddingHorizontal: 20,
  },
  fixedHeader: { paddingVertical: 12 },
  appHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: 14,
    paddingBottom: 18,
  },
  serviceBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 20,
    backgroundColor: colors.chatSoft,
    paddingVertical: 6,
    paddingHorizontal: 9,
    flexShrink: 1,
  },
  serviceDot: { width: 5, height: 5, flexShrink: 0, borderRadius: 3, backgroundColor: colors.chat },
  serviceLabel: { fontSize: 12, lineHeight: 18, fontWeight: "700", color: colors.chat, flexShrink: 1, minWidth: 0 },
  statusBadge: { alignSelf: "flex-start", borderRadius: 20, paddingVertical: 5, paddingHorizontal: 10, backgroundColor: colors.blueSoft, maxWidth: "100%", flexShrink: 0 },
  statusLabel: { color: colors.blueDark, fontSize: 12, lineHeight: 18, fontWeight: "700", flexShrink: 0 },
  successBadge: { backgroundColor: colors.successSoft },
  successLabel: { color: colors.success },
  warningBadge: { backgroundColor: colors.warningSoft },
  warningLabel: { color: colors.warning },
  heading: { marginTop: 14, marginBottom: 18, gap: 5 },
  pageTitle: { fontSize: 26, lineHeight: 35, fontWeight: "800", letterSpacing: -0.8, color: colors.ink },
  pageDescription: { fontSize: 14, lineHeight: 21, color: colors.muted },
  button: {
    minHeight: 48,
    borderRadius: 22,
    backgroundColor: colors.blue,
    borderWidth: 1,
    borderColor: colors.blue,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 17,
  },
  secondaryButton: { backgroundColor: colors.surface, borderColor: colors.blueLine },
  buttonLabel: { color: colors.onAccent, fontSize: 15, lineHeight: 22, fontWeight: "700", textAlign: "center", flexShrink: 1 },
  secondaryButtonLabel: { color: colors.blueDark },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.5 },
  emptyCard: {
    paddingHorizontal: 22,
    paddingTop: 32,
    paddingBottom: 26,
    borderRadius: 26,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
  },
  emptyArt: {
    width: 140,
    height: 120,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  artHalo: {
    width: 112,
    height: 112,
    borderRadius: 56,
    position: "absolute",
    backgroundColor: colors.blueSoft,
  },
  artTile: {
    width: 80,
    height: 74,
    borderRadius: 24,
    backgroundColor: colors.blueSoft,
    borderWidth: 1,
    borderColor: colors.blueLine,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-7deg" }],
  },
  artIcon: { transform: [{ scale: 1.4 }, { rotate: "7deg" }] },
  artDotOne: {
    position: "absolute",
    top: 16,
    right: 15,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.blueLine,
  },
  artDotTwo: {
    position: "absolute",
    bottom: 13,
    left: 13,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.chat,
  },
  cardTitle: {
    fontSize: 21,
    fontWeight: "700",
    letterSpacing: -0.6,
    lineHeight: 30,
    color: colors.ink,
    textAlign: "center",
  },
  cardDescription: {
    fontSize: 14,
    lineHeight: 23,
    textAlign: "center",
    color: colors.muted,
    marginTop: 10,
  },
  cardButton: { alignSelf: "stretch", marginTop: 26 },
  infoCard: {
    marginTop: 18,
    borderRadius: 20,
    backgroundColor: colors.blueSoft,
    padding: 20,
    gap: 8,
  },
  infoTitle: { color: colors.ink, fontSize: 14, fontWeight: "700", lineHeight: 21 },
  infoDescription: { color: colors.muted, fontSize: 13, lineHeight: 22 },
  backButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 7,
    paddingVertical: 14,
    minHeight: 48,
    paddingRight: 16,
  },
  backArrow: { color: colors.ink, fontSize: 32, lineHeight: 32 },
  backLabel: { color: colors.muted, fontSize: 14, fontWeight: "600" },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 18,
    padding: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    minHeight: 72,
  },
  actionCopy: { flex: 1, gap: 5 },
  actionTitle: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  actionDescription: { color: colors.muted, fontSize: 13, lineHeight: 20 },
  actionArrow: { color: colors.faint, fontSize: 25 },
}));
