import { TextInput, type TextInputProps } from "react-native";

import { useAppTheme } from "@/ui/ThemeProvider";
import { ServiceText } from "../ServicePage";

/** 입력 라벨을 화면과 접근성 이름에 사용하고 한 줄과 여러 줄에 맞는 높이로 공통 학습 입력을 표시한다. */
export function LearningInput({ label, multiline, ...props }: TextInputProps & { label: string }) {
  const { colors } = useAppTheme();
  return (
    <>
      <ServiceText>{label}</ServiceText>
      <TextInput
        {...props}
        accessibilityLabel={label}
        multiline={multiline}
        placeholderTextColor={colors.muted}
        style={{
          minHeight: multiline ? 126 : 46, textAlignVertical: multiline ? "top" : "center",
          padding: 11, borderWidth: 1, borderRadius: 10, borderColor: colors.line, color: colors.ink
        }} />
    </>
  );
}
