import { useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { createThemedStyles } from "@/ui/ThemeProvider";
import type { ImageArea, ImagePoint } from "./contracts";
import { imageFrame, toImagePoint } from "./imageGeometry";
import type { TranslationPhoto } from "./nativeImage";

/** 보정된 이미지와 선택을 같은 contain 변환으로 그린다. */
export function ImageRegion({ photo, area, highlight, first, disabled, choose }: {
  photo: TranslationPhoto; area: ImageArea; highlight: ImageArea | null; first: ImagePoint | null;
  disabled: boolean; choose: (point: ImagePoint) => void;
}) {
  const { t } = useAppLanguage();
  const styles = useStyles();
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const frame = imageFrame(layout.width, layout.height, photo.width, photo.height);

  // 이미지 바깥의 여백은 영역 선택에 포함하지 않는다.
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("번역 범위 선택, 대각선 두 모서리", "翻訳範囲を選択、対角の二点")}
      disabled={disabled}
      onLayout={event => setLayout(event.nativeEvent.layout)}
      style={styles.imageFrame}
      onPress={event => {
        const { locationX, locationY } = event.nativeEvent;
        const point = toImagePoint(locationX, locationY, frame);
        if (point) choose(point);
      }}
    >
      <Image pointerEvents="none" source={{ uri: photo.uri }} style={styles.image} resizeMode="contain" />
      {frame.width > 0 && <View pointerEvents="none" style={[styles.area, areaStyle(area, frame)]} />}
      {frame.width > 0 && highlight && <View pointerEvents="none" style={[styles.highlight, areaStyle(highlight, frame)]} />}
      {frame.width > 0 && first && (
        <View pointerEvents="none" style={[
          styles.point,
          { left: frame.left + first[0] * frame.width - 4, top: frame.top + first[1] * frame.height - 4 },
        ]} />
      )}
    </Pressable>
  );
}

// 원본에 정규화된 사각형을 현재 화면 좌표로 변환한다.
function areaStyle(area: ImageArea, frame: ReturnType<typeof imageFrame>) {
  return {
    left: frame.left + area[0] * frame.width,
    top: frame.top + area[1] * frame.height,
    width: (area[2] - area[0]) * frame.width,
    height: (area[3] - area[1]) * frame.height,
  };
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  imageFrame: { height: 300, position: "relative", backgroundColor: colors.background, overflow: "hidden", borderRadius: 8 },
  image: { width: "100%", height: "100%" },
  area: { position: "absolute", borderColor: colors.blue, borderWidth: 2 },
  highlight: { position: "absolute", borderColor: colors.blue, borderWidth: 3, backgroundColor: colors.blue + "33" },
  point: { position: "absolute", backgroundColor: colors.blue, width: 8, height: 8, borderRadius: 4 },
}));
