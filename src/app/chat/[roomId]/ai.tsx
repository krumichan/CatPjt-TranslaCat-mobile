import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import AiRoomScreen from "@/features/ai-chat/AiRoomScreen";

/** 방의 AI 설정 화면을 연다. 같은 기기에서 다른 계정이나 방으로 이동하면 이전 화면 상태를 유지하지 않는다. */
export default function AiRoomRoute() {
  const { roomId } = useLocalSearchParams<{ roomId?: string | string[] }>();
  const { sessionKey } = useAuth();
  const id = typeof roomId === "string" ? roomId : "";
  return <AiRoomScreen key={`${sessionKey}:${id}`} roomId={id} />;
}
