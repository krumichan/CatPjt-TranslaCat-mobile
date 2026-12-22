import { StyleSheet, TextInput, View } from "react-native";

import { ApiError } from "@/api/client";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { Button } from "@/ui/components";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";
import { ServiceText } from "../ServicePage";
import { languagePairs, type ImageSource, type LanguagePair, type WordDraft } from "./contracts";

type Localize = ReturnType<typeof useAppLanguage>["t"];
type WordTextField = "sourceText" | "targetText" | "context" | "sourceLabel";

/** 선택된 언어 방향 또는 전체를 표시하고 하나의 새 방향을 전달한다. */
export function PairButtons({ selected, choose, allowAll = false, disabled = false }: {
  selected: LanguagePair | null;
  choose: (pair: LanguagePair | null) => void;
  allowAll?: boolean;
  disabled?: boolean;
}) {
  const { t } = useAppLanguage();
  // 전체 방향을 허용한 화면에서만 null 선택을 제공한다.
  const styles = useStyles();
  return (
    <View style={styles.buttons}>
      {allowAll && <Button label={t("전체", "すべて")} secondary={Boolean(selected)} onPress={() => choose(null)} disabled={disabled} />}
      {languagePairs.map(pair => (
        <Button
          key={pair.sourceLanguage}
          label={pairText(pair, t)}
          secondary={pair.sourceLanguage !== selected?.sourceLanguage}
          onPress={() => choose(pair)}
          disabled={disabled}
        />
      ))}
    </View>
  );
}

/** 저장 확인용 텍스트와 선택 문맥을 래핑해 같은 양식에서 수정한다. */
export function WordFields({ draft, update, disabled }: {
  draft: WordDraft; update: (next: WordDraft) => void; disabled: boolean;
}) {
  const { t } = useAppLanguage();
  const fields: { key: WordTextField; label: string }[] = [
    { key: "sourceText", label: t("원어", "原文") },
    { key: "targetText", label: t("번역어", "訳文") },
    { key: "context", label: t("문맥 (선택)", "文脈（任意）") },
    { key: "sourceLabel", label: t("출처 이름 (선택)", "出典名（任意）") },
  ];

  // 선택 필드가 없으면 빈 입력으로 보여 주고, 수정한 필드만 초안 복사본에 반영한다.
  return fields.map(field => (
    <TranslationInput
      key={field.key}
      label={field.label}
      value={draft[field.key] ?? ""}
      onChange={text => update({ ...draft, [field.key]: text })}
      disabled={disabled}
    />
  ));
}

/** 접근성 이름을 가진 원문·표현 입력 상자를 표시한다. */
export function TranslationInput({ label, value, onChange, disabled = false }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const styles = useStyles();
  // 표시는 공통 스타일을 쓰고 실제 편집 가능 여부는 호출 화면의 저장 상태에 맞춘다.
  const { colors } = useAppTheme();
  return (
    <View style={styles.field}>
      <ServiceText>{label}</ServiceText>
      <TextInput
        accessibilityLabel={label}
        style={styles.input}
        value={value}
        onChangeText={onChange}
        multiline
        editable={!disabled}
        selectionColor={colors.blue}
      />
    </View>
  );
}

/** 앱 언어에 맞는 번역 방향을 조합한다. */
export function pairText(pair: LanguagePair, t: Localize) {
  const names = { ja: t("일본어", "日本語"), ko: t("한국어", "韓国語"), en: t("영어", "英語") };
  return names[pair.sourceLanguage] + " → " + names[pair.targetLanguage];
}

/** 단어장에 저장된 출처 유형을 사용자에게 표시한다. */
export function sourceText(kind: ImageSource, t: Localize) {
  if (kind === "CAMERA_CAPTURE") return t("카메라 촬영", "カメラ撮影");
  return kind === "SCREENSHOT_SHARE" ? t("공유한 스크린샷", "共有したスクリーンショット") : t("선택한 스크린샷", "選択したスクリーンショット");
}

/** 허용된 응답 상태만 앱 문구에 연결하고 오류 원문은 표시하지 않는다. */
export function requestError(error: unknown, t: Localize) {
  if (error instanceof ApiError) {
    if (error.status === 401) return t("다시 로그인해 주세요.", "再ログインしてください。");
    if (error.status === 404) return t("항목을 찾을 수 없어요. 다시 불러와 주세요.", "項目が見つかりません。再読み込みしてください。");
    if (error.status === 412) return t("다른 곳에서 항목이 바뀌었어요. 최신 내용을 불러와 주세요.", "別の場所で項目が変更されました。最新の内容を読み込んでください。");
    if (error.status === 413) return t("선택 영역을 더 작게 지정해 주세요.", "選択範囲を小さくしてください。");
    if (error.status === 415) return t("읽을 수 없는 이미지예요. 다른 사진을 선택해 주세요.", "画像を読み込めません。別の写真を選んでください。");
    if (error.status === 429) {
      return error.retryAfterSeconds === undefined
        ? t("요청이 많아요. 잠시 후 다시 시도해 주세요.", "リクエストが多すぎます。しばらくしてから再試行してください。")
        : t(error.retryAfterSeconds + "초 후 다시 시도해 주세요.", error.retryAfterSeconds + "秒後に再試行してください。");
    }
    if (error.serverCode === "DUPLICATE_ENTRY") return t("같은 표현이 이미 저장돼 있어요.", "同じ表現は保存済みです。");
  }

  // HTTP 상태와 별개로 기기에서 발생한 허용 오류 코드만 지역화한다.
  const code = error instanceof Error ? error.message : "";
  if (code === "CAMERA_DENIED" || code === "CAMERA_SETTINGS") {
    return t("카메라 접근을 허용하거나 스크린샷을 선택해 주세요.", "カメラへのアクセスを許可するか、スクリーンショットを選んでください。");
  }
  if (code === "LOCAL_OCR_UNAVAILABLE") {
    return t("이 기기에서는 선택한 언어를 읽을 수 없어요. 원문을 입력하거나 서버에서 읽어 주세요.", "この端末では選択した言語を認識できません。原文を入力するかサーバーで認識してください。");
  }
  if (code === "INVALID_IMAGE" || code === "OCR_DECODE_FAILED") {
    return t("사진을 읽을 수 없어요. 다른 파일이나 영역을 선택해 주세요.", "写真を読み込めません。別の画像または範囲を選んでください。");
  }
  if (code === "SHARED_IMAGE_EXPIRED") return t("공유한 사진을 다시 보내 주세요.", "写真をもう一度共有してください。");
  if (code === "TRANSLATION_FAILED") return t("번역을 받지 못했어요. 원문을 확인하고 다시 시도해 주세요.", "翻訳を取得できませんでした。原文を確認して再試行してください。");
  return t("요청을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.", "処理を完了できませんでした。しばらくしてから再試行してください。");
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  field: { gap: 6 },
  input: {
    color: colors.ink, backgroundColor: colors.background, borderColor: colors.line,
    borderWidth: 1, borderRadius: 8, padding: 12, minHeight: 44, textAlignVertical: "top",
  },
}));
