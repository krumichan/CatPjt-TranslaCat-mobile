import { useRouter } from "expo-router";
import { View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { BackButton, Button, PageHeading } from "@/ui/components";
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

  return (
    <LiveVoice key={auth.sessionKey} setupHeader={
      <View style={{ gap: 12 }}>
        <BackButton onPress={() => router.canGoBack() ? router.back() : router.replace("/services")} />
        <PageHeading title={title} description={description} />
        <Button label="번역 이력" secondary onPress={() => router.push("/voice/history")} />
      </View>
    } />
  );
}
