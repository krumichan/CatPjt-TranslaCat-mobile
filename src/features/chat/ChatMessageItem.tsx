import * as Clipboard from "expo-clipboard";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { ChatLanguageSettings, ChatMessage, ChatRoomType } from "@/domain/chat/types";
import { createThemedStyles } from "@/ui/ThemeProvider";
import { ProfileAvatar } from "@/ui/ProfileAvatar";
import type { RubyRun } from "@/ui/RubyText";

import { japaneseTranslationText, preferredChatTranslation } from "./translationReadings";

interface ChatMessageItemProps {
  message: ChatMessage;
  currentUserId: string | undefined;
  currentOpenMemberId: string | null;
  roomType: ChatRoomType | undefined;
  language: ChatLanguageSettings | null;
  translationReadings?: ReadonlyMap<string, RubyRun[]>;
  firstUnreadMessageId: string | null;
  onOpenAiProfile: (aiMemberId: string) => void;
  onReport: (messageId: string) => void;
}

/** 메시지 한 건의 작성자·번역·읽음 상태를 표시한다. 공개 범위와 방의 신원 종류에 맞는 프로필·신고 동작만 연결한다. */
export function ChatMessageItem({ message, currentUserId, currentOpenMemberId, roomType, language,
  translationReadings, firstUnreadMessageId, onOpenAiProfile, onReport }: ChatMessageItemProps) {
  const styles = useStyles();
  // 계정·오픈채팅 별칭을 구분하고, 가려진 메시지의 프로필 동작과 번역을 노출하지 않는다.
  const hidden = message.contentVisibility !== undefined && message.contentVisibility !== "VISIBLE";
  const mine = message.senderType === "USER" && (
    message.senderUserId === currentUserId
    || (currentOpenMemberId !== null && message.sender?.openChatMemberId === currentOpenMemberId)
  );
  const system = message.senderType === "SYSTEM" || message.messageType === "SYSTEM";
  const aiMemberId = message.senderAiMemberId;
  const senderName = message.authorDeleted ? "탈퇴한 사용자" : hidden ? "숨겨진 메시지" : roomType === "OPEN" && message.senderType === "USER"
    ? message.sender?.nickname ?? "오픈채팅 참여자" : message.senderName ?? (message.senderType === "AI" ? "AI" : "참여자");

  // 사용자 언어 설정에 맞는 번역을 우선하고, 번역이 없으면 원문을 유지한다.
  const preferred = preferredChatTranslation(message, language);
  const translated = language?.showTranslation !== false && preferred?.status === "COMPLETED" ? preferred.translatedContent : null;
  const japanese = japaneseTranslationText(message, language);
  const runs = japanese ? translationReadings?.get(japanese) : undefined;
  const original = language?.showOriginal !== false || !translated;

  return (
    <View style={styles.messageItem}>
      {firstUnreadMessageId === message.id && <Text style={styles.unreadBoundary}>여기부터 읽지 않은 메시지</Text>}
      <View style={[styles.messageRow, mine && styles.mineRow, system && styles.systemRow]}>
        {!system && !hidden && !message.authorDeleted && roomType === "OPEN" && message.senderType === "USER" && (
          <ProfileAvatar name={senderName} imageUrl={message.sender?.profileImageUrl} size={32} />
        )}
        {!system && !hidden && (message.senderType === "AI" && aiMemberId ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${senderName} AI 공개 프로필 보기`}
            onPress={() => onOpenAiProfile(aiMemberId)}>
            <Text style={styles.sender}>{senderName} · AI ›</Text>
          </Pressable>
        ) : <Text style={styles.sender}>{senderName}{message.senderType === "AI" ? " · AI" : ""}</Text>)}
        <View style={[styles.bubble, mine && styles.mineBubble, system && styles.systemBubble]}>
          {message.status === "DELETED" ? <Text style={styles.deleted}>삭제된 메시지예요.</Text> : (
            <>
              {original && <Text selectable style={styles.messageText}>{message.content}</Text>}
              {/* 번역만 표시할 때에는 원문용 구분선을 남기지 않는다. */}
              {!!translated && <View style={original ? styles.translation : undefined}>
                {runs
                  ? <ChatRubyTranslation text={translated} runs={runs} />
                  : <Text selectable style={styles.messageText}>{translated}</Text>}
              </View>}
              {language?.showTranslation !== false && preferred?.status === "PENDING" && <Text style={styles.meta}>번역 중…</Text>}
              {language?.showTranslation !== false && preferred?.status === "FAILED" && <Text style={styles.meta}>번역하지 못했어요. 원문을 확인해 주세요.</Text>}
            </>
          )}
        </View>
        {!system && <View style={styles.footer}>
          <Text style={styles.meta}>{new Date(message.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}
            {message.unreadMemberCount !== null && message.unreadMemberCount > 0 ? ` · 안 읽음 ${message.unreadMemberCount}` : ""}</Text>
          {!mine && !hidden && !message.authorDeleted && message.status !== "DELETED" && <Pressable accessibilityRole="button" accessibilityLabel="이 메시지 신고"
            onPress={() => onReport(message.id)} style={styles.reportAction}>
            <Text style={styles.meta}>⋯</Text>
          </Pressable>}
        </View>}
      </View>
    </View>
  );
}

// 일본어 읽기를 원문과 같은 줄의 쌍으로 렌더링한다. 복사 동작은 읽기 표시를 포함하지 않은 번역 본문을 전달한다.
function ChatRubyTranslation({ text, runs }: { text: string; runs: RubyRun[] }) {
  const styles = useStyles();
  const copyTranslation = () => { void Clipboard.setStringAsync(text).catch(() => { }); };

  // 한자와 읽기를 하나의 인라인 블록으로 묶어 줄바꿈 때 함께 이동한다.
  return (
    <Text style={styles.rubyBase} accessibilityLabel={text}
      onLongPress={copyTranslation} accessibilityActions={[{ name: "longpress", label: "번역문 복사" }]}
      onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === "longpress") copyTranslation(); }}>
      {runs.map(({ text, reading }, index) => reading ? (
        <View key={index} style={styles.rubyPair}>
          <Text style={styles.rubyReading}>{reading}</Text>
          <Text style={styles.rubyBase}>{text}</Text>
        </View>
      ) : text)}
    </Text>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  messageItem: { width: "100%" },
  unreadBoundary: { textAlign: "center", color: colors.blueDark, backgroundColor: colors.blueSoft, padding: 8, borderRadius: 10, marginBottom: 14, fontSize: 12 },
  messageRow: { alignSelf: "flex-start", maxWidth: "88%", gap: 5 },
  mineRow: { alignSelf: "flex-end", alignItems: "flex-end" },
  systemRow: { alignSelf: "center", maxWidth: "95%" },
  sender: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  footer: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  reportAction: { minWidth: 44, minHeight: 36, justifyContent: "center", alignItems: "center" },
  bubble: { backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 10, borderWidth: 1, borderColor: colors.line, gap: 8 },
  mineBubble: { backgroundColor: colors.blueSoft, borderColor: colors.blueLine },
  systemBubble: { backgroundColor: colors.blueSoft, borderWidth: 0 },
  messageText: { color: colors.ink, fontSize: 15, lineHeight: 23 },
  rubyPair: { alignItems: "center" },
  rubyBase: { color: colors.ink, fontSize: 15 },
  rubyReading: { color: colors.muted, fontSize: 9 },
  translation: { borderLeftWidth: 3, borderLeftColor: colors.blue, paddingLeft: 10, paddingVertical: 2 },
  meta: { color: colors.muted, fontSize: 11, lineHeight: 18 },
  deleted: { color: colors.muted, fontSize: 13, fontStyle: "italic" },
}));
