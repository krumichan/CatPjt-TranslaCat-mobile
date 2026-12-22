import { Image, StyleSheet, Text, View } from "react-native";

import { createThemedStyles } from "./ThemeProvider";

// 시안의 서비스 삽화는 앱 번들에 넣는다. 기존 로고는 Brand에서 계속 제공한다.
export const serviceArt = {
  photo: require("../../assets/services/tm-photo.png"),
  voice: require("../../assets/services/tm-sound.png"),
  words: require("../../assets/services/tm-cards.png"),
  learning: require("../../assets/services/tm-guide.png"),
  chat: require("../../assets/services/tm-pals.png"),
  support: require("../../assets/services/tm-help.png"),
  settings: require("../../assets/services/tm-user.png"),
  welcome: require("../../assets/services/tm-hello.png"),
  listening: require("../../assets/services/station.png"),
  ledger: require("../../assets/services/t-market.png"),
  novels: require("../../assets/services/t-night.png"),
} as const;
export type ServiceScene = keyof typeof serviceArt;

/** 제목과 동작을 가리지 않도록 삽화를 오른쪽에 고정한다. 글자를 확대하면 텍스트 영역만 세로로 늘어난다. */
export function ServiceHeading({ scene, title, description }: {
  scene: ServiceScene;
  title: string;
  description?: string;
}) {
  const styles = useStyles();
  const night = scene === "novels";
  const wide = night || scene === "ledger" || scene === "listening";

  return <View style={[styles.panel, night && styles.night]}>
    <Image accessible={false} source={serviceArt[scene]} resizeMode="contain"
      style={[styles.art, wide && styles.wide]} />
    <View style={styles.copy}>
      <Text accessibilityRole="header" style={[styles.title, night && styles.bright]}>{title}</Text>
      {!!description && <Text style={[styles.description, night && styles.bright]}>{description}</Text>}
    </View>
  </View>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  panel: {
    overflow: "hidden", minHeight: 112, backgroundColor: colors.blueSoft,
    borderRadius: 22, justifyContent: "center", marginBottom: 16,
  },
  // 소설 삽화 왼쪽은 불투명한 밤하늘이라 밝은 본문과 같은 계열의 바탕을 함께 쓴다.
  night: { backgroundColor: "#1C2252" },
  bright: { color: "#FFFFFF" },
  art: { position: "absolute", width: "39%", maxWidth: 161, aspectRatio: 180 / 148, right: 0, bottom: 0 },
  wide: { width: "65%", maxWidth: 202, aspectRatio: 360 / 204 },
  copy: { width: "63%", padding: 16, gap: 6 },
  title: { fontSize: 23, lineHeight: 31, fontWeight: "800", color: colors.ink, letterSpacing: -0.7 },
  description: { fontSize: 14, lineHeight: 21, color: colors.muted },
}));
