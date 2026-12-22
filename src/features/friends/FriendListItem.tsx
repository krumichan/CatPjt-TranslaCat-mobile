import { Pressable, Text, View } from "react-native";

import type { FriendEntry } from "./service";
import { useFriendsStyles } from "./friends-styles";

interface Props {
  friend: FriendEntry;
  choosingGroup: boolean;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
  onStartChat: () => void;
}

/** 친구의 닉네임과 공개 ID를 표시한다. 그룹 작성 중에는 선택을, 그 외에는 대화 시작 동작을 호출 화면으로 전달한다. */
export function FriendListItem({ friend, choosingGroup, selected, disabled, onToggle, onStartChat }: Props) {
  const styles = useFriendsStyles();
  return (
    <View style={styles.friendRow}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{friend.nickname.slice(0, 1) || "친"}</Text>
      </View>
      <View style={styles.grow}>
        <Text style={styles.name}>{friend.nickname}</Text>
        <Text style={styles.helper}>@{friend.publicId}</Text>
      </View>
      {choosingGroup ? (
        <Pressable
          accessibilityRole="checkbox"
          aria-checked={selected}
          accessibilityLabel={`${friend.nickname} 그룹에 선택`}
          accessibilityState={{ checked: selected, disabled }}
          disabled={disabled}
          onPress={onToggle}
          style={[styles.select, selected && styles.selected]}
        >
          <Text style={styles.selectText}>{selected ? "선택됨" : "선택"}</Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${friend.nickname}와 대화 시작`}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onStartChat}
          style={styles.select}
        >
          <Text style={styles.selectText}>대화</Text>
        </Pressable>
      )}
    </View>
  );
}
