export type SpeakingTopicCategory =
  | "DAILY"
  | "TRAVEL"
  | "FOOD"
  | "SHOPPING"
  | "BUSINESS"
  | "IT"
  | "HOBBY"
  | "GAME"
  | "CULTURE"
  | "FREE_TALK";

export type SpeakingPracticeMode = "READ_ALOUD" | "GUIDED" | "FREE";

export type ConversationStartMode =
  | "AI_FIRST"
  | "USER_FIRST"
  | "TOPIC_RECOMMENDED";

export type CorrectionMode = "CONVERSATION" | "COACHING";

export type AssistanceType =
  | "REPLAY"
  | "SLOW_PLAYBACK"
  | "SHOW_QUESTION"
  | "HINT"
  | "TRANSLATION"
  | "SAMPLE_ANSWER";

export type SpeakingSessionStatus =
  | "IN_PROGRESS"
  | "COMPLETED"
  | "EVALUATING"
  | "EVALUATED"
  | "EVALUATION_FAILED"
  | "EXPIRED";

export type SpeakingEvaluationStatus =
  | "NOT_REQUESTED"
  | "PENDING"
  | "EVALUATING"
  | "EVALUATED"
  | "INSUFFICIENT_EVIDENCE"
  | "FAILED";

export type SpeakingResultKind = "SCORED_EVALUATION" | "SESSION_COACHING";
export type SpeakingResultStatus = "NOT_REQUESTED" | "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";
export type SpeakingCoachingContentStatus = "GROUNDED" | "LIMITED" | "NO_USABLE_EVIDENCE";
export type SpeakingCoachingObservationKind = "OBSERVATION" | "CORRECTION" | "ALTERNATIVE";

export type SpeakingTurnStatus =
  | "AWAITING_UPLOAD"
  | "UPLOADED"
  | "PROCESSING"
  | "READY"
  | "PARTIAL_FAILURE"
  | "FAILED"
  | "EXCLUDED";

export type SpeakingStage =
  | "AUDIO_VALIDATION"
  | "STT"
  | "CONVERSATION"
  | "TTS"
  | "EVALUATION";

export type SpeakingMetricType =
  | "GRAMMAR"
  | "VOCABULARY"
  | "NATURALNESS"
  | "MEANING"
  | "EXPRESSIVENESS"
  | "FLUENCY"
  | "PRONUNCIATION"
  | "INTERACTION";

export type MetricEvaluationState = "EVALUATED" | "NOT_EVALUABLE";

export type SttReportType =
  | "WRONG_TEXT"
  | "MISSING_TEXT"
  | "LANGUAGE_MISMATCH"
  | "OTHER";

export interface SpeakingTopic {
  id: number;
  topicCode: string;
  category: SpeakingTopicCategory;
  title: string;
  description: string;
  originLanguage: string | null;
  learningLanguage: string | null;
  recommendedLevel: string | null;
  recommendedStartMode: ConversationStartMode | null;
  sortOrder: number;
  version: number;
}

export interface SpeakingDailyUsage {
  sessionCount: number;
  usedMinutes: number;
  dailySessionLimit: number;
  dailySpeakingHardLimitMinutes: number;
  dailyGoalMinutes: number;
}

export interface SpeakingSession {
  id: number;
  learningDate: string;
  topicId: number | null;
  topicTitle: string | null;
  topicCategory: string | null;
  topicVersion: number | null;
  customTopic: string | null;
  goal: string | null;
  persona: string | null;
  originLanguage: string;
  learningLanguage: string;
  status: SpeakingSessionStatus;
  evaluationStatus: SpeakingEvaluationStatus;
  /** Missing only on the known legacy API shape; never infer coaching from FREE mode. */
  resultKind?: SpeakingResultKind;
  resultPolicyVersion?: string;
  resultStatus?: SpeakingResultStatus;
  practiceMode: SpeakingPracticeMode;
  conversationStartMode: ConversationStartMode;
  resolvedStartMode: ConversationStartMode;
  correctionMode: CorrectionMode;
  targetMinutes: number;
  maxTurns: number;
  completedTurns: number;
  totalDurationSeconds: number;
  voiceId: string | null;
  playbackSpeed: string | null;
  openingAssistantText: string | null;
  openingPromptGuide: SpeakingPromptGuide;
  openingAssistantAudioUrl: string | null;
  sessionSummary: string | null;
  startedAt: string;
  completedAt: string | null;
  lastActivityAt: string;
}

export interface SpeakingTurn {
  id: number;
  turnIndex: number;
  problemIndex: number | null;
  attemptIndex: number | null;
  recordingRevision: number;
  status: SpeakingTurnStatus;
  durationSeconds: number;
  transcript: string | null;
  sttConfidence: number | null;
  userAudioUrl: string | null;
  assistantText: string | null;
  promptGuide: SpeakingPromptGuide;
  assistantAudioUrl: string | null;
  assistanceUsage: AssistanceType[];
  excludedFromEvaluation: boolean;
  failedStage: SpeakingStage | null;
  errorCode: string | null;
  errorMessage: string | null;
  manualRetryCount: number;
  completedAt: string | null;
}


export interface SpeakingPromptGuide {
  scriptText: string | null;
  providedFacts: string[];
  requiredIntents: string[];
  responseConstraints: string[];
}

export interface SpeakingPracticeModeStatus {
  practiceMode: SpeakingPracticeMode;
  sessionId: number | null;
  sessionStatus: SpeakingSessionStatus | null;
  evaluationStatus: SpeakingEvaluationStatus | null;
  resultKind?: SpeakingResultKind | null;
  resultPolicyVersion?: string | null;
  resultStatus?: SpeakingResultStatus;
  completedTurns: number;
  maxTurns: number;
  completed: boolean;
}

export interface SpeakingReadAloudProblemEvaluation {
  problemIndex: number;
  attemptCount: number;
  status: "PENDING" | "EVALUATING" | "EVALUATED" | "INSUFFICIENT_EVIDENCE" | "FAILED" | string;
  overallScore: number | null;
  evaluationConfidence: number | null;
  errorMessage: string | null;
  submittedAt: string;
  evaluatedAt: string | null;
  manualRetryCount?: number;
  manualRetryLimit?: number;
  evaluatedAxes?: SpeakingMetricType[] | null;
  evaluationCoverage?: number | null;
  evidencePolicyVersion?: string | null;
  evidenceSource?: string | null;
}

export interface SpeakingEvaluationEligibility {
  validUserTurns: number;
  validUserSpeechSeconds: number;
  validSttTurnRatio: number;
  requiredUserTurns: number;
  requiredUserSpeechSeconds: number;
  requiredSttTurnRatio: number;
  requiredEvaluationConfidence: number;
  eligible: boolean;
  missingRequirements: string[];
}

export interface SpeakingSessionDetail {
  session: SpeakingSession;
  dailyUsage: SpeakingDailyUsage;
  turns: SpeakingTurn[];
  readAloudProblemEvaluations: SpeakingReadAloudProblemEvaluation[];
  evaluationEligibility: SpeakingEvaluationEligibility;
  coachingResult?: SpeakingCoachingResult | null;
  resumable: boolean;
}

export interface SpeakingCoachingEvidence {
  turnId: string;
  turnIndex: number;
  recordingRevision: number | null;
  transcriptExcerpt: string;
  transcriptHash: string;
  referenceAssistantTurnId: string | null;
  assistanceUsage: { type: AssistanceType; count: number }[];
  sourceProvenance: "AUTOMATIC_SPEECH_RECOGNITION" | string;
  verbatimAccuracyVerified: boolean;
}

export interface SpeakingCoachingItem {
  observationId: string;
  kind: SpeakingCoachingObservationKind;
  evidence: SpeakingCoachingEvidence;
  message: string;
  suggestedExpression: string | null;
  suggestionIsLearnerEvidence: false;
}

export interface SpeakingCoachingResult {
  id: number;
  resultKind: "SESSION_COACHING";
  resultPolicyVersion: string;
  schemaVersion: string;
  sourceSnapshotHash: string;
  contentStatus: SpeakingCoachingContentStatus;
  evidenceAvailability?: "AVAILABLE" | "LIMITED" | "UNAVAILABLE";
  evidenceLimitations?: string[];
  limitationReasons: string[];
  items: SpeakingCoachingItem[];
  promptVersion: string;
  createdAt: string;
}

export interface SpeakingSessionCreateRequest {
  topicId: number | null;
  keywordBasedTopic: boolean;
  customTopic: string | null;
  goal: string | null;
  persona: string | null;
  practiceMode: SpeakingPracticeMode;
  conversationStartMode: ConversationStartMode;
  correctionMode: CorrectionMode;
  targetMinutes: number;
  voiceId: string;
  playbackSpeed: string;
  idempotencyKey: string;
}

export interface SpeakingTurnUploadGrant {
  turnId: number;
  turnIndex: number;
  uploadToken: string;
  uploadUrl: string;
  expiresAt: string;
}

export interface SpeakingTurnProcessRequest {
  turnId: number;
  uploadToken: string;
  durationSeconds: number;
  assistanceUsage: AssistanceType[];
  rerecord: boolean;
}

export interface SpeakingMetric {
  metricType: SpeakingMetricType;
  state: MetricEvaluationState;
  score: number | null;
  confidence: number;
  summary: string | null;
  notEvaluableReason: string | null;
  evidenceJson: string | null;
}

export interface SpeakingEvaluation {
  evaluationId: number | null;
  sessionId: number;
  status: SpeakingEvaluationStatus | string;
  overallScore: number | null;
  evaluationConfidence: number | null;
  metrics: SpeakingMetric[];
  strengthsJson: string | null;
  improvementsJson: string | null;
  recommendedExpressionsJson: string | null;
  pronunciationPracticeJson: string | null;
  eligibilityJson: string | null;
  evaluationVersion: string | null;
  scoringPolicyVersion: string | null;
  promptVersion: string | null;
  evaluatedAt: string | null;
  evaluatedAxes?: SpeakingMetricType[] | null;
  evaluationCoverage?: number | null;
  evidencePolicyVersion?: string | null;
  evidenceSource?: string | null;
}
