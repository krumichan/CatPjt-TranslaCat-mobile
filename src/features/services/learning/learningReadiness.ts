import type { LevelTestStatus } from "./levelContracts.ts";
import type { LanguageLearningUserSetting } from "./settingContracts.ts";

export type LearningPrerequisite = "settings" | "level";

/** 설정과 레벨 시험 상태에서 다음 화면을 결정한다. 설정 확인, 레벨 조회 중, 레벨 필요, 연습 가능을 각각 구별한다. */
export function learningReadiness(
  setting: Pick<LanguageLearningUserSetting, "configured">,
  level: Pick<LevelTestStatus, "profileState" | "initialLevelTestCompleted"> | undefined,
): LearningPrerequisite | "checking" | "ready" {
  if (!setting.configured) return "settings";
  if (!level) return "checking";

  // 설정이 완료된 계정의 레벨만 해석해 초기 평가 완료와 활성 또는 초기 보정 프로필을 함께 확인한다.
  return level.initialLevelTestCompleted && (level.profileState === "ACTIVE" || level.profileState === "CALIBRATING")
    ? "ready" : "level";
}

export function learningPrerequisiteForError(code: string | undefined): LearningPrerequisite | undefined {
  if (code === "LANGUAGE_LEARNING_SETTING_NOT_CONFIGURED") return "settings";
  if (code === "LANGUAGE_LEARNING_LEVEL_TEST_REQUIRED" || code === "LEVEL_TEST_REQUIRED") return "level";
}
