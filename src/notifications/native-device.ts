import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { runtime } from "@/config/runtime";
import { createDeviceAcquisition } from "@/notifications/acquisition";
import { InstallationIdentity } from "@/notifications/installation";

/** 환경·Expo 프로젝트·API 주소에 결합된 보안 저장소로 설치 식별자를 만든다. 새 설치의 UUID와 증명은 기기의 난수로 생성한다. */
export function createNativeInstallation() {
  const scope = [runtime.environment, runtime.projectId, runtime.apiBaseUrl].join("|");
  const key = "translacat.push.installation.v1." + Array.from(scope).map(value => value.codePointAt(0)!.toString(16)).join("_");

  // 먼저 환경별 키를 만든 뒤 기기에 한정된 보안 저장소를 연결해 다른 환경이나 백업 복원과 설치 증명이 섞이지 않게 한다.
  const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
  return new InstallationIdentity({
    read: () => SecureStore.getItemAsync(key, options),
    write: value => SecureStore.setItemAsync(key, value, options),
  }, async () => ({
    installationId: Crypto.randomUUID(),
    installationProof: Array.from(await Crypto.getRandomBytesAsync(32), byte => byte.toString(16).padStart(2, "0")).join(""),
  }));
}

export const acquireNativePushToken = createDeviceAcquisition({
  supported: () => Platform.OS !== "web" && Device.isDevice && !!runtime.projectId
    && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient,
  ensureChannel: async () => {
    if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("chat-messages", {
      name: "채팅 메시지", importance: AndroidImportance.HIGH,
    });
  },
  permission: Notifications.getPermissionsAsync,
  requestPermission: Notifications.requestPermissionsAsync,
  expoToken: async nativeToken => {
    // listener의 token은 FCM/APNs 주소다. Expo 토큰으로 변환한 결과만 등록한다.
    const options: Notifications.ExpoPushTokenOptions = { projectId: runtime.projectId! };
    if (nativeToken) options.devicePushToken = nativeToken as Notifications.DevicePushToken;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        Notifications.getExpoPushTokenAsync(options),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("PUSH_TOKEN_TIMEOUT")), 12_000); }),
      ]);
      return result.data;
    } finally { if (timer) clearTimeout(timer); }
  },
});
