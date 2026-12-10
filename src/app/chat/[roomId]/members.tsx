import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import RoomMembersScreen from "@/features/room-management/RoomMembersScreen";

/** 특정 방의 멤버 화면을 연다. 같은 방이어도 로그인 세션이 바뀌면 선택과 관리 동의를 새로 시작한다. */
export default function RoomMembersRoute() {
  const { roomId } = useLocalSearchParams<{ roomId?: string | string[] }>();
  const { sessionKey } = useAuth();
  const id = typeof roomId === "string" ? roomId : "";
  return <RoomMembersScreen key={`${sessionKey}:${id}`} roomId={id} />;
}
