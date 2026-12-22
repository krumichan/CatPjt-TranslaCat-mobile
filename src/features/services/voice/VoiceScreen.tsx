import { useRouter } from "expo-router";
import { View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ServiceHeading } from "@/ui/ServiceArt";
import { BackButton, Button } from "@/ui/components";
import { ServicePage } from "../ServicePage";
import { LiveVoice } from "./LiveVoice";

const title = "음성 번역";
const description = "마이크와 재생 중인 소리를 실시간으로 번역하세요.";

/** 로그인 세션마다 실시간 번역 상태를 분리하고 저장된 이력으로 이동할 수 있게 한다. */
export default function VoiceScreen() {
  const auth = useAuth();
  const router = useRouter();
  if (auth.status !== "signedIn") {
    return <ServicePage title={title} description={description}>{null}</ServicePage>;
  }

  // 세션 키가 바뀌면 활성 오디오와 화면 상태가 새 계정에 넘어가지 않도록 컴포넌트를 다시 연다.
  return (
    <LiveVoice key={auth.sessionKey} setupHeader={
      <View>
        <BackButton onPress={() => router.canGoBack() ? router.back() : router.replace("/services")} />
        <ServiceHeading scene="voice" title={title} description="목소리와 기기 소리를 실시간으로" />
        <Button label="번역 이력" secondary onPress={() => router.push("/voice/history")} />
      </View>
    } />
  );
}
