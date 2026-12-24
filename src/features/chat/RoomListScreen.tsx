import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { useAuth } from "@/auth/AuthProvider";
import type { ChatRoom } from "@/domain/chat/types";
import { useFocusedActive } from "@/realtime/useActivity";
import { createOpenInvitationService } from "@/features/open-invitations/service";
import { invitationKeys } from "@/features/open-invitations/queries";
import { ServiceHeading } from "@/ui/ServiceArt";
import { Button, EmptyCard, Screen } from "@/ui/components";
import { TabIcon } from "@/ui/TabIcon";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";

import { chatErrorMessage, createChatService } from "./service";

// 서버 활동 시각을 기기 시간으로 변환한다. 잘못된 값은 표시하지 않는다.
function roomTime(value: string) {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return "";
  if (time.toDateString() === new Date().toDateString()) {
    return time.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
  return time.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** 직접 대화에는 상대방 공개 이름을 사용하고 그 외에는 방 제목을 우선한다. */
export function roomTitle(room: ChatRoom): string {
  return room.roomType === "DIRECT" && room.partner ? room.partner.displayName : room.name || "이름 없는 대화방";
}

/** 현재 계정의 대화 목록과 읽지 않은 초대 수를 조회한다. 목록은 최신 활동순으로 표시하고 활성 화면에서만 갱신한다. */
export default function RoomListScreen() {
  const styles = useStyles();
  const { t } = useAppLanguage();
  const { colors } = useAppTheme();
  const auth = useAuth();
  const router = useRouter();
  const active = useFocusedActive();
  const service = useMemo(() => createChatService(auth.api), [auth.api]);
  const invitations = useMemo(() => createOpenInvitationService(auth.api), [auth.api]);
  const invitationSummary = useQuery({
    queryKey: invitationKeys.summary(auth.sessionKey),
    queryFn: ({ signal }) => invitations.summary(signal), enabled: active && auth.status === "signedIn" && !!auth.sessionKey,
    staleTime: 0, retry: false, refetchInterval: active ? 30000 : false
  });

  // 초대 알림과 대화 기록은 별도 캐시를 쓰되 같은 로그인 세션의 결과만 화면에서 함께 보여 준다.
  const query = useQuery({
    queryKey: ["chat-rooms", auth.sessionKey],
    queryFn: async ({ signal }) => (await service.rooms(signal)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    enabled: active && auth.status === "signedIn" && !!auth.sessionKey,
    staleTime: 0,
    retry: false,
  });
  const rooms = query.data ?? [];
  return (
    <Screen topInset={false}>
      {auth.status !== "restoring" && <ServiceHeading title={t("대화", "チャット")} scene="chat" description={t("언어를 넘어 대화를 이어가요.", "言葉の壁を越えて話そう。")} />}
      {auth.status === "restoring" ? <ActivityIndicator accessibilityLabel="로그인 확인 중" color={colors.blue} />
        : auth.status === "signedOut" ? (
          <EmptyCard kind="chat" title="반가운 대화의 시작" description="기존 TranslaCat 계정으로 로그인하고 대화를 이어가세요." onSignIn={() => router.push("/sign-in")} />
        ) : (
          <View style={styles.list}>
            <View style={styles.actions}>
              <Text accessibilityRole="header" style={styles.heading}>{t("대화 목록", "チャット一覧")}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="대화 목록 새로고침" disabled={query.isFetching}
                onPress={() => { void query.refetch(); }} style={styles.refresh}>
                {query.isFetching ? <ActivityIndicator color={colors.blue} /> : <Text style={styles.refreshLabel}>↻</Text>}
              </Pressable>
              <Button label="＋ 새 대화" onPress={() => router.navigate("/friends")} />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`오픈채팅 초대, 읽지 않은 초대 ${invitationSummary.data?.unreadCount ?? 0}개`}
              onPress={() => router.push("/invitations")} style={styles.room}>
              <View style={styles.icon}><TabIcon kind="open" color={colors.blue} /></View>
              <View style={styles.roomCopy}>
                <Text style={styles.title}>오픈채팅 초대</Text>
                {(invitationSummary.error || invitationSummary.data?.latestInvitation) && <Text style={styles.subtitle}>{invitationSummary.error ? "초대를 불러오지 못했어요. 눌러서 다시 확인해 주세요."
                  : invitationSummary.data?.latestInvitation ? `${invitationSummary.data.latestInvitation.inviterNickname}님이 ${invitationSummary.data.latestInvitation.roomName || "오픈채팅"}에 초대했어요.`
                    : ""}</Text>}
              </View>
              {!!invitationSummary.data?.unreadCount && <View style={styles.badge}><Text style={styles.badgeLabel}>{invitationSummary.data.unreadCount > 99 ? "99+" : invitationSummary.data.unreadCount}</Text></View>}
            </Pressable>
            {query.error && <Text accessibilityRole="alert" style={styles.error}>{chatErrorMessage(query.error)}</Text>}
            {!query.isPending && !query.error && rooms.length === 0 && (
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>아직 참여한 대화방이 없어요</Text>
                <Text style={styles.subtitle}>친구에게 대화를 걸거나 새 오픈채팅을 만들어 보세요.</Text>
                <Button label="오픈채팅 둘러보기" secondary onPress={() => router.navigate("/open")} />
              </View>
            )}
            {rooms.map((room) => (
              <Pressable key={room.id} accessibilityRole="button" accessibilityLabel={`${roomTitle(room)}, 안 읽은 메시지 ${room.unreadCount}개`}
                onPress={() => router.push({ pathname: "/chat/[roomId]", params: { roomId: room.id } })} style={styles.room}>
                <View style={styles.icon}><TabIcon kind={room.roomType === "OPEN" ? "open" : "chat"} color={colors.blue} /></View>
                <View style={styles.roomCopy}>
                  <View style={styles.actions}>
                    <Text style={[styles.title, styles.roomName]} numberOfLines={2}>{roomTitle(room)}</Text>
                    <Text style={styles.subtitle}>{roomTime(room.updatedAt)}</Text>
                  </View>
                  <Text style={styles.subtitle}>{room.roomType === "DIRECT" ? "1:1 대화" : room.roomType === "GROUP" ? "그룹 대화" : "오픈채팅"} · {room.memberCount}명</Text>
                </View>
                {room.unreadCount > 0 && <View style={styles.badge}><Text style={styles.badgeLabel}>{room.unreadCount > 99 ? "99+" : room.unreadCount}</Text></View>}
              </Pressable>
            ))}
          </View>
        )}
    </Screen>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  list: { gap: 9, marginTop: 12 },
  actions: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  heading: { flexGrow: 1, fontSize: 23, fontWeight: "800", color: colors.ink },
  roomName: { flexGrow: 1, flexShrink: 1 },
  refresh: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  refreshLabel: { fontSize: 24, color: colors.blueDark },
  room: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 13, flexDirection: "row", gap: 12, alignItems: "center" },
  icon: { width: 48, height: 48, flexShrink: 0, borderRadius: 16, backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center" },
  roomCopy: { flex: 1, minWidth: 0, gap: 6 },
  title: { fontSize: 16, lineHeight: 23, fontWeight: "700", color: colors.ink },
  subtitle: { fontSize: 13, lineHeight: 21, color: colors.muted },
  badge: { backgroundColor: colors.blue, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4, flexShrink: 0 },
  badgeLabel: { color: colors.onAccent, fontWeight: "700", fontSize: 12, lineHeight: 18, alignSelf: "stretch", flexShrink: 0, textAlign: "center" },
  error: { color: colors.danger, lineHeight: 22 },
  empty: { gap: 16, padding: 22, backgroundColor: colors.surface, borderRadius: 20 },
  emptyTitle: { color: colors.ink, fontSize: 18, fontWeight: "700" },
}));
