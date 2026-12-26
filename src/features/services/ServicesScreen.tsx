import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { runtime } from "@/config/runtime";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { AppHeader, EmptyCard, Screen } from "@/ui/components";
import { ServiceHeading } from "@/ui/ServiceArt";
import { HomeContent } from "./home/HomeContent";
import type { NovelPlatform } from "./novel/contracts";
import { RequestState } from "./ServicePage";
import { useServiceQuery } from "./useServiceQuery";

/** 채팅 우선 시작과 기존 서비스 경로를 유지한다. 로그인 세션에 따라 편집 상태와 소설 권한을 분리한다. */
export default function ServicesScreen() {
  const { t } = useAppLanguage();
  const router = useRouter();
  const auth = useAuth();
  const platforms = useServiceQuery<NovelPlatform[]>(["novel", "platforms"], runtime.services.novels ? "/platforms" : null);

  return (
    <Screen>
      <AppHeader label={t("홈", "ホーム")} />
      {auth.status === "restoring" && <RequestState pending />}
      {auth.status === "signedOut" && <>
        <ServiceHeading scene="welcome" title={t("반가워요!", "ようこそ！")} />
        <EmptyCard kind="services" title={t("번역부터 학습까지", "翻訳から学習まで")}
          description={t("기존 TranslaCat 계정으로 시작할 수 있어요.", "お持ちのTranslaCatアカウントで始められます。")}
          onSignIn={() => router.push("/sign-in")} />
      </>}
      {auth.status === "signedIn" && <HomeContent key={auth.sessionKey}
        novels={platforms.isSuccess} listening={runtime.services.listening} />}
    </Screen>
  );
}
