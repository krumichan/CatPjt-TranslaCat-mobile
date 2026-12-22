import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { serviceArt } from "@/ui/ServiceArt";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";
import { useHome } from "./HomeProvider";
import { servicePaths, swapShortcuts, visibleServices, type ServiceId } from "./model";
import { useHomePractice } from "./useHomePractice";

const icons = {
  photo: require("../../../../assets/services/tc-camera.png"),
  voice: require("../../../../assets/services/tc-voice.png"),
  words: require("../../../../assets/services/tc-words.png"),
  learning: require("../../../../assets/services/tc-lesson.png"),
  novels: require("../../../../assets/services/tc-book.png"),
  ledger: require("../../../../assets/services/tc-money.png"),
  chat: require("../../../../assets/services/tc-chat.png"),
  listening: require("../../../../assets/services/tc-headset.png"),
  support: require("../../../../assets/services/tc-headset.png"),
};

const iconBackground: Record<ServiceId, string> = {
  photo: "#E3EBFF", voice: "#DDF7F1", words: "#FFF0D5", learning: "#FFE3EC",
  novels: "#E9E8FF", ledger: "#D9F6EC", chat: "#E2EDFF", listening: "#E2EDFF", support: "#F1E9FF",
};

// 현재 언어의 서비스 이름을 바로가기와 최근 기록에서 동일하게 쓴다.
function useNames(): Record<ServiceId, string> {
  const { t } = useAppLanguage();
  return {
    photo: t("사진 번역", "写真翻訳"), voice: t("음성 번역", "音声翻訳"),
    words: t("단어장", "単語帳"), learning: t("언어학습", "言語学習"),
    novels: t("소설", "小説"), ledger: t("가계부", "家計簿"),
    chat: t("채팅", "チャット"), listening: t("일본어 듣기", "リスニング"), support: t("문의함", "サポート"),
  };
}

// 실제 미완료 학습이 없는 계정은 최근 연 서비스 또는 첫 사진 번역으로 진입한다.
function ResumeCard({ recent }: { recent?: ServiceId }) {
  const { t } = useAppLanguage();
  const router = useRouter();
  const styles = useStyles();
  const names = useNames();
  const practice = useHomePractice(true);
  const service = practice?.domain === "LISTENING" ? "listening" : practice ? "learning" : recent ?? "photo";
  const wide = ["listening", "novels", "ledger"].includes(service);
  const night = service === "novels";
  const label = practice
    ? practice.domain === "LISTENING" ? t("듣기 연습", "聞き取り練習")
      : practice.domain === "READING" ? t("읽기 연습", "読解練習") : t("어휘 연습", "語彙練習")
    : names[service];

  // 학습 ID나 원문은 URL에 포함하지 않고 연습 화면에서 오늘의 미완료 모드를 다시 확인한다.
  function open() {
    if (!practice) return router.navigate(servicePaths[service]);
    if (practice.domain === "LISTENING") {
      return router.push({ pathname: "/learning/listening", params: { resume: "active" } });
    }
    router.push({ pathname: "/learning/practice", params: {
      domain: practice.domain, resume: practice.mode,
      ...(practice.mode === "CONTEXT_INFERENCE" ? { focus: "context" } : {}),
    } });
  }

  return <Pressable accessibilityRole="button" onPress={open}
    style={({ pressed }) => [styles.hero, night && styles.night, pressed && styles.pressed]}>
    <Image accessible={false} source={service === "photo" ? serviceArt.listening : serviceArt[service]}
      style={[styles.scene, (wide || service === "photo") && styles.wide]} resizeMode="contain" />
    <View style={styles.copy}>
      <Text style={[styles.caption, night && styles.bright]}>{practice ? t("오늘의 학습", "今日の学習")
        : recent ? t("최근 사용", "最近使ったサービス") : t("처음 시작하기", "はじめよう")}</Text>
      <Text style={[styles.title, night && styles.bright]}>{label}</Text>
      {practice && <Text style={styles.progress}>{practice.questionCount
        ? t((practice.questionCount - practice.answeredCount) + "문제 남음", "残り" + (practice.questionCount - practice.answeredCount) + "問")
        : t("진행 중", "進行中")}</Text>}
      <View style={styles.cta}><Text style={styles.ctaLabel}>{practice ? t("이어서 풀기", "続きから")
        : recent ? t("다시 열기", "もう一度開く") : t("시작하기", "はじめる")} ›</Text></View>
    </View>
  </Pressable>;
}

// 번역 중심 홈에서는 촬영과 음성 권한을 미리 요청하지 않고 해당 화면을 열기만 한다.
function TranslationCards() {
  const styles = useStyles();
  const router = useRouter();
  const names = useNames();
  return <View style={styles.row}>
    {(["photo", "voice"] as const).map(id =>
      <Pressable key={id} accessibilityRole="button" onPress={() => router.navigate(servicePaths[id])}
        style={({ pressed }) => [styles.translation, pressed && styles.pressed]}>
        <Text style={styles.translationLabel}>{names[id]} ›</Text>
        <Image accessible={false} style={styles.translationArt} source={serviceArt[id]} resizeMode="contain" />
      </Pressable>)}
  </View>;
}

/** 이번 세션에서 접근 가능한 서비스만 보여 준다. 편집 중 두 메뉴를 차례로 선택하면 순서를 바꾼다. */
export function HomeContent({ novels, listening }: { novels: boolean; listening: boolean }) {
  const { layout, order, save, recent, failed } = useHome();
  const { t } = useAppLanguage();
  const { width, fontScale } = useWindowDimensions();
  const { mode } = useAppTheme();
  const styles = useStyles();
  const names = useNames();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [first, setFirst] = useState<ServiceId | null>(null);
  const entries = visibleServices(order, novels, listening);
  const history = visibleServices(recent, novels, listening);
  const columns = Math.max(1, Math.min(4, Math.floor((Math.min(680, width) - 40) / (77 * fontScale))));

  // 편집 도중 권한이 사라진 메뉴는 교환 대상에서도 제외한다.
  function activate(id: ServiceId) {
    if (!editing) return router.navigate(servicePaths[id]);
    if (!first || !entries.includes(first)) return setFirst(id);
    if (first !== id) save({ layout, order: swapShortcuts(order, first, id) });
    setFirst(null);
  }

  return <>
    {layout === "translate" ? <TranslationCards /> : <ResumeCard recent={history[0]} />}
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.section}>{t("바로가기", "ショートカット")}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: editing }}
        onPress={() => { setEditing(!editing); setFirst(null); }} style={styles.edit}>
        <Text style={styles.caption}>{editing ? t("완료", "完了") : t("순서 편집", "並べ替え")}</Text>
      </Pressable>
    </View>
    {editing && <Text accessibilityLiveRegion="polite" style={styles.helper}>
      {first && entries.includes(first)
        ? t("위치를 바꿀 두 번째 메뉴를 고르세요.", "入れ替える相手を選んでください。")
        : t("위치를 바꿀 두 메뉴를 차례로 눌러주세요.", "入れ替える項目を順に2つ選んでください。")}
    </Text>}
    {failed && <Text accessibilityRole="alert" style={styles.helper}>
      {t("홈 설정을 저장하지 못했어요.", "ホームの設定を保存できませんでした。")}
    </Text>}
    <View style={styles.grid}>
      {entries.map(id => <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: first === id }}
        style={({ pressed }) => [styles.tile, { width: `${100 / columns}%` as const }, pressed && styles.pressed]}
        onPress={() => activate(id)}>
        <View style={[styles.icon, (mode === "light" || id === "chat" || id === "support" || id === "listening")
            && { backgroundColor: iconBackground[id] }, first === id && styles.selected]}>
          <Image accessible={false} source={icons[id]} style={styles.iconImage} />
        </View>
        <Text style={styles.label}>{names[id]}</Text>
      </Pressable>)}
    </View>
    {!!history.length && !editing && <>
      <Text accessibilityRole="header" style={[styles.section, styles.recent]}>{t("최근 사용", "最近使ったサービス")}</Text>
      <View style={styles.list}>
        {history.slice(0, 3).map(id => <Pressable key={id} accessibilityRole="button"
          onPress={() => router.navigate(servicePaths[id])} style={styles.item}>
          <Image accessible={false} source={icons[id]} style={styles.small} />
          <Text style={styles.itemLabel}>{names[id]}</Text>
          <Text style={styles.arrow} accessible={false}>›</Text>
        </Pressable>)}
      </View>
    </>}
  </>;
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  bright: { color: "#FFFFFF" },
  night: { backgroundColor: "#1C2252" },
  hero: { minHeight: 178, borderRadius: 25, backgroundColor: colors.blueSoft, overflow: "hidden", justifyContent: "center" },
  scene: { width: "45%", maxWidth: 215, aspectRatio: 180 / 148, position: "absolute", bottom: 0, right: 0 },
  wide: { width: "70%", maxWidth: 309, aspectRatio: 360 / 204 },
  copy: { width: "57%", gap: 7, paddingLeft: 18, paddingVertical: 21, alignItems: "flex-start" },
  caption: { fontSize: 13, lineHeight: 19, color: colors.blueDark, fontWeight: "700" },
  title: { color: colors.ink, fontSize: 23, lineHeight: 31, letterSpacing: -0.7, fontWeight: "800" },
  progress: { color: colors.muted, fontWeight: "600", fontSize: 14 },
  cta: { marginTop: 7, minHeight: 44, backgroundColor: colors.blue, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 23, justifyContent: "center" },
  ctaLabel: { fontSize: 14, lineHeight: 20, color: colors.onAccent, fontWeight: "700" },
  row: { flexDirection: "row", gap: 12 },
  translation: { flex: 1, borderRadius: 22, backgroundColor: colors.blueSoft, overflow: "hidden", justifyContent: "space-between" },
  translationLabel: { fontSize: 17, lineHeight: 24, color: colors.ink, fontWeight: "800", margin: 14 },
  translationArt: { width: "90%", maxWidth: 183, alignSelf: "flex-end", aspectRatio: 180 / 148 },
  heading: { marginTop: 16, flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" },
  edit: { minHeight: 44, justifyContent: "center", paddingHorizontal: 5 },
  section: { color: colors.ink, fontWeight: "800", fontSize: 18, lineHeight: 25 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 16, marginTop: 10 },
  tile: { alignItems: "center", gap: 7, paddingHorizontal: 1 },
  icon: { backgroundColor: colors.surface, width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "transparent" },
  iconImage: { width: 34, height: 34 },
  selected: { borderWidth: 3, borderColor: colors.blue },
  helper: { color: colors.muted, lineHeight: 20, fontSize: 13 },
  label: { color: colors.ink, fontSize: 13, lineHeight: 19, fontWeight: "600", textAlign: "center" },
  pressed: { opacity: 0.74 },
  recent: { marginTop: 24, marginBottom: 10 },
  list: { backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 14 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 55, paddingVertical: 10 },
  small: { width: 25, height: 25 },
  itemLabel: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: "600" },
  arrow: { color: colors.muted, fontSize: 24 },
}));
