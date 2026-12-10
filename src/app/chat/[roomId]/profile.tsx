import { useLocalSearchParams } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import OpenProfileScreen from "@/features/open-profile/OpenProfileScreen";

/** 방의 공개 프로필을 편집하는 화면을 연다. 계정과 방의 조합을 입력 상태의 경계로 쓴다. */
export default function OpenProfileRoute() {
  const { roomId } = useLocalSearchParams<{ roomId?: string | string[] }>();
  const { sessionKey } = useAuth();
  const id = typeof roomId === "string" ? roomId : "";
  return <OpenProfileScreen key={`${sessionKey}:${id}`} roomId={id} />;
}
