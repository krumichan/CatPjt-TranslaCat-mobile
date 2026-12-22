import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { useActivityGate } from "@/realtime/useActivity";
import { Button } from "@/ui/components";
import { roomTitle } from "../chat/RoomListScreen";
import { createChatService } from "../chat/service";
import { useFriendsStyles } from "./friends-styles";

/** 방 생성 결과를 확인할 때 기존 대화 목록을 새로 읽는다. 동명 그룹을 자동으로 연결하거나 재생성하지 않는다. */
export function RoomReview({ disabled, onOpen, onReviewed }: {
  disabled: boolean;
  onOpen: (roomId: string) => void;
  onReviewed: () => void;
}) {
  const styles = useFriendsStyles();
  const auth = useAuth();
  const { active } = useActivityGate();
  const service = useMemo(() => createChatService(auth.api), [auth.api]);
  const [opened, setOpened] = useState(false);
  const [limit, setLimit] = useState(5);
  const recent = useQuery({
    queryKey: ["chat-rooms", auth.sessionKey],
    queryFn: async ({ signal }) => (await service.rooms(signal)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    enabled: false, retry: false,
  });
  const busy = disabled || !active || recent.isFetching;
  const rooms = recent.data ?? [];

  // 기존 캐시나 친구 목록 갱신으로 해제하지 않는다. 지금 확인한 상태에서만 사용자에게 결정권을 준다.
  async function check() {
    setOpened(false);
    const result = await recent.refetch({ cancelRefetch: false });
    if (result.isSuccess && auth.isCurrentSession(auth.sessionKey)) setOpened(true);
  }

  return <View style={styles.card}>
    <Text accessibilityRole="alert" style={styles.helper}>
      대화방 생성 결과를 확인하지 못했어요. 같은 대화를 만들기 전에 최근 목록을 확인해 주세요.
    </Text>
    <Button label={recent.isFetching ? "목록 확인 중…" : "최근 대화 확인하기"} disabled={busy}
      onPress={() => { void check(); }} />
    {recent.isError && <Text accessibilityRole="alert" style={styles.error}>대화 목록을 새로 읽지 못했어요. 다시 시도해 주세요.</Text>}
    {opened && recent.isSuccess && !recent.isFetching && <>
      {rooms.length === 0 && <Text style={styles.helper}>아직 대화방이 없어요.</Text>}
      {rooms.slice(0, limit).map(room => <Button secondary disabled={busy} key={room.id}
        label={roomTitle(room) + " · " + room.memberCount + "명"} onPress={() => onOpen(room.id)} />)}
      {limit < rooms.length && <Button secondary label="더 보기" onPress={() => setLimit(limit + 10)} />}
      <Button label="목록 확인 완료 · 생성 제한 풀기" disabled={busy} onPress={onReviewed} />
    </>}
  </View>;
}
