import { useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, Share, StyleSheet, Text, View } from "react-native";

import { ActionRow, AppHeader, BrandMark, BrandWordmark, Button, Screen, StatusBadge } from "@/ui/components";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";
import { useAuth } from "@/auth/AuthProvider";
import { accountIdentity, createIdentityActions } from "@/domain/identity";
import { useActivityGate } from "@/realtime/useActivity";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { HomeSettings } from "@/features/services/home/HomeSettings";
import { ServiceHeading } from "@/ui/ServiceArt";
import { LegalLinks } from "@/features/auth/LegalLinks";

const appearanceOptions = [
  { value: "system", label: "기기 설정", ja: "端末の設定" },
  { value: "light", label: "라이트", ja: "ライト" },
  { value: "dark", label: "다크", ja: "ダーク" },
] as const;

// 기기 설정을 따르거나 라이트·다크 테마를 직접 선택하게 한다. 실제 상태 변경은 테마 Provider가 맡는다.
function AppearanceSettings() {
  const styles = useStyles();
  const { preference, setPreference } = useAppTheme();
  const { t } = useAppLanguage();
  const title = t("화면 모드", "表示モード");

  return <View style={styles.settingsCard}>
    <Text accessibilityRole="header" style={styles.cardTitle}>{title}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={styles.appearanceOptions}>
      {appearanceOptions.map(({ value, label, ja }) => {
        const selected = preference === value;
        return <Pressable key={value} accessibilityRole="radio" aria-checked={selected}
          onPress={() => setPreference(value)} style={[styles.appearanceOption, selected && styles.appearanceSelected]}>
          <Text style={styles.appearanceLabel}>{t(label, ja)}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

// 한국어·일본어·병기 중 하나를 선택한다. 현재 앱 전체 표시 언어를 Provider에 전달한다.
function LanguageSettings() {
  const styles = useStyles();
  const { language, setLanguage, t } = useAppLanguage();
  const label = t("시스템 언어", "システム言語");
  const options = [
    { value: "ko", label: "한국어" },
    { value: "jp", label: "日本語" },
    { value: "jpko", label: "日本語 + 한국어" },
  ] as const;
  return <View style={styles.settingsCard}>
    <Text accessibilityRole="header" style={styles.cardTitle}>{label}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.appearanceOptions}>
      {options.map(option => <Pressable key={option.value} accessibilityRole="radio" aria-checked={language === option.value}
        onPress={() => setLanguage(option.value)}
        style={[styles.appearanceOption, language === option.value && styles.appearanceSelected]}>
        <Text style={styles.appearanceLabel}>{option.label}</Text>
      </Pressable>)}
    </View>
  </View>;
}

// 현재 계정의 공개 ID를 표시하고 복사·OS 공유를 연결한다. 비활성 화면과 진행 중 작업에서는 새 공유를 열지 않는다.
function AccountIdentity({ disabled }: { disabled: boolean }) {
  const styles = useStyles();
  const auth = useAuth();
  const { active, isActive } = useActivityGate();
  const { sessionKey, isCurrentSession } = auth;
  const identity = accountIdentity(auth);
  const [actions] = useState(() => createIdentityActions({
    publicId: identity.publicId,
    sessionKey,
    isCurrent: key => isCurrentSession(key) && isActive(),
    copy: value => Clipboard.setStringAsync(value),
    share: async value => {
      const result = await Share.share({ message: value, title: "나의 TranslaCat ID" });
      return result.action === Share.sharedAction ? "shared" : "dismissed";
    },
  }));
  // OS 동작 관리자를 화면에 연결하고, 같은 관리자를 사용하더라도 계정과 활동 상태는 최신 값으로 갱신한다.
  const actionState = useSyncExternalStore(actions.subscribe, actions.getSnapshot, actions.getSnapshot);
  useEffect(() => { actions.attach(); return actions.detach; }, [actions]);
  useEffect(() => { actions.updateIdentity(identity.publicId, sessionKey); }, [actions, identity.publicId, sessionKey]);
  useEffect(() => { if (!active) actions.cancel(); }, [active, actions]);
  const locked = disabled || !active || actionState.pending !== null;

  return (
    <View style={styles.identityCard}>
      <Text accessibilityRole="header" style={styles.identityLabel}>나의 TranslaCat ID</Text>
      {identity.publicId !== null && <Text selectable accessibilityLabel={`나의 TranslaCat ID, ${identity.publicId}`} style={styles.publicId}>{identity.publicId}</Text>}
      <Text style={styles.identityHelp}>{identity.message}</Text>
      {identity.status === "ready" && (
        <View style={styles.identityActions}>
          <Button label={actionState.pending === "copy" ? "복사 중…" : "TranslaCat ID 복사"} disabled={locked} onPress={() => { void actions.copy(); }} />
          <Button label={actionState.pending === "share" ? "공유 중…" : "ID 공유"} secondary disabled={locked} onPress={() => { void actions.share(); }} />
        </View>
      )}
      {identity.status === "unavailable" && <Button label="계정 정보 다시 확인" secondary disabled={disabled || !active} onPress={() => { void auth.retryRestore(); }} />}
      {actionState.message && <Text accessibilityRole={actionState.error ? "alert" : undefined} accessibilityLiveRegion="polite" style={actionState.error ? styles.error : styles.identityFeedback}>{actionState.message}</Text>}
    </View>
  );
}

/** 계정 상태와 앱 표시 옵션을 제공한다. 로그아웃이 진행되는 동안 계정 관련 중복 동작을 비활성화한다. */
export default function SettingsScreen() {
  const { t } = useAppLanguage();
  const styles = useStyles();
  const router = useRouter();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    // 기존 기기 등록 해제·세션 정리 흐름을 기다리는 동안 중복 동작을 막는다.
    setBusy(true);
    try {
      await auth.signOut();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <AppHeader label={t("설정", "設定")} />
      <ServiceHeading scene="settings" title={t("개인 설정", "個人設定")}
        description={t("홈 화면, 언어와 테마", "ホーム・言語・テーマ")} />
      <View style={styles.accountCard}>
        <View style={styles.accountIdentity}>
          <BrandMark />
          <View style={styles.accountCopy}>
            <StatusBadge label={auth.status === "signedIn" ? "내 계정" : auth.status === "restoring" ? "계정 확인 중" : "함께 시작해요"} />
            <Text style={styles.welcome}>{auth.user ? auth.user.name + "님" : "반가워요!"}</Text>
          </View>
        </View>
        {!auth.user && <Text style={styles.description}>{auth.status === "restoring" ? "로그인 상태를 확인하고 있어요." : "로그인하고 TranslaCat을 이용해 보세요."}</Text>}
        <AccountIdentity disabled={busy} />
        <View style={styles.accountActions}>
          {auth.status === "signedIn" ? (
            <Button label={busy ? "로그아웃 중…" : "이 기기에서 로그아웃"} onPress={() => void signOut()} secondary disabled={busy} />
          ) : auth.status === "signedOut" && (
            <Button label="로그인" onPress={() => router.push("/sign-in")} disabled={busy} />
          )}
          {auth.canRetryRestore && (
            <Button label="로그인 상태 다시 확인" secondary onPress={() => void auth.retryRestore()} disabled={busy} />
          )}
          {auth.error === "SESSION_EXPIRED" && <Text accessibilityRole="alert" style={styles.error}>로그인이 만료됐어요. 다시 로그인해 주세요.</Text>}
          {auth.error === "SESSION_RESTORE_UNAVAILABLE" && <Text accessibilityRole="alert" style={styles.error}>연결을 확인한 뒤 로그인 상태를 다시 확인해 주세요.</Text>}
          {auth.error === "SIGN_OUT_INCOMPLETE" && (
            <>
              <Text accessibilityRole="alert" style={styles.error}>로그아웃을 마무리하지 못했어요. 연결을 확인하고 다시 시도해 주세요.</Text>
              <Button label="로그아웃 다시 시도" secondary onPress={() => void signOut()} disabled={busy} />
            </>
          )}
        </View>
      </View>
      {auth.status === "signedIn" && <HomeSettings />}
      <LanguageSettings />
      <AppearanceSettings />
      <View style={styles.settingsCard}>
        <ActionRow title={t("문의함", "お問い合わせ")} description={t("문의 작성·내 문의 목록·운영 답변 확인", "お問い合わせの作成・履歴・回答を確認できます。")} onPress={() => router.push("/support")} />
      </View>
      <View style={styles.settingsCard}>
        <ActionRow title={t("계정 탈퇴·데이터 삭제", "退会・データの削除")} description={t("삭제 범위 확인·본인 재인증·처리 상태 조회", "削除範囲の確認・本人確認・処理状況を確認できます。")} onPress={() => router.push("/account-deletion")} />
      </View>
      {__DEV__ && (
        <View style={styles.devSection}>
          <Text style={styles.sectionTitle}>개발 도구</Text>
          <ActionRow title="개발 점검" description="앱 설정과 알림 연결 준비 상태 확인" onPress={() => router.push("/dev/setup")} />
        </View>
      )}
      <LegalLinks />
      <View style={styles.footer}>
        <BrandWordmark width={130} />
        <Text style={styles.footerTagline}>{t("언어를 넘어, 대화를 잇다", "言葉を越えて、会話をつなぐ")}</Text>
      </View>
    </Screen>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  accountCard: { padding: 20, borderRadius: 24, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  accountIdentity: { flexDirection: "row", alignItems: "center", gap: 16 },
  accountCopy: { flex: 1, gap: 7 },
  welcome: { fontSize: 20, fontWeight: "700", lineHeight: 29, letterSpacing: -0.6, color: colors.ink },
  identityCard: { marginTop: 20, padding: 16, borderRadius: 18, backgroundColor: colors.background, gap: 12 },
  identityLabel: { fontSize: 13, lineHeight: 20, color: colors.muted, fontWeight: "700" },
  publicId: { fontSize: 20, lineHeight: 28, fontWeight: "700", color: colors.ink },
  identityHelp: { fontSize: 13, lineHeight: 21, color: colors.muted },
  identityActions: { gap: 10 },
  identityFeedback: { fontSize: 13, lineHeight: 21, color: colors.blue },
  description: { fontSize: 14, lineHeight: 23, color: colors.muted, marginTop: 12 },
  accountActions: { gap: 12, marginTop: 20 },
  error: { fontSize: 13, lineHeight: 22, color: colors.danger },
  settingsCard: { marginTop: 14, padding: 17, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  cardTitle: { color: colors.ink, fontSize: 17, lineHeight: 25, fontWeight: "700" },
  appearanceOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  appearanceOption: {
    minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: 12,
    borderWidth: 1, borderColor: colors.line
  },
  appearanceSelected: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  appearanceLabel: { color: colors.ink, fontWeight: "600" },
  devSection: { marginTop: 28, gap: 12 },
  sectionTitle: { fontSize: 13, fontWeight: "700", color: colors.muted, paddingLeft: 3 },
  footer: { alignItems: "center", paddingTop: 36, gap: 10 },
  footerTagline: { fontSize: 12, lineHeight: 20, color: colors.muted },
}));

