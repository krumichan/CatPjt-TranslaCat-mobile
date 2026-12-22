import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

import { profileImageUrl } from "@/domain/chat/profile-image-url";

import { createThemedStyles } from "./ThemeProvider";

/** 기기 미리보기나 허용된 원격 프로필 사진을 표시한다. 이미지가 없거나 실패하면 이름의 첫 문자를 그린다. */
export function ProfileAvatar({ name, imageUrl, localUri, size = 44 }: {
  name: string; imageUrl?: string | null; localUri?: string | null; size?: number;
}) {
  const styles = useStyles();
  // 유효한 로컬 사진을 우선한다. 원격 사진이 바뀌면 이전 주소의 로드 실패를 새 주소에 적용하지 않는다.
  const remote = profileImageUrl(imageUrl);
  const uri = localUri && /^(file|content):\/\//.test(localUri) ? localUri : remote;
  const [failed, setFailed] = useState<string | null>(null);
  const dimensions = { width: size, height: size, borderRadius: Math.round(size * 0.32) };

  return <View style={[styles.avatar, dimensions]} accessible={false}>
    {uri && uri !== failed ? (
      <Image source={{ uri }} style={dimensions} resizeMode="cover" onError={() => setFailed(uri)} />
    ) : <Text style={[styles.initial, { fontSize: Math.round(size * 0.42) }]}>{Array.from(name)[0] || "참"}</Text>}
  </View>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  avatar: { flexShrink: 0, overflow: "hidden", backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center" },
  initial: { color: colors.blueDark, fontWeight: "700" },
}));
