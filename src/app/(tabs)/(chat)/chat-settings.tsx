import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { useNotifications } from "@/notifications/NotificationProvider";
import { NotificationPreferenceControl } from "@/features/notification-preferences/NotificationPreferenceControl";
import { ActionRow, BackButton, Button, InfoCard, PageHeading, Screen, StatusBadge } from "@/ui/components";
import { createThemedStyles } from "@/ui/ThemeProvider";

/** 채팅 알림의 기기 연결과 계정 설정을 표시한다. 로그인 여부와 OS 권한에 따라 가능한 관리 동작을 연다. */
export default function ChatSettingsScreen() {
  const styles = useStyles();
  const router = useRouter();
  const auth = useAuth();
  const notifications = useNotifications();

  // 등록 상태만 표시하며 실제 알림 수신 여부로 확대해 표현하지 않는다.
  const notificationDescription = notifications.status === "connected"
    ? "이 기기의 알림 등록이 연결됐어요. 아래 전체 푸시 알림과 방별 무음, 휴대폰의 알림·절전 설정에 따라 실제 수신이 달라요."
    : notifications.status === "syncing" ? "휴대폰의 알림 연결을 확인하고 있어요."
      : notifications.status === "permission-blocked" ? "휴대폰 설정에서 TranslaCat 알림을 허용한 뒤 다시 연결해 주세요."
        : notifications.status === "permission-required" ? "알림을 허용하면 참여한 대화방의 새 메시지를 받을 수 있어요."
          : notifications.status === "retry" ? "알림을 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요."
            : notifications.status === "unavailable" ? "설치한 Android 또는 iPhone 앱에서 알림을 연결할 수 있어요."
              : "로그인하면 이 계정의 알림을 연결할 수 있어요.";

  return (
    <Screen>
      <BackButton onPress={() => router.canGoBack() ? router.back() : router.replace("/")} />
      <PageHeading title="채팅 설정" description="채팅 알림과 차단한 사용자를 관리해요." />
      <View style={styles.notificationCard}>
        <View style={styles.sectionHeading}>
          <Text accessibilityRole="header" style={styles.cardTitle}>알림</Text>
          <StatusBadge
            label={notifications.status === "connected" ? "기기 연결됨"
              : notifications.status === "syncing" ? "확인 중"
                : notifications.status === "permission-blocked" || notifications.status === "retry" ? "확인 필요" : "연결 전"}
            tone={notifications.status === "connected" ? "success"
              : notifications.status === "permission-blocked" || notifications.status === "retry" ? "warning" : "neutral"}
          />
        </View>
        {auth.status === "signedIn" && <View style={styles.preferenceSection}><NotificationPreferenceControl /></View>}
        <Text style={styles.description}>{notificationDescription}</Text>
        {auth.status === "signedIn" && notifications.status !== "unavailable" && (
          <View style={styles.notificationActions}>
            {notifications.status === "permission-required" && <Button label="새 메시지 알림 켜기" onPress={() => void notifications.enable()} />}
            {notifications.status === "permission-blocked" && <Button label="휴대폰 알림 설정 열기" onPress={() => void notifications.openSettings()} />}
            <Button label="알림 연결 다시 확인" secondary disabled={notifications.status === "syncing"} onPress={() => void notifications.retry()} />
          </View>
        )}
      </View>
      {notifications.tapState === "login-required" && <InfoCard title="알림 열기">로그인 후 알림의 대화방 참여 상태를 확인해요.</InfoCard>}
      {notifications.tapState === "waiting" && <InfoCard title="알림 열기">알림 계정 연결을 확인하고 있어요. 연결되지 않으면 알림 연결을 다시 확인해 주세요.</InfoCard>}
      {notifications.tapState === "wrong-account" && <InfoCard title="알림 열기">현재 계정에 해당하는 알림이 아니에요. 대화방을 열지 않았어요.</InfoCard>}
      {notifications.tapState === "retry" && <InfoCard title="알림 열기">연결이 원활하지 않아 대화방을 열지 못했어요. 인터넷 연결을 확인한 뒤 위의 알림 연결 다시 확인을 눌러 주세요.</InfoCard>}
      {notifications.tapState === "unavailable" && <InfoCard title="알림 열기">대화방에 접근할 수 없거나 연결을 확인하지 못했어요. 내 채팅에서 참여 상태를 확인해 주세요.</InfoCard>}
      {auth.status === "signedIn" && <View style={styles.notificationCard}>
        <ActionRow title="사용자 차단 관리" description="TranslaCat ID로 차단하고 차단한 사용자 확인·해제" onPress={() => router.push("/blocks")} />
      </View>}
    </Screen>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  description: { fontSize: 14, lineHeight: 23, color: colors.muted, marginTop: 12 },
  notificationCard: { marginTop: 18, padding: 20, borderRadius: 24, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  sectionHeading: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, justifyContent: "space-between" },
  cardTitle: { color: colors.ink, fontSize: 17, lineHeight: 25, fontWeight: "700" },
  notificationActions: { gap: 12, marginTop: 20 },
  preferenceSection: { marginTop: 16 },
}));
