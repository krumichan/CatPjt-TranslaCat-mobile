import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { useServiceQuery } from "../useServiceQuery";
import type { LanguageLearningUserSetting, LanguageLearningUserSettingUpdateRequest } from "./settingContracts";
import type { ListeningTaskType } from "./listeningContracts";

const base = "/language-learning/settings";
type Language = { code: string; name: string };
const fallback: Language[] = [{ code: "ko", name: "한국어" }, { code: "ja", name: "일본어" }, { code: "en", name: "영어" }];
const fields = { originLanguage: "기준 언어", learningLanguage: "학습 언어", feedbackLanguage: "피드백 언어" };
const listeningLabels: Partial<Record<ListeningTaskType, string>> = {
  DICTATION: "받아쓰기", INTERPRETATION: "해석", REPEAT_AFTER_AUDIO: "따라 말하기",
};

export default function LearningSettingsScreen() {
  return (
    <ServicePage title="학습 설정" description="웹과 같은 계정에 언어와 하루 목표를 저장해요.">
      <Settings />
    </ServicePage>
  );
}

// 설정과 언어 카탈로그를 읽는다. 저장 응답은 세션의 동일 키에 먼저 반영하고 다른 학습 조회도 갱신한다.
function Settings() {
  const { sessionKey } = useAuth();
  const client = useQueryClient();
  const query = useServiceQuery<LanguageLearningUserSetting>(["learning", "settings"], base);
  const catalog = useServiceQuery<Language[]>(["learning", "language-catalog"], "/languages");
  const setting = query.data;
  return (
    <>
      <RequestState pending={query.isLoading} error={query.error} retry={() => { void query.refetch(); }} />
      {setting && <SettingsForm setting={setting} languages={catalog.data?.length ? catalog.data : fallback} saved={async next => {
        client.setQueryData(["services", sessionKey, "learning", "settings", base], next);
        await client.invalidateQueries({ queryKey: ["services", sessionKey, "learning"] });
      }} />}
    </>
  );
}

// 저장한 설정과 예약 변경으로 폼을 시작한다. 언어가 다르고 목표와 듣기 종류가 유효할 때 PATCH를 보낸다.
function SettingsForm({ setting, languages, saved }: {
  setting: LanguageLearningUserSetting; languages: Language[]; saved: (next: LanguageLearningUserSetting) => Promise<void>;
}) {
  const { colors } = useAppTheme();
  const command = useServiceCommand();
  // 이미 예약된 값이 있으면 현재 적용값보다 우선해 다음 저장이 사용자의 예약 선택을 되돌리지 않게 한다.
  const [form, setForm] = useState<LanguageLearningUserSettingUpdateRequest>(() => ({
    originLanguage: setting.pendingOriginLanguage ?? setting.originLanguage ?? "ko",
    learningLanguage: setting.pendingLearningLanguage ?? setting.learningLanguage ?? "ja",
    feedbackLanguage: setting.pendingFeedbackLanguage ?? setting.feedbackLanguage ?? setting.originLanguage ?? "ko",
    timezone: setting.pendingTimezone ?? setting.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    dailySentenceCount: setting.pendingDailySentenceCount ?? setting.dailySentenceCount,
    dailySpeakingGoalMinutes: setting.pendingDailySpeakingGoalMinutes ?? setting.dailySpeakingGoalMinutes,
    dailyListeningGoalCount: setting.pendingDailyListeningGoalCount ?? setting.dailyListeningGoalCount,
    speakingVoiceId: setting.speakingVoiceId || "marin",
    speakingPlaybackSpeed: setting.speakingPlaybackSpeed || "NORMAL",
    defaultListeningTaskTypes: setting.defaultListeningTaskTypes?.length ? setting.defaultListeningTaskTypes : ["DICTATION"],
  }));
  const [selection, setSelection] = useState<keyof typeof fields | null>(null);
  const [message, setMessage] = useState("");
  const targets = [
    { key: "dailySentenceCount", label: "하루 쓰기 문장 수", min: setting.minDailySentenceCount, max: setting.maxDailySentenceCount },
    { key: "dailySpeakingGoalMinutes", label: "하루 말하기 목표(분)", min: setting.minDailySpeakingGoalMinutes, max: setting.maxDailySpeakingGoalMinutes },
    { key: "dailyListeningGoalCount", label: "하루 듣기 문제 수", min: setting.minDailyListeningGoalCount, max: setting.maxDailyListeningGoalCount },
  ] as const;

  // 목표의 서버 범위를 확보한 다음 폼의 언어쌍과 듣기 과제를 확인한다. 받아쓰기 또는 해석을 적어도 하나 선택해야 저장한다.
  const valid = form.originLanguage !== form.learningLanguage
    && !!form.timezone.trim()
    && targets.every(({ key, min, max }) => Number.isInteger(form[key]) && form[key] >= min && form[key] <= max)
    && form.defaultListeningTaskTypes.some(value => value === "DICTATION" || value === "INTERPRETATION");
  const inputStyle = { minHeight: 48, padding: 10, color: colors.ink, borderWidth: 1, borderRadius: 10, borderColor: colors.line };
  const name = (code: string) => languages.find(item => item.code === code)?.name ?? code;

  return (
    <ServiceCard>
      {setting.pendingEffectiveDate && <ServiceText>예약된 변경 적용일 · {setting.pendingEffectiveDate}</ServiceText>}
      {(Object.keys(fields) as (keyof typeof fields)[]).map(field => <Button key={field} secondary
        label={fields[field] + " · " + name(form[field])} disabled={command.busy}
        onPress={() => setSelection(selection === field ? null : field)} />)}
      {selection && (
        <View style={{ gap: 6, flexDirection: "row", flexWrap: "wrap" }}>
          {languages.map(language => <Button key={language.code} secondary={form[selection] !== language.code}
            label={language.name} onPress={() => { setForm({ ...form, [selection]: language.code }); setSelection(null); setMessage(""); }} />)}
        </View>
      )}
      {form.originLanguage === form.learningLanguage && <ServiceText>기준 언어와 학습 언어를 다르게 선택해 주세요.</ServiceText>}
      <ServiceText>학습 시간대</ServiceText>
      <TextInput accessibilityLabel="학습 시간대" value={form.timezone} onChangeText={timezone => setForm({ ...form, timezone })}
        autoCapitalize="none" maxLength={80} editable={!command.busy} style={inputStyle} />
      {targets.map(({ key, label, min, max }) => (
        <View key={key} style={{ gap: 5 }}>
          <ServiceText>{label} · {min}~{max}</ServiceText>
          <TextInput accessibilityLabel={label} value={Number.isFinite(form[key]) ? String(form[key]) : ""}
            onChangeText={text => setForm({ ...form, [key]: /^\d+$/.test(text) ? Number(text) : NaN })}
            keyboardType="number-pad" maxLength={4} editable={!command.busy} style={inputStyle} />
        </View>
      ))}
      <Button secondary label={"말하기 음성 · " + form.speakingVoiceId} disabled={command.busy} onPress={() => {
        setForm({ ...form, speakingVoiceId: form.speakingVoiceId === "marin" ? "cedar" : "marin" });
      }} />
      <Button secondary label={form.speakingPlaybackSpeed === "SLOW" ? "느린 속도" : "보통 속도"} disabled={command.busy} onPress={() => {
        setForm({ ...form, speakingPlaybackSpeed: form.speakingPlaybackSpeed === "SLOW" ? "NORMAL" : "SLOW" });
      }} />
      <ServiceText heading>기본 듣기 과제</ServiceText>
      {(Object.keys(listeningLabels) as ListeningTaskType[]).map(value => {
        const included = form.defaultListeningTaskTypes.includes(value);
        return <Button key={value} label={listeningLabels[value]!} secondary={!included} disabled={command.busy} onPress={() => {
          const defaultListeningTaskTypes = included ? form.defaultListeningTaskTypes.filter(type => type !== value)
            : [...form.defaultListeningTaskTypes, value];
          setForm({ ...form, defaultListeningTaskTypes });
        }} />;
      })}
      <RequestState error={command.error} />
      {message ? <ServiceText>{message}</ServiceText> : null}
      <Button label="학습 설정 저장" disabled={!valid || command.busy} onPress={() => {
        setMessage("");
        void command.run((api, signal) => api.request<LanguageLearningUserSetting>(base, {
          method: "PATCH", body: { ...form, timezone: form.timezone.trim() }, signal,
        }), async next => {
          setMessage(next.pendingEffectiveDate ? next.pendingEffectiveDate + "부터 새 설정을 적용해요." : "학습 설정을 저장했어요.");
          await saved(next);
        });
      }} />
    </ServiceCard>
  );
}
