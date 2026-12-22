import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { buildAppConfig } = require("../config/build-config.cjs");

const plugin = "./plugins/with-camera-image-share.cjs";
const optedGroup = "group.test.translacat.camera-images";

test("default Expo config leaves the iOS native share extension disabled", () => {
  // 기존 development 설정을 확장 환경 변수 없이 읽는다.
  const config = buildAppConfig({ EXPO_PUBLIC_APP_ENV: "development" });

  // 일반 빌드에는 확장 플러그인과 새 entitlement가 들어가지 않는다.
  assert(!config.plugins.some(candidate => Array.isArray(candidate) && candidate[0] === plugin));
  assert.equal(config.ios.entitlements, undefined);
});

test("iOS image share passes only an explicitly configured App Group to prebuild", () => {
  // 작성한 App Group을 지정하는 선택 빌드 설정을 읽는다.
  const config = buildAppConfig({
    EXPO_PUBLIC_APP_ENV: "development",
    TRANSLACAT_IOS_CAMERA_SHARE_APP_GROUP: optedGroup,
  });

  // 대상과 그룹이 정확히 한 번 연결되고 앱의 다른 iOS 식별자는 유지된다.
  const matches = config.plugins.filter(candidate => Array.isArray(candidate) && candidate[0] === plugin);
  assert.deepEqual(matches, [[plugin, { appGroup: optedGroup }]]);
  assert.equal(config.ios.bundleIdentifier, "com.krumichan.translacat.dev");
});

test("an invalid App Group identifier fails before native project generation", () => {
  // 애플 그룹 형식이 아닌 로컬 경로를 보내 설정 진입점에 도달한다.
  assert.throws(() => buildAppConfig({
    EXPO_PUBLIC_APP_ENV: "development",
    TRANSLACAT_IOS_CAMERA_SHARE_APP_GROUP: "../camera-images",
  }), /TRANSLACAT_IOS_CAMERA_SHARE_APP_GROUP/);
});
