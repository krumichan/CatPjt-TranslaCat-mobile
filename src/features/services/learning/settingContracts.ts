import type { ListeningTaskType } from "./listeningContracts";

export interface LanguageLearningUserSetting {
  originLanguage: string | null;
  learningLanguage: string | null;
  feedbackLanguage?: string | null;
  timezone: string;
  dailySentenceCount: number;
  dailySpeakingGoalMinutes: number;
  speakingVoiceId: string | null;
  speakingPlaybackSpeed: string | null;
  dailyListeningGoalCount: number;
  defaultListeningTaskTypes: ListeningTaskType[];
  pendingOriginLanguage: string | null;
  pendingLearningLanguage: string | null;
  pendingFeedbackLanguage?: string | null;
  pendingTimezone: string | null;
  pendingDailySentenceCount: number | null;
  pendingDailySpeakingGoalMinutes: number | null;
  pendingDailyListeningGoalCount: number | null;
  pendingEffectiveDate: string | null;
  minDailySentenceCount: number;
  maxDailySentenceCount: number;
  minDailySpeakingGoalMinutes: number;
  maxDailySpeakingGoalMinutes: number;
  minDailyListeningGoalCount: number;
  maxDailyListeningGoalCount: number;
  configured: boolean;
}

export interface LanguageLearningUserSettingUpdateRequest {
  originLanguage: string;
  learningLanguage: string;
  feedbackLanguage: string;
  timezone: string;
  dailySentenceCount: number;
  dailySpeakingGoalMinutes: number;
  speakingVoiceId: string;
  speakingPlaybackSpeed: string;
  dailyListeningGoalCount: number;
  defaultListeningTaskTypes: ListeningTaskType[];
}
