import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import RoomManagementScreen from "@/features/room-management/RoomManagementScreen";

/** 경로에서 방을 골라 관리 화면을 연다. 로그인 세션과 방 ID가 달라지면 다른 화면 인스턴스를 사용한다. */
export default function RoomManagementRoute() {
  const { roomId } = useLocalSearchParams<{ roomId?: string | string[] }>();
  const { sessionKey } = useAuth();
  const id = typeof roomId === "string" ? roomId : "";
  return <RoomManagementScreen key={`${sessionKey}:${id}`} roomId={id} />;
}
