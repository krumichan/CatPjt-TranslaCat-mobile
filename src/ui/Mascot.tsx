import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";

import { useHome } from "@/features/services/home/HomeProvider";
import { useAppLanguage } from "./AppLanguageProvider";
import { mascotAssets, type CatScene } from "./mascotAssets";
import { useAppTheme } from "./ThemeProvider";

type Props = {
  scene: CatScene;
  variant?: "white" | "ink";
  interactive?: boolean;
};

// 원본 시트의 한 칸을 정지 그림과 같은 정사각형에 표시한다. 프레임 지연은 누적하지 않는다.
function Motion({ source, still, size, finish }: { source: number; still: number; size: number; finish: () => void }) {
  const [frame, setFrame] = useState(0);
  const [loaded, setLoaded] = useState(false);

  // 디코딩 중에는 정지 그림을 유지하고 화면을 벗어나면 예약을 즉시 해제한다.
  useEffect(() => {
    if (!loaded) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const next = Math.floor((Date.now() - start) / 60);
      if (next >= 60) finish();
      else setFrame(next);
    }, 60);
    return () => clearInterval(timer);
  }, [loaded, finish]);

  return <>
    {!loaded && <Image accessible={false} source={still} style={styles.art} fadeDuration={0} />}
    <Image accessible={false} source={source} fadeDuration={0}
    onLoad={() => setLoaded(true)} onError={finish}
    style={{
      position: "absolute", width: size * 8, height: size * 8, opacity: loaded ? 1 : 0,
      left: -(frame % 8) * size, top: -Math.floor(frame / 8) * size,
    }} />
  </>;
}

/** 재생 버튼과 장식 이미지의 영역을 동일하게 유지한다. 링크 안에는 버튼을 만들지 않는다. */
export function Mascot({ scene, variant, interactive = false }: Props) {
  const { mode } = useAppTheme();
  const { mascot } = useHome();
  const { t } = useAppLanguage();
  const [size, setSize] = useState(0);
  const [playing, setPlaying] = useState(false);
  const finish = useCallback(() => setPlaying(false), []);
  const palette = (variant ?? mascot) === "ink" ? (mode === "dark" ? "ink-dark" : "ink-light") : "white";
  const [still, sheet] = mascotAssets[scene][palette];

  // 원본 픽셀 크기에 맞춰 외곽을 변경하지 않는다.
  const art = <View style={styles.frame} onLayout={event => setSize(event.nativeEvent.layout.width)}>
    {playing && size > 0
      ? <Motion key={sheet} source={sheet} size={size} still={still} finish={finish} />
      : <Image accessible={false} source={still} resizeMode="contain" fadeDuration={0} style={styles.art} />}
  </View>;
  if (!interactive) return art;

  return <Pressable accessibilityRole="button" style={styles.art}
    accessibilityLabel={playing ? t("고양이 멈추기", "猫を止める") : t("고양이 움직이기", "猫を動かす")}
    onPress={() => setPlaying(!playing)}>
    {art}
  </Pressable>;
}

const styles = StyleSheet.create({
  frame: { width: "100%", aspectRatio: 1, overflow: "hidden" },
  art: { width: "100%", height: "100%" },
});
