import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, type ReactNode } from "react";

import { ApiError } from "@/api/client";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServiceText } from "../ServicePage";
import { useServiceQuery } from "../useServiceQuery";
import { learningPrerequisiteForError, learningReadiness, type LearningPrerequisite } from "./learningReadiness";
import type { LevelTestStatus } from "./levelContracts";
import type { LanguageLearningUserSetting } from "./settingContracts";

/** 설정·레벨 조건이 충족된 계정에만 자식 학습 화면을 연다. 설정 전용 화면은 초기 평가를 요구하지 않는다. */
export function LearningEntry({ children, settingsOnly = false }: { children: ReactNode; settingsOnly?: boolean }) {
  const setting = useServiceQuery<LanguageLearningUserSetting>(["learning", "settings"], "/language-learning/settings");
  // 기준 언어 설정을 확인한 다음에만 레벨 상태를 요청해 초기 설정이 없는 계정의 확인 순서를 유지한다.
  const checkLevel = setting.data?.configured === true && !settingsOnly;
  const level = useServiceQuery<LevelTestStatus>(["learning", "level-status"],
    checkLevel ? "/language-learning/level-test/status" : null);
  const refreshSetting = setting.refetch;
  const refreshLevel = level.refetch;

  // 설정이나 평가 화면에서 돌아오면 같은 계정의 최신 완료 여부를 확인한다.
  useFocusEffect(useCallback(() => {
    void refreshSetting({ cancelRefetch: false });
    if (checkLevel) void refreshLevel({ cancelRefetch: false });
  }, [checkLevel, refreshLevel, refreshSetting]));

  if (!setting.data || setting.isError) {
    return <RequestState pending={setting.isPending} error={setting.error} retry={() => { void refreshSetting(); }} />;
  }
  if (settingsOnly && setting.data.configured) return children;
  if (checkLevel && level.isError) {
    return <><RequestState error={level.error} retry={() => { void refreshLevel(); }} /><LearningSettingsAction /></>;
  }


  // 두 요청의 오류·로딩 상태를 먼저 분리한 뒤 현재 계정이 진행해야 할 도움말이나 자식 화면을 고른다.
  const readiness = learningReadiness(setting.data, level.data);
  if (readiness === "checking") return <><RequestState pending /><LearningSettingsAction /></>;
  if (readiness !== "ready") return <LearningPrerequisiteNotice step={readiness} resume={level.data?.activeSessionId != null} />;
  return children;
}

/** 학습 언어와 일일 목표를 편집하는 설정 화면으로 이동하는 동작을 제공한다. */
export function LearningSettingsAction() {
  const router = useRouter();
  const { t } = useAppLanguage();
  return <ActionRow title={t("학습 설정", "学習設定")}
    description={t("기준·학습 언어와 하루 목표를 관리해요.", "基準言語・学習言語と一日の目標を管理できます。")}
    onPress={() => router.push("/learning/settings")} />;
}

/** 설정 또는 레벨 평가가 필요한 이유와 이동 경로를 표시한다. 활성 평가가 있다면 같은 화면에서 이어가기를 안내한다. */
export function LearningPrerequisiteNotice({ step, resume = false }: { step: LearningPrerequisite; resume?: boolean }) {
  const router = useRouter();
  const { t } = useAppLanguage();
  const settings = step === "settings";
  return (
    <>
      <ServiceCard>
        <ServiceText heading>{settings ? t("먼저 학습 설정을 해주세요", "まず学習設定を行ってください")
          : t("AI 레벨 테스트를 완료해 주세요", "AIレベルテストを完了してください")}</ServiceText>
        <ServiceText>{t("학습 설정을 저장하고 AI 레벨 테스트를 완료하면 쓰기·읽기·문맥·어휘·말하기 연습이 열려요.",
          "学習設定を保存し、AIレベルテストを完了すると、作文・読解・文脈・語彙・会話の練習が利用できます。")}</ServiceText>
        <Button label={settings ? t("학습 설정 열기", "学習設定を開く")
          : resume ? t("AI 레벨 테스트 이어 하기", "AIレベルテストを再開")
            : t("AI 레벨 테스트 열기", "AIレベルテストを開く")}
          onPress={() => router.push(settings ? "/learning/settings" : "/learning/level")} />
      </ServiceCard>
      {!settings && <LearningSettingsAction />}
    </>
  );
}

/** 학습 전제 조건 오류를 확인 흐름으로 연결하고, 로딩이나 기타 오류는 공통 요청 상태를 표시한다. */
export function LearningRequestState({ pending, error, retry }: { pending?: boolean; error?: unknown; retry?: () => void }) {
  const step = error instanceof ApiError ? learningPrerequisiteForError(error.serverCode) : undefined;
  if (step && !pending) return <LearningPrerequisiteNotice step={step} />;
  return <RequestState pending={pending} error={error} retry={retry} />;
}
