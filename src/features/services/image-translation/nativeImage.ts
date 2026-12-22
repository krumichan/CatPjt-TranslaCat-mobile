import { requireOptionalNativeModule } from "expo";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Picker from "expo-image-picker";
import { Platform } from "react-native";

import type { ImageArea, ImageLanguage, ImageSource, OcrImage } from "./contracts";
import { fullImage, pixelRoundedArea } from "./imageGeometry";

type LocalImage = { uri: string; width: number; height: number };
export type SharedImageNotice = { id: string; receivedAt: number };
type ImageNative = {
  prepare(uri: string, area: ImageArea): Promise<LocalImage>;
  recognize?: (uri: string, language: ImageLanguage, imageId: string) => Promise<OcrImage | null>;
  takeSharedImage?: (id: string) => Promise<string | null>;
  listSharedImages?: () => Promise<SharedImageNotice[]>;
  openSharedImage?: (id: string) => Promise<LocalImage | null>;
  pruneSharedImages?: () => Promise<void>;
};

export type TranslationPhoto = LocalImage & { id: string; sourceKind: ImageSource; prepared: boolean };
export type OcrCrop = LocalImage & { area: ImageArea; owned: boolean };

const adapter = Platform.OS === "web" ? null : requireOptionalNativeModule<ImageNative>("CameraImage");
export const canRecognizeLocalImage = typeof adapter?.recognize === "function";
export const canImportSharedImage = typeof adapter?.takeSharedImage === "function";

/** 촬영 권한을 선택 시점에 얻고, 이미지 한 장을 앱 캐시의 방향 보정 사본으로 준비한다. */
export async function chooseImage(sourceKind: "CAMERA_CAPTURE" | "SCREENSHOT_PICKER"): Promise<TranslationPhoto | null> {
  if (Platform.OS === "web") throw new Error("NATIVE_IMAGE_UNAVAILABLE");

  // 사진 선택에는 별도 앨범 접근을 요청하지 않는다.
  const camera = sourceKind === "CAMERA_CAPTURE";
  if (camera) {
    const permission = await Picker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error(permission.canAskAgain ? "CAMERA_DENIED" : "CAMERA_SETTINGS");
  }
  const options: Picker.ImagePickerOptions = {
    mediaTypes: ["images"], allowsMultipleSelection: false, exif: false, base64: false, quality: 1,
  };
  const result = camera ? await Picker.launchCameraAsync(options) : await Picker.launchImageLibraryAsync(options);
  if (result.canceled) return null;

  // 원본 URI는 기기 내부에서만 읽고, 업로드는 네이티브 재인코딩을 거친 이미지로만 수행한다.
  const asset = result.assets[0];
  if (!asset || !/^(file|content):\/\//.test(asset.uri) || ![asset.width, asset.height].every(size => size > 0)) {
    throw new Error("INVALID_IMAGE");
  }

  const id = randomUUID();
  if (!adapter) return { uri: asset.uri, width: asset.width, height: asset.height, id, sourceKind, prepared: false };

  try {
    const prepared = await adapter.prepare(asset.uri, fullImage);
    return { ...prepared, id, sourceKind, prepared: true };
  } finally {
    removePickerCopy(asset.uri);
  }
}

/** 사용자 확인 후에만 공유 사본을 한 번 소비하고 방향 보정된 새 임시 파일로 옮긴다. */
export async function chooseSharedImage(id: string): Promise<TranslationPhoto> {
  if (adapter?.openSharedImage) {
    const prepared = await adapter.openSharedImage(id);
    if (!prepared) throw new Error("SHARED_IMAGE_EXPIRED");
    return { ...prepared, id: randomUUID(), sourceKind: "SCREENSHOT_SHARE", prepared: true };
  }

  const uri = await adapter?.takeSharedImage?.(id);
  if (!adapter || !uri) throw new Error("SHARED_IMAGE_EXPIRED");

  // 원본 메타데이터가 포함된 공유 사본은 새 픽셀 파일을 만든 뒤 제거한다.
  try {
    const prepared = await adapter.prepare(uri, fullImage);
    return { ...prepared, id: randomUUID(), sourceKind: "SCREENSHOT_SHARE", prepared: true };
  } finally {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch { /* 남은 캐시는 만료 기준으로 정리된다. */ }
  }
}

/** iOS 공유 보관함에서 확인할 수 있는 임시 항목 ID와 시각만 읽는다. */
export async function listSharedImages(): Promise<SharedImageNotice[]> {
  return adapter?.listSharedImages?.() ?? [];
}

/** 화면의 선택 영역을 보정된 이미지에 적용해 메타데이터가 없는 단일 JPEG를 준비한다. */
export async function prepareOcrCrop(photo: TranslationPhoto, area: ImageArea): Promise<OcrCrop> {
  if (!adapter || !photo.prepared) throw new Error("NATIVE_IMAGE_UNAVAILABLE");
  if (area.every((value, index) => value === fullImage[index])) {
    return { uri: photo.uri, width: photo.width, height: photo.height, area: fullImage, owned: false };
  }

  // 화면 합성에서 사용할 실제 반올림된 crop과 파일을 함께 보관한다.
  const rounded = pixelRoundedArea(area, photo.width, photo.height);
  const crop = await adapter.prepare(photo.uri, rounded);
  return { ...crop, area: rounded, owned: true };
}

/** Vision은 이미지를 기기 밖으로 보내지 않고, 미지원 OS 또는 언어에서 null을 반환한다. */
export async function recognizeLocally(crop: OcrCrop, sourceLanguage: ImageLanguage, imageId: string) {
  return adapter?.recognize?.(crop.uri, sourceLanguage, imageId) ?? null;
}

/** 준비된 선택 영역 JPEG를 OCR 요청의 multipart로 만든다. 앱이 고른 이미지 ID와 원문 언어를 함께 넣고 업로드 파일명은 고정한다. */
export function ocrForm(crop: OcrCrop, sourceLanguage: ImageLanguage, imageId: string) {
  const form = new FormData();
  form.append("image", { uri: crop.uri, type: "image/jpeg", name: "translation-crop.jpg" } as unknown as Blob);
  form.append("imageId", imageId);
  form.append("sourceLanguage", sourceLanguage);
  return form;
}

/** 앱에서 생성한 사본만 정리한다. */
export function releasePreparedImage(image: Pick<LocalImage, "uri"> | null | undefined) {
  if (!image || !image.uri.startsWith(Paths.cache.uri)) return;

  try {
    const file = new File(image.uri);
    if (file.exists && /^camera-image-[a-f0-9-]+\.jpg$/i.test(file.name)) file.delete();
  } catch { /* 기기에서 이미 정리한 사본은 무시한다. */ }
}

/** OS 선택기가 앱 캐시에 만든 사본만 삭제한다. 파일 URI가 해당 폴더 밖에 있거나 이미 사라졌으면 종료한다. */
function removePickerCopy(uri: string) {
  const cache = Paths.cache.uri.replace(/\/$/, "") + "/ImagePicker/";
  if (!uri.startsWith(cache)) return;

  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch { /* 기기에서 이미 정리한 사본은 무시한다. */ }
}

/** 현재 선택을 닫고, 네이티브 모듈 없는 기기의 선택기 캐시도 가능한 경우 반납한다. */
export function releasePhoto(photo: TranslationPhoto | null | undefined) {
  if (!photo) return;
  if (photo.prepared) releasePreparedImage(photo);
  else removePickerCopy(photo.uri);
}

/** 네이티브 공유 임시함을 정리하고, 강제 종료 이후 남은 앱 전용 이미지 중 한 시간 넘은 파일을 찾아 삭제한다. */
export function pruneImages(now = Date.now()) {
  if (!adapter) return;

  void adapter.pruneSharedImages?.().catch(() => { /* 이미 정리된 캐시도 허용한다. */ });
  try {
    // 먼저 나이와 파일 여부를 좁힌다. 실제 삭제 시에는 앱이 만든 이름인지 다시 확인한다.
    for (const entry of Paths.cache.list()) {
      if (entry instanceof File && entry.modificationTime !== null && now - entry.modificationTime > 3_600_000) {
        releasePreparedImage(entry);
      }
    }
  } catch { /* OS가 임시 캐시를 제거해도 새 선택은 가능하다. */ }
}
