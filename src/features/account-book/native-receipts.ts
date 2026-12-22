import * as ImagePicker from "expo-image-picker";
import * as Crypto from "expo-crypto";
import { File } from "expo-file-system";
import { selectedProfileImage, type SelectedProfileImage } from "../open-profile/image-selection";

export type ReceiptPhoto = SelectedProfileImage & { id: string; name: string };

/** 기기에서 촬영하거나 사용자가 선택한 영수증 사진을 반환한다. 취소는 빈 목록이며 권한·파일 오류는 호출자에게 전달한다. */
export async function pickReceipts(camera = false): Promise<ReceiptPhoto[]> {
  if (camera) {
    // 촬영을 선택한 때에만 카메라 접근을 요청한다. 마이크·전체 사진 접근은 요구하지 않는다.
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error("촬영하려면 설정에서 카메라 접근을 허용해 주세요. 사진 선택도 사용할 수 있어요.");
  }

  // 촬영과 사진 선택의 파일 수를 나누고 분석에서 사용하지 않는 EXIF와 인코딩 결과를 읽지 않는다.
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"], quality: 0.7, exif: false, base64: false,
    allowsMultipleSelection: !camera, selectionLimit: 10, allowsEditing: false
  };
  const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return [];
  // 원본 앨범명·EXIF 대신 무작위 작업 이름과 선택한 로컬 사본만 전송한다.
  return result.assets.map(asset => {
    const file = new File(asset.uri);
    const image = selectedProfileImage({ uri: asset.uri, mimeType: asset.mimeType ?? file.type, size: file.size, width: asset.width, height: asset.height });
    const id = Crypto.randomUUID();
    const name = `receipt-${id}.${image.mimeType === "image/jpeg" ? "jpg" : image.mimeType === "image/png" ? "png" : "webp"}`;
    return { ...image, id, name, fileName: name };
  });
}

/** 확인된 사진의 URI와 분석 방식으로 서버가 받는 multipart 본문을 만든다. */
export function receiptForm(photo: ReceiptPhoto, mode: string) {
  const form = new FormData();
  form.append("file", { uri: photo.uri, type: photo.mimeType, name: photo.name } as unknown as Blob);
  form.append("analysisMode", mode);
  return form;
}
