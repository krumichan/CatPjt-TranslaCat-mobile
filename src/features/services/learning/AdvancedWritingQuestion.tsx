import { useState } from "react";

import { Button } from "@/ui/components";
import { ServiceCard, ServiceText } from "../ServicePage";
import type { WritingItem } from "./advancedWritingContracts";
import { LearningInput } from "./LearningInput";

const difficultyLabels = { REVIEW: "복습", NORMAL: "표준", CHALLENGE: "도전" };

/** 문단 문항과 최신 제출·참고 자료를 표시한다. 새 답변 입력과 피드백 재시도는 읽기 전용 여부와 해당 문항 상태에 따라 제한한다. */
export function AdvancedWritingQuestion({ item, answer, busy, maxLength, onChange, onSubmit, onRetry, readOnly }: {
  item: WritingItem;
  answer: string;
  busy: boolean;
  maxLength: number;
  onChange: (text: string) => void;
  onSubmit: (answer: string) => void;
  onRetry?: (answerId: number) => void;
  readOnly: boolean;
}) {
  // 최신 제출의 피드백만 읽어 현재 답안과 이전 피드백 상태가 섞이지 않게 한다.
  const latest = item.attempts.at(-1);
  const feedback = latest?.feedback;
  const [showReference, setShowReference] = useState(false);
  return (
    <ServiceCard>
      <ServiceText>{difficultyLabels[item.difficulty]}</ServiceText>
      <ServiceText heading>{item.originText}</ServiceText>
      {item.workload && <ServiceText>원문 {item.workload.sourceCharacterCount}자</ServiceText>}
      {[...item.providedFacts, ...item.requiredIntents, ...item.responseConstraints, ...(item.taskRequirements ?? [])]
        .map((line, index) => <ServiceText key={index}>{line}</ServiceText>)}
      {item.canSubmit && !readOnly && (
        <>
          <LearningInput label="작문 답안" multiline value={answer} maxLength={maxLength} editable={!busy} onChangeText={onChange} />
          <Button label="작문 답안 제출" disabled={busy || !answer.trim()} onPress={() => onSubmit(answer.trim())} />
        </>
      )}
      {latest && <ServiceText>제출한 답안 · {latest.answer}</ServiceText>}
      {item.reference?.isOnlyCorrectAnswer === false && (
        <>
          <Button secondary label={showReference ? "참고 답안 닫기" : "참고 답안과 체크리스트"} onPress={() => setShowReference(!showReference)} />
          {showReference && (
            <>
              {item.reference.checklist.map((value, index) => <ServiceText key={"check-" + index}>확인 · {value}</ServiceText>)}
              {item.reference.referenceAnswers.map((value, index) => <ServiceText key={"answer-" + index}>예시 · {value}</ServiceText>)}
              <ServiceText>{item.reference.alternativeNote}</ServiceText>
            </>
          )}
        </>
      )}
      {(feedback?.status === "PENDING" || feedback?.status === "PROCESSING") && <ServiceText>피드백을 준비하고 있어요.</ServiceText>}
      {feedback?.status === "FAILED" && <ServiceText>피드백을 가져오지 못했어요.</ServiceText>}
      {feedback?.status === "UNCERTAIN" && <ServiceText>피드백 완료 여부를 확인해 주세요.</ServiceText>}
      {latest && feedback?.canRetry && onRetry && !readOnly && <Button secondary label="작문 피드백 다시 요청"
        disabled={busy} onPress={() => onRetry(latest.answerId)} />}
      {feedback?.result?.resultPolicy === "REFERENCE_ONLY" && (
        <>
          <ServiceText heading>문단 피드백</ServiceText>
          {feedback.result.observations.map((row, index) => (
            <ServiceText key={"observation-" + index}>{row.originText} {row.learningText} {row.answerQuotes.join(" · ")}</ServiceText>
          ))}
          {feedback.result.necessaryCorrections.map((row, index) => (
            <ServiceText key={"necessary-" + index}>교정 · {row.original} → {row.replacement} · {row.originText} {row.learningText}</ServiceText>
          ))}
          {feedback.result.optionalAlternatives.map((row, index) => (
            <ServiceText key={"alternative-" + index}>대안 · {row.original} → {row.replacement} · {row.originText} {row.learningText}</ServiceText>
          ))}
          {feedback.result.uncertainties.map((row, index) => (
            <ServiceText key={"uncertainty-" + index}>확인 필요 · {row.originText} {row.learningText}</ServiceText>
          ))}
        </>
      )}
    </ServiceCard>
  );
}
