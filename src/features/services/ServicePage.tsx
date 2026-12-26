import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { ServiceHeading, type ServiceScene } from "@/ui/ServiceArt";
import { BackButton, Button, EmptyCard, PageHeading, Screen } from "@/ui/components";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";

/** 로그인된 계정에 서비스 콘텐츠를 연다. 함수 자식은 제목을 받아 자체 스크롤의 머리글로 사용한다. */
export function ServicePage({ title, description, children, scene }: {
  title: string;
  description: string;
  children: ReactNode | ((header: ReactNode) => ReactNode);
  scene?: ServiceScene;
}) {
  const router = useRouter();
  const { t } = useAppLanguage();
  const auth = useAuth();
  const styles = useStyles();
  const header = <>
    <BackButton onPress={() => router.canGoBack() ? router.back() : router.replace("/services")} />
    {scene && auth.status === "signedIn"
      ? <ServiceHeading scene={scene} title={title} description={description} />
      : <PageHeading title={title} description={description} />}
  </>;

  // 가상 목록을 바깥 ScrollView로 감싸지 않는다. 로그인 전에는 기존 공통 화면을 사용한다.
  if (auth.status === "signedIn" && typeof children === "function") {
    return (
      <Screen scroll={false}>
        <View key={auth.sessionKey} style={styles.list}>{children(header)}</View>
      </Screen>
    );
  }

  return (
    <Screen>
      {header}
      {auth.status === "restoring" && <RequestState pending />}
      {auth.status === "signedOut" && (
        <EmptyCard kind="services" title={title} description={t("이 서비스를 이용하려면 로그인해 주세요.", "このサービスを利用するにはログインしてください。")}
          onSignIn={() => router.push("/sign-in")} />
      )}
      {auth.status === "signedIn" && typeof children !== "function"
        && <View key={auth.sessionKey} style={styles.stack}>{children}</View>}
    </Screen>
  );
}

/** 로딩 또는 요청 오류 안내를 표시한다. 접근이 거절된 경우에는 같은 요청을 다시 보내는 버튼을 제공하지 않는다. */
export function RequestState({ pending, error, retry }: { pending?: boolean; error?: unknown; retry?: () => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppLanguage();
  if (pending) return <ActivityIndicator accessibilityLabel={t("불러오는 중", "読み込み中")} color={colors.blue} />;
  if (!error) return null;

  const denied = error instanceof ApiError && error.status === 403;
  return (
    <ServiceCard>
      <ServiceText>{denied ? t("이 서비스를 이용할 권한이 없어요.", "このサービスを利用する権限がありません。") : t("불러오지 못했어요. 잠시 후 다시 시도해 주세요.", "読み込めませんでした。しばらくしてから再試行してください。")}</ServiceText>
      {retry && !denied && <Button label={t("다시 시도", "再試行")} secondary onPress={retry} />}
    </ServiceCard>
  );
}

export function ServiceCard({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.card}>{children}</View>;
}

export function ServiceText({ children, heading = false }: { children: ReactNode; heading?: boolean }) {
  const styles = useStyles();
  return <Text accessibilityRole={heading ? "header" : undefined} style={heading ? styles.heading : styles.text}>{children}</Text>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  stack: { gap: 12 },
  list: { flex: 1 },
  card: { gap: 10, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 20, padding: 16 },
  heading: { color: colors.ink, fontSize: 18, fontWeight: "700", lineHeight: 26 },
  text: { color: colors.ink, fontSize: 15, lineHeight: 23 },
}));
