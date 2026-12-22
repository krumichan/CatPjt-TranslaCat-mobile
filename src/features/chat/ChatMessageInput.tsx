import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import type { ChatRoom } from "@/domain/chat/types";
import { Button } from "@/ui/components";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";

interface ChatMessageInputProps {
  draft: string;
  onDraftChange: (value: string) => void;
  room: Pick<ChatRoom, "active" | "closed"> | null;
  authorityReady: boolean;
  sending: boolean;
  disabled: boolean;
  uncertain: boolean;
  pendingText: string | null;
  aiNotice: string | null;
  notice: string | null;
  onClearUncertain: () => void;
  onPrepareFocus: () => void;
  onSend: () => void;
}

/** 메시지 입력과 발송 동작을 연결한다. 권한이 확인된 활성 방에서만 입력을 열고 전송 안내는 외부 상태를 사용한다. */
export function ChatMessageInput({ draft, onDraftChange, room, authorityReady, sending, disabled, uncertain,
  aiNotice, notice, pendingText, onClearUncertain, onPrepareFocus, onSend }: ChatMessageInputProps) {
  const styles = useStyles();
  const { colors } = useAppTheme();

  // 화면에서 전달한 전송 제한에 더해 공백뿐인 입력은 발송하지 않는다.
  const sendDisabled = disabled || !draft.trim();

  return (
    <View style={styles.composer}>
      {aiNotice && <Text accessibilityRole="alert" style={styles.notice}>{aiNotice}</Text>}
      {notice && <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text>}
      {uncertain && authorityReady && <View style={styles.pending}>
        {!!pendingText && <Text style={styles.pendingText} numberOfLines={2} selectable>{pendingText}</Text>}
        <Button label="대화 확인 완료 · 작성 계속하기" secondary onPress={onClearUncertain} />
      </View>}
      {room && (!room.active || room.closed) && <Text style={styles.notice}>종료된 대화방에는 메시지를 보낼 수 없어요.</Text>}
      <View style={styles.inputRow}>
        <TextInput accessibilityLabel="메시지 입력" multiline maxLength={5000} value={draft} onChangeText={onDraftChange}
          onPressIn={onPrepareFocus} onFocus={onPrepareFocus}
          placeholder={uncertain ? "다음 메시지를 작성하세요" : "메시지를 입력하세요"}
          placeholderTextColor={colors.faint}
          editable={
            !sending
            && authorityReady
            && !!room?.active
            && !room.closed
          }
          style={styles.input} />
        <Pressable accessibilityRole="button" accessibilityLabel="메시지 보내기" accessibilityState={{ disabled: sendDisabled }}
          disabled={sendDisabled} onPress={onSend} style={[styles.send, sendDisabled && styles.disabled]}>
          <Text style={styles.sendLabel}>{sending ? "전송 중" : "보내기"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  notice: { color: colors.muted, fontSize: 12, lineHeight: 21 },
  pending: { backgroundColor: colors.warningSoft, borderRadius: 16, padding: 10, gap: 8 },
  pendingText: { color: colors.ink, fontSize: 14, lineHeight: 20 },
  composer: { flexShrink: 0, backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.line, padding: 12, gap: 10 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  input: { flex: 1, minHeight: 48, maxHeight: 140, borderRadius: 16, backgroundColor: colors.background, padding: 13, fontSize: 15, color: colors.ink, textAlignVertical: "top" },
  send: { borderRadius: 22, backgroundColor: colors.blue, minHeight: 48, paddingHorizontal: 15, justifyContent: "center" },
  sendLabel: { color: colors.onAccent, fontWeight: "700", fontSize: 13 },
  disabled: { opacity: 0.4 },
}));
