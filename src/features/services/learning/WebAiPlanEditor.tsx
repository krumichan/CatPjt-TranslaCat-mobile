import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/ui/components";
import { ServiceCard, ServiceText } from "../ServicePage";
import { LearningInput } from "./LearningInput";
import { areaLabels, planIssue, type AreaCode, type Keyword, type PlanFields } from "./webAiContracts";

const recurrenceLabels = { DAILY: "매일", WEEKLY: "매주", MONTHLY: "매월" };
const difficultyLabels = { easy: "쉬움", standard: "보통", hard: "어려움" };
const week = ["일", "월", "화", "수", "목", "금", "토"];
const month = Array.from({ length: 31 }, (_, index) => index + 1);

function toggleNumber(values: number[], value: number) {
  return values.includes(value) ? values.filter(entry => entry !== value) : [...values, value].sort((a, b) => a - b);
}

/** 기존 계획 또는 새 초안을 편집한다. 검증에 통과한 입력만 onSave로 전달하고 저장은 호출 화면에서 맡는다. */
export function WebAiPlanEditor({ initial, candidates, busy, onSave, onClose }: {
  initial: PlanFields; candidates: Keyword[]; busy: boolean;
  onSave: (plan: PlanFields) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [visibleArea, setVisibleArea] = useState<string | null>(null);
  const [showIssue, setShowIssue] = useState(false);

  // 화면에 입력 중인 값을 검사해 저장 가능 여부를 판단한다. 사용자에게는 저장을 눌렀을 때 오류를 표시한다.
  const issue = planIssue(draft);
  const update = (delta: Partial<PlanFields>) => setDraft(current => ({ ...current, ...delta }));

  // 없는 연습 영역만 한 문항으로 추가한다. 기존 영역은 난이도별 문항 수를 유지하고 편집 표시만 전환한다.
  function addArea(code: AreaCode) {
    const existing = draft.areas.some(area => area.code === code);
    if (!existing) update({ areas: [...draft.areas, { code, easy: 0, standard: 1, hard: 0 }] });
    setVisibleArea(existing && visibleArea === code ? null : code);
  }

  return (
    <ServiceCard>
      <ServiceText heading>{initial.revision === undefined ? "외부 AI 계획 만들기" : "외부 AI 계획 편집"}</ServiceText>
      <LearningInput label="계획 이름" value={draft.name} maxLength={120} editable={!busy} onChangeText={name => update({ name })} />
      <LearningInput label="시간대" value={draft.timezone} autoCapitalize="none" autoCorrect={false} maxLength={80}
        editable={!busy} onChangeText={timezone => update({ timezone })} />
      <LearningInput label="실행 시각" value={draft.time} placeholder="18:00" maxLength={5} editable={!busy}
        onChangeText={time => update({ time })} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(Object.keys(recurrenceLabels) as PlanFields["recurrence"][]).map(recurrence => (
          <Button key={recurrence} label={recurrenceLabels[recurrence]} secondary={draft.recurrence !== recurrence}
            disabled={busy} onPress={() => update({ recurrence })} />
        ))}
      </View>
      {draft.recurrence === "WEEKLY" && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {week.map((day, index) => <Button key={day} label={day + "요일"} secondary={!draft.weekdays.includes(index)}
            disabled={busy} onPress={() => update({ weekdays: toggleNumber(draft.weekdays, index) })} />)}
        </View>
      )}
      {draft.recurrence === "MONTHLY" && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {month.map(day => <Button key={day} label={day + "일"} secondary={!draft.monthDays.includes(day)}
            disabled={busy} onPress={() => update({ monthDays: toggleNumber(draft.monthDays, day) })} />)}
          <Button label="말일" secondary={!draft.includeLastDay} disabled={busy}
            onPress={() => update({ includeLastDay: !draft.includeLastDay })} />
        </View>
      )}
      <ServiceText heading>연습 유형과 난이도</ServiceText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(Object.keys(areaLabels) as AreaCode[]).map(code => <Button key={code} label={areaLabels[code]}
          secondary={!draft.areas.some(area => area.code === code)} disabled={busy} onPress={() => addArea(code)} />)}
      </View>
      {draft.areas.map(area => {
        const known = Object.hasOwn(areaLabels, area.code);
        return (
          <View key={area.code} style={{ gap: 8 }}>
            <ServiceText>{known ? areaLabels[area.code as AreaCode] : "이전 영역 · " + area.code} · {area.easy + area.standard + area.hard}문항</ServiceText>
            {visibleArea === area.code && (Object.keys(difficultyLabels) as (keyof typeof difficultyLabels)[]).map(level => (
              <LearningInput key={level} label={difficultyLabels[level] + " 문항 수"} keyboardType="number-pad"
                value={String(area[level])} maxLength={6} editable={!busy} onChangeText={value => {
                  if (/^\d*$/.test(value)) update({
                    areas: draft.areas.map(entry =>
                      entry.code === area.code ? { ...entry, [level]: Number(value) } : entry)
                  });
                }} />
            ))}
            {(visibleArea === area.code || !known) && <Button secondary label="이 영역 제거" disabled={busy}
              onPress={() => update({ areas: draft.areas.filter(entry => entry.code !== area.code) })} />}
          </View>
        );
      })}
      <ServiceText heading>키워드</ServiceText>
      <Button label={draft.keywordMode === "DEFAULT" ? "공통 키워드 사용 중" : "이 계획의 키워드 사용 중"} secondary disabled={busy}
        onPress={() => update({ keywordMode: draft.keywordMode === "DEFAULT" ? "CUSTOM" : "DEFAULT" })} />
      {draft.keywordMode === "CUSTOM" && [...new Map([...candidates, ...draft.keywords].map(keyword => [keyword.key, keyword])).values()].map(keyword => {
        const selected = draft.keywords.some(entry => entry.key === keyword.key);
        return <Button key={keyword.key} label={keyword.text} secondary={!selected} disabled={busy}
          onPress={() => update({ keywords: selected ? draft.keywords.filter(entry => entry.key !== keyword.key) : [...draft.keywords, keyword] })} />;
      })}
      <LearningInput label="집중할 내용" value={draft.focus} multiline maxLength={2000} editable={!busy}
        onChangeText={focus => update({ focus })} />
      <Button label={draft.enabled ? "계획 활성 상태" : "계획 일시 중지 상태"} secondary disabled={busy}
        onPress={() => update({ enabled: !draft.enabled })} />
      {showIssue && issue && <ServiceText>{issue}</ServiceText>}
      <Button label="학습 계획 저장" disabled={busy} onPress={() => {
        setShowIssue(true);
        if (!issue) onSave(draft);
      }} />
      <Button label="계획 편집 닫기" secondary disabled={busy} onPress={onClose} />
    </ServiceCard>
  );
}
