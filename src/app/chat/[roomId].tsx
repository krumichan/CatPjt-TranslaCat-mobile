import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import ChatRoomScreen from "@/features/chat/ChatRoomScreen";

/** 경로의 단일 방 번호를 채팅 화면에 전달한다. 로그인 세션 또는 방이 바뀌면 채팅 상태를 새로 연다. */
export default function ChatRoomRoute() {
  const { roomId } = useLocalSearchParams<{ roomId?: string | string[] }>();
  const { sessionKey } = useAuth();
  const id = typeof roomId === "string" ? roomId : "";
  return <ChatRoomScreen key={`${sessionKey}:${id}`} roomId={id} />;
}
