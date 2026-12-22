import { StyleSheet, Text, View } from "react-native";
import { createThemedStyles } from "@/ui/ThemeProvider";
import { useState } from "react";
import { useRouter } from "expo-router";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { LearningEntry, LearningSettingsAction } from "./LearningEntry";
import { useServiceQuery } from "../useServiceQuery";

type Skill = "writing" | "speaking" | "listening" | "reading";
const skills: Record<Skill, [string, string]> = {
  writing: ["쓰기", "作文"], speaking: ["말하기", "会話"], listening: ["듣기", "聞き取り"], reading: ["읽기", "読解"],
};
const activityLabels: Record<string, string> = {
  WRITING: "쓰기", SPEAKING: "말하기", LISTENING: "듣기", READING: "읽기",
  VOCABULARY: "어휘", LEVEL_TEST: "레벨 테스트", WEB_AI: "웹 AI",
};
type Period = "7d" | "30d";
type Dashboard = {
  integratedAbility: { overall: number | null };
  activityPerformance: Record<Skill, { recentScore: number | null; today: { completed: number; target: number } }>;
};
type HistoryItem = {
  activityId: string;
  source: string;
  title: string;
  learningDate: string;
  overallScore: number | null;
};

// 서버의 학습일 기준과 동일하게 현지 날짜를 유지한다.
function dateString(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

/** 계정의 초기 설정이 완료된 뒤에만 목표와 연습을 표시한다. */
export default function LearningScreen() {
  const { t } = useAppLanguage();
  return (
    <ServicePage scene="learning" title={t("언어학습", "言語学習")} description={t("오늘의 목표와 연습", "今日の目標と練習")}>
      <LearningEntry><LearningOverview /></LearningEntry>
    </ServicePage>
  );
}

// 현재 계정의 대시보드와 최근 활동을 선택 기간에 맞춰 표시한다. 학습 시작 경로는 조건을 확인한 뒤 이 화면에서 제공한다.
function LearningOverview() {
  const router = useRouter();
  const { t } = useAppLanguage();
  const styles = useGoalStyles();
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [period, setPeriod] = useState<Period>("30d");

  // 학습일은 웹과 같이 기기 현지 날짜로 계산한다. 7일에는 오늘이 포함된다.
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - (period === "7d" ? 6 : 29));
  const range = new URLSearchParams({ from: dateString(from), to: dateString(to), source: "ALL" });
  // 기기의 현지 학습일로 범위를 만든 뒤 요약과 활동 목록을 독립적으로 조회해 한 요청의 실패가 다른 영역을 가리지 않게 한다.
  const dashboard = useServiceQuery<Dashboard>(["learning", "dashboard"], "/language-learning/dashboard?" + range);
  const history = useServiceQuery<HistoryItem[]>(["learning", "history"], "/language-learning/history?period=" + period);

  return (
    <>
      <ServiceCard>
        <ServiceText heading>{t("오늘의 목표", "今日の目標")}</ServiceText>
        <RequestState pending={dashboard.isLoading} error={dashboard.error} retry={() => { void dashboard.refetch(); }} />
        {dashboard.data && (
          <>
            {(Object.keys(skills) as Skill[]).map(skill => {
              const result = dashboard.data.activityPerformance[skill];
              const { target, completed } = result.today;

              // 목표가 없는 날은 달성 표시나 달성률을 만들지 않는다.
              const reached = target > 0 && completed >= target;
              const progress = target > 0
                ? reached ? t("목표 달성", "達成") : t(`${target - completed}개 남음`, `残り${target - completed}件`)
                : t("목표 미설정", "目標未設定");

              return <View key={skill} style={styles.row}>
                <Text style={styles.skill}>{t(...skills[skill])}</Text>
                <Text style={styles.count}>{target > 0 ? `${completed} / ${target}` : completed}</Text>
                <Text style={[styles.status, reached && styles.reached]}>{progress}</Text>
                {details && <Text style={styles.score}>{t("최근 점수", "直近のスコア")} {result.recentScore ?? "–"}</Text>}
              </View>;
            })}
            <Button label={details ? t("성적 접기", "成績を閉じる") : t("성적 보기", "成績を見る")}
              expanded={details} secondary onPress={() => setDetails(!details)} />
            {details && <>
              <ServiceText>{dateString(from)} ~ {dateString(to)}</ServiceText>
              <ServiceText>{t("종합 점수", "総合スコア")} {dashboard.data.integratedAbility.overall ?? t("집계 중", "集計中")}</ServiceText>
              <Button label={period === "30d" ? t("최근 7일 보기", "直近7日間") : t("최근 30일 보기", "直近30日間")} secondary
                onPress={() => setPeriod(period === "30d" ? "7d" : "30d")} />
            </>}
          </>
        )}
      </ServiceCard>
      <ServiceCard>
        <ServiceText heading>{t("연습", "練習")}</ServiceText>
        <ServiceText>{t("쓰기 · 읽기 · 문맥 · 어휘 · 말하기", "作文・読解・文脈・語彙・会話")}</ServiceText>
        <Button expanded={practiceOpen}
          label={practiceOpen ? t("연습 목록 접기", "練習一覧を閉じる") : t("연습 목록 펼치기", "練習一覧を開く")}
          onPress={() => setPracticeOpen(open => !open)} />
        {practiceOpen && (
          <>
            <ActionRow title={t("쓰기 연습", "作文練習")}
              description={t("번역 작문, 조건 작문, 자유 작문을 연습해요.", "翻訳作文、条件付き作文、自由作文を練習します。")}
              onPress={() => router.push("/learning/writing")} />
            <ActionRow title={t("읽기 연습", "読解練習")}
              description={t("내용 이해와 문장 구조를 연습해요.", "文章の内容理解と構造を練習します。")}
              onPress={() => router.push({ pathname: "/learning/practice", params: { domain: "READING" } })} />
            <ActionRow title={t("문맥 연습", "文脈練習")}
              description={t("문장 사이의 관계와 글쓴이의 의도를 추론해요.", "文と文の関係や書き手の意図を推測します。")}
              onPress={() => router.push({ pathname: "/learning/practice", params: { domain: "READING", focus: "context" } })} />
            <ActionRow title={t("어휘 연습", "語彙練習")}
              description={t("문맥에 맞는 표현을 골라요.", "文脈に合った表現を選びます。")}
              onPress={() => router.push({ pathname: "/learning/practice", params: { domain: "VOCABULARY" } })} />
            <ActionRow title={t("말하기 연습", "会話練習")}
              description={t("낭독, 조건 말하기, 자유 대화를 연습해요.", "音読、条件付き会話、自由会話を練習します。")}
              onPress={() => router.push("/learning/speaking")} />
          </>
        )}
      </ServiceCard>
      <ActionRow title={t("듣기 연습", "聞き取り練習")} description={t("받아쓰기와 해석, 내용 이해, 요약을 연습해요.", "書き取り、翻訳、内容理解、要約を練習します。")}
        onPress={() => router.push("/learning/listening")} />
      <ActionRow title="AI 레벨 테스트" description="현재 수준을 측정하고 이전 결과를 확인해요."
        onPress={() => router.push("/learning/level")} />
      <LearningSettingsAction />
      <ActionRow title="외부 AI 학습 계획" description="계획을 준비하고 외부 AI 학습 결과를 가져와요."
        onPress={() => router.push("/learning/web-ai")} />
      <ServiceText heading>학습 이력</ServiceText>
      <RequestState pending={history.isLoading} error={history.error} retry={() => { void history.refetch(); }} />
      {history.data?.length === 0 && <ServiceText>선택한 기간에 학습 기록이 없어요.</ServiceText>}
      {history.data?.map(item => (
        <ServiceCard key={item.source + ":" + item.activityId}>
          <ServiceText heading>{item.title}</ServiceText>
          <ServiceText>{activityLabels[item.source] ?? item.source} · {item.learningDate}</ServiceText>
          {item.overallScore !== null && <ServiceText>점수 {item.overallScore}</ServiceText>}
        </ServiceCard>
      ))}
    </>
  );
}

const useGoalStyles = createThemedStyles(colors => StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  skill: { color: colors.ink, fontSize: 15, fontWeight: "600", minWidth: 64 },
  count: { color: colors.muted, fontSize: 15, fontVariant: ["tabular-nums"], marginRight: "auto" },
  status: { color: colors.blueDark, backgroundColor: colors.blueSoft, fontSize: 13, fontWeight: "600",
    borderRadius: 12, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 4 },
  reached: { color: colors.success, backgroundColor: colors.successSoft },
  score: { color: colors.muted, fontSize: 13, width: "100%" },
}));
