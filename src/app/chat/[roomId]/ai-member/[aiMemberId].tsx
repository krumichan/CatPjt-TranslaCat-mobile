import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import AiProfileScreen from "@/features/ai-chat/AiProfileScreen";

/** 경로의 방과 AI 참여자 ID를 개별 설정에 전달한다. 같은 계정·방·참여자의 화면 상태만 재사용한다. */
export default function AiProfileRoute() {
  const params = useLocalSearchParams<{ roomId?: string | string[]; aiMemberId?: string | string[] }>();
  const { sessionKey } = useAuth();
  const roomId = typeof params.roomId === "string" ? params.roomId : "";
  const memberId = typeof params.aiMemberId === "string" ? params.aiMemberId : "";
  return <AiProfileScreen key={`${sessionKey}:${roomId}:${memberId}`} roomId={roomId} memberId={memberId} />;
}
