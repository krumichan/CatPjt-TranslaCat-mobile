import { Redirect } from "expo-router";

import { DevelopmentSetupScreen } from "@/features/development-setup/DevelopmentSetupScreen";

/** 개발 빌드에서만 실기기 점검 화면을 연다. */
export default function DevelopmentSetupRoute() {
  return __DEV__ ? <DevelopmentSetupScreen /> : <Redirect href="/" />;
}
