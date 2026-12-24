import { Image, StyleSheet, Text, View } from "react-native";

import { Mascot } from "./Mascot";
import { hasCat } from "./mascotAssets";
import { createThemedStyles, useAppTheme } from "./ThemeProvider";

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
  const { mode } = useAppTheme();
  if (hasCat(scene)) {
    return <View style={[styles.panel, { backgroundColor: mode === "dark" ? "#17445A" : "#E3F5F6" }]}>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {!!description && <Text style={styles.description}>{description}</Text>}
      </View>
      <View style={styles.cat}><Mascot scene={scene} interactive /></View>
    </View>;
  }

  const wide = scene === "listening";

  return <View style={styles.panel}>
    {/* 원본 PNG 크기가 레이아웃에 끼어들지 않도록 표시 영역을 먼저 정하고 그 안에 그림을 맞춘다. */}
    <View pointerEvents="none" style={[styles.art, wide && styles.wide]}>
      <Image accessible={false} source={serviceArt[scene]} resizeMode="contain" style={styles.image} />
    </View>
    <View style={styles.copy}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {!!description && <Text style={styles.description}>{description}</Text>}
    </View>
  </View>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  cat: { position: "absolute", width: "33%", maxWidth: 110, right: "3%", aspectRatio: 1 },
  panel: {
    overflow: "hidden", minHeight: 112, backgroundColor: colors.blueSoft,
    borderRadius: 22, justifyContent: "center", marginBottom: 16,
  },
  art: { position: "absolute", height: 112, width: "39%", maxWidth: 136, right: 0, bottom: 0 },
  image: { width: "100%", height: "100%" },
  wide: { width: "65%", maxWidth: 198 },
  copy: { width: "63%", padding: 16, gap: 6 },
  title: { fontSize: 23, lineHeight: 31, fontWeight: "800", color: colors.ink, letterSpacing: -0.7 },
  description: { fontSize: 14, lineHeight: 21, color: colors.muted },
}));
