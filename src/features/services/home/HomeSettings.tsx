import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { createThemedStyles } from "@/ui/ThemeProvider";
import { Mascot } from "@/ui/Mascot";
import { useHome } from "./HomeProvider";

/** 로그인한 계정의 홈 구성을 선택한다. 선택한 화면은 이 기기의 서비스 탭에 바로 적용된다. */
export function HomeSettings() {
  const styles = useStyles();
  const { t } = useAppLanguage();
  const { layout, order, mascot, save, failed } = useHome();
  const title = t("홈 화면", "ホーム画面");
  const options = [
    { value: "resume", name: t("이어하기 중심", "続きから"), description: t("오늘의 학습과 최근 서비스", "今日の学習・最近のサービス") },
    { value: "translate", name: t("번역 중심", "翻訳を優先"), description: t("사진과 음성 번역을 먼저", "写真翻訳・音声翻訳を先頭に") },
  ] as const;

  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={styles.options}>
      {options.map(item => {
        const selected = item.value === layout;
        return <Pressable key={item.value} accessibilityRole="radio" aria-checked={selected}
          onPress={() => save({ order, mascot, layout: item.value })} style={[styles.option, selected && styles.selected]}>
          <View style={styles.copy}>
            <Text style={styles.label}>{item.name}</Text>
            <Text style={styles.caption}>{item.description}</Text>
          </View>
          <View style={[styles.radio, selected && styles.checked]} />
        </Pressable>;
      })}
    </View>
    <Text style={styles.title}>{t("고양이 스타일", "猫のスタイル")}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={t("고양이 스타일", "猫のスタイル")} style={styles.choices}>
      {(["white", "ink"] as const).map(value => (
        <Pressable key={value} accessibilityRole="radio" aria-checked={value === mascot}
          onPress={() => save({ order, layout, mascot: value })}
          style={[styles.choice, value === mascot && styles.selected]}>
          <View style={styles.cat}><Mascot scene="settings" variant={value} /></View>
          <Text style={styles.label}>{value === "white" ? t("흰색", "白") : t("투명", "透明")}</Text>
        </Pressable>
      ))}
    </View>
    {failed && <Text accessibilityRole="alert" style={styles.error}>
      {t("이 기기의 설정을 확인할 수 없어요. 다시 선택해 주세요.", "設定を確認できません。もう一度選択してください。")}
    </Text>}
  </View>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  card: { marginTop: 14, padding: 17, gap: 12, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  title: { color: colors.ink, fontSize: 17, lineHeight: 25, fontWeight: "700" },
  choices: { flexDirection: "row", gap: 10 },
  choice: { flex: 1, borderRadius: 16, borderWidth: 1, borderColor: colors.line, alignItems: "center", padding: 8 },
  cat: { width: "100%", maxWidth: 72, aspectRatio: 1 },
  options: { gap: 8 },
  option: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: colors.line, borderRadius: 15, padding: 12 },
  selected: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  copy: { flex: 1, gap: 3 },
  label: { color: colors.ink, fontWeight: "700", fontSize: 15 },
  caption: { color: colors.muted, fontSize: 13, lineHeight: 20 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: colors.faint },
  checked: { borderColor: colors.blue, borderWidth: 6 },
  error: { color: colors.danger },
}));
