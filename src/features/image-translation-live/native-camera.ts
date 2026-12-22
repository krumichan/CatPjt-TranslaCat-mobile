import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import { Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";

import type { LiveObservation } from "./frame-policy";

/** 권한 안내 또는 설정 이동을 정하기 위한 iOS 카메라 권한. */
export type LiveCameraPermission = "undetermined" | "granted" | "denied";

/** 실제 센서 개방·중단·전력 제한 여부와 현재 표시 세대. */
export type LiveCameraStatus = {
  epoch: number;
  state: "ready" | "limited" | "paused" | "heat" | "unavailable" | "unsupportedLanguage" | "failed";
};

type LiveCameraModule = {
  isAvailable(): boolean;
  permissionStatus(): LiveCameraPermission;
  requestPermission(): Promise<LiveCameraPermission>;
};

type LiveCameraViewProps = ViewProps & {
  active: boolean;
  language: string;
  onObservation: (event: NativeSyntheticEvent<LiveObservation>) => void;
  onCameraStatus: (event: NativeSyntheticEvent<LiveCameraStatus>) => void;
};

const moduleName = "TranslaCatCameraLive";
const camera = Platform.OS === "ios" ? requireOptionalNativeModule<LiveCameraModule>(moduleName) : null;

/** 후면 카메라와 네이티브 OCR을 갖춘 설치에서만 미리보기를 연다. */
export function isLiveCameraAvailable(): boolean {
  return camera?.isAvailable() === true;
}

/** 시스템에 새 권한을 요청하지 않고 현재 권한을 확인한다. */
export function liveCameraPermission(): LiveCameraPermission {
  return camera?.permissionStatus() ?? "denied";
}

/** 사용자가 미리보기를 시작한 경우에만 카메라 권한을 요청한다. */
export function requestLiveCameraPermission(): Promise<LiveCameraPermission> {
  return camera?.requestPermission() ?? Promise.resolve("denied");
}

/** 설치에 연결된 후면 카메라 표시 컴포넌트. */
export const LiveCameraView: ComponentType<LiveCameraViewProps> | null =
  camera ? requireNativeView<LiveCameraViewProps>(moduleName) : null;
