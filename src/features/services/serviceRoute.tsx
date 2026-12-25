import { useRouter } from "expo-router";
import type { ComponentType } from "react";

import { runtime } from "@/config/runtime";
import type { OptionalService } from "@/config/service-availability";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { BackButton, PageHeading, Screen } from "@/ui/components";

/** 직접 링크도 노출 설정을 따른다. 비활성 서비스의 화면·요청은 시작하지 않고 돌아가기 경로를 유지한다. */
export function serviceRoute(service: OptionalService, FeatureScreen: ComponentType) {
  return runtime.services[service] ? FeatureScreen : UnavailableServiceScreen;
}

// 비활성 경로는 기존 앱 탐색 안에서 안내하므로 다른 화면을 다시 초기화하지 않는다.
function UnavailableServiceScreen() {
  const router = useRouter();
  const { t } = useAppLanguage();
  return (
    <Screen>
      <BackButton onPress={() => router.canGoBack() ? router.back() : router.replace("/services")} />
      <PageHeading title={t("사용할 수 없는 서비스예요.", "利用できないサービスです。")}
        description={t("홈에서 다른 서비스를 이용할 수 있어요.", "ホームから他のサービスを利用できます。")} />
    </Screen>
  );
}
