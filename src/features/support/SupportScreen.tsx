import { useRouter } from "expo-router";
import { ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ServiceHeading } from "@/ui/ServiceArt";
import { AppHeader, BackButton, EmptyCard, Screen } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";

import { useSupportStyles } from "./support-styles";
import { SupportWorkspaceView } from "./SupportWorkspaceView";
import { useSupportWorkspace } from "./useSupportWorkspace";

/** 로그인한 계정의 문의함을 연다. 계정이 바뀌면 이전 문의 편집 상태를 유지하지 않는다. */
export default function SupportScreen() {
  const styles = useSupportStyles();
  const { colors } = useAppTheme();
  const auth = useAuth();
  const router = useRouter();
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <Screen>
      <AppHeader label="고객센터" />
      <BackButton onPress={() => router.canGoBack() ? router.back() : router.replace("/settings")} />
      <ServiceHeading scene="support" title="문의함" description="문의 작성과 답변 확인" />
      {auth.status === "restoring" ? <ActivityIndicator color={colors.blue} accessibilityLabel="로그인 확인 중" />
        : auth.status === "signedIn" && auth.sessionKey ? <SupportWorkspace key={auth.sessionKey} />
          : <EmptyCard kind="friends" title="내 문의와 운영 답변" description="로그인 후 문의를 작성하고 답변을 확인할 수 있어요." onSignIn={() => router.push("/sign-in")} />}
    </Screen>
  </KeyboardAvoidingView>;
}

function SupportWorkspace() {
  const workspace = useSupportWorkspace();
  return <SupportWorkspaceView workspace={workspace} />;
}
