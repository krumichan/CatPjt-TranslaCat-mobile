import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";

import { createThemedStyles, useAppTheme } from "./ThemeProvider";

const wordmark = require("../../assets/brand/translacat-wordmark-light.png");
const catIcon = require("../../assets/brand/translacat-icon.png");

/** 요청 너비에서 기존 로고를 표시한다. 실제 배치 폭을 사용해 투명 여백과 다크 모드의 문자 영역을 계산한다. */
export function BrandWordmark({ width = 176 }: { width?: number }) {
  const styles = useStyles();
  const { mode } = useAppTheme();
  const [frameWidth, setFrameWidth] = useState(width);

  // 부모가 좁아져 로고 영역이 줄어도 측정한 너비로 동일한 웹 크롭 비율을 유지한다.
  // 이미지 높이를 명시해 웹이 PNG의 원본 높이 725px을 선택하지 않게 한다.
  const imageWidth = frameWidth * 1.05;
  const imageHeight = imageWidth * 725 / 2168;
  const left = -frameWidth * 0.02;
  const imageStyle = { width: imageWidth, height: imageHeight, left, top: -(frameWidth / 4.5) * 0.18 };
  // 웹의 clipPath inset(0 44.7% 0 0)과 같은 위치에서 앞 글자만 밝힌다.
  const lightTextWidth = imageWidth * 0.553 + left;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="TranslaCat"
      style={[styles.wordmarkFrame, { width }]}
      onLayout={({ nativeEvent }) => setFrameWidth(nativeEvent.layout.width)}
    >
      {/* 웹 BrandWordmark와 같은 원본·표시 비율로 투명 여백만 잘라낸다. */}
      <Image
        source={wordmark}
        resizeMode="contain"
        accessible={false}
        style={[styles.wordmark, imageStyle]}
      />
      {mode === "dark" && (
        <View pointerEvents="none" style={[styles.wordmarkClip, { width: lightTextWidth }]}>
          <Image source={wordmark} resizeMode="contain" accessible={false}
            style={[styles.wordmark, imageStyle, styles.wordmarkLightText]} />
        </View>
      )}
    </View>
  );
}

/** 아이콘용 고양이 마크를 요청 크기로 그린다. 내부 이미지 대신 바깥 컨테이너가 접근성 이름을 제공한다. */
export function BrandMark({ small = false }: { small?: boolean }) {
  const styles = useStyles();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="TranslaCat 고양이"
      style={[styles.mark, small && styles.smallMark]}
    >
      <Image source={catIcon} resizeMode="contain" accessible={false} style={styles.cat} />
    </View>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  wordmarkFrame: { aspectRatio: 9 / 2, maxWidth: "100%", overflow: "hidden", flexShrink: 1 },
  wordmarkClip: { position: "absolute", top: 0, bottom: 0, left: 0, overflow: "hidden" },
  wordmarkLightText: { tintColor: "#FFFFFF" },
  wordmark: { position: "absolute" },
  mark: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.blueSoft, overflow: "hidden" },
  smallMark: { width: 40, height: 40, borderRadius: 20 },
  cat: { width: "100%", height: "100%" },
}));
