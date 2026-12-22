import { useState } from "react";
import { useRouter } from "expo-router";

import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { LearningEntry, LearningSettingsAction } from "./LearningEntry";
import { useServiceQuery } from "../useServiceQuery";

type Skill = "writing" | "speaking" | "listening" | "reading";
const skills: Record<Skill, string> = { writing: "쓰기", speaking: "말하기", listening: "듣기", reading: "읽기" };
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

function dateString(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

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
              const left = Math.max(0, result.today.target - result.today.completed);
              return <ServiceText key={skill}>
                {skills[skill]}　{result.today.completed} / {result.today.target}
                {result.today.target > 0 && (left ? " · " + left + "개 남음" : " · 목표 달성")}
                {details && " · 최근 점수 " + (result.recentScore ?? "–")}
              </ServiceText>;
            })}
            <Button label={details ? t("성적 접기", "成績を閉じる") : t("성적 보기", "成績を見る")}
              expanded={details} secondary onPress={() => setDetails(!details)} />
            {details && <>
              <ServiceText>{dateString(from)} ~ {dateString(to)}</ServiceText>
              <ServiceText>종합 점수 {dashboard.data.integratedAbility.overall ?? "집계 중"}</ServiceText>
              <Button label={period === "30d" ? "최근 7일 보기" : "최근 30일 보기"} secondary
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
      <ActionRow title="듣기 연습" description="받아쓰기와 해석, 내용 이해, 요약을 연습해요."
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
