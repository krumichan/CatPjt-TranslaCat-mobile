import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import type { ReceiptPhoto } from "./native-receipts";
import { Button, Sheet, useLedgerStyles } from "./ui";

/** 사진에서 두 모서리로 영수증 영역을 정한다. 선택을 적용하면 0~1 사이의 원본 기준 사각형을 반환한다. */
export function ReceiptRegionPicker({ photo, onClose, onSelect }: { photo: ReceiptPhoto; onClose: () => void; onSelect: (box: number[]) => void }) {
  const styles = useLedgerStyles();
  const [start, setStart] = useState<{ x: number; y: number } | null>(null), [box, setBox] = useState<number[] | null>(null), [width, setWidth] = useState(1);
  const height = width * photo.height / photo.width;
  return <Sheet title="영수증 영역 지정" onClose={onClose}><Text style={styles.text}>사진에서 영수증의 왼쪽 위와 오른쪽 아래를 차례로 눌러 주세요. 사진 전체를 쓸 수도 있어요.</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="영수증 영역의 두 모서리 선택" onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ width: "100%", aspectRatio: photo.width / photo.height }} onPress={event => {
        // 표시된 사진 크기를 기준으로 좌표를 정규화하고 모서리 입력 순서와 관계없이 경계를 계산한다.
        const x = Math.max(0, Math.min(1, event.nativeEvent.locationX / width)), y = Math.max(0, Math.min(1, event.nativeEvent.locationY / height));
        if (!start || box) {
          setStart({ x, y });
          setBox(null);
        } else {
          const next = [
            Math.min(start.x, x),
            Math.min(start.y, y),
            Math.max(start.x, x),
            Math.max(start.y, y)
          ];
          if (next[2] > next[0] && next[3] > next[1]) setBox(next);
        }
      }}>
      <Image pointerEvents="none" source={{ uri: photo.uri }} style={{ width: "100%", height: "100%" }} resizeMode="contain" />
      {box && <View pointerEvents="none" style={{ position: "absolute", left: box[0] * width, top: box[1] * height, width: (box[2] - box[0]) * width, height: (box[3] - box[1]) * height, borderWidth: 3, borderColor: "#285F99", backgroundColor: "#285F9922" }} />}
    </Pressable>
    <Text accessibilityLiveRegion="polite" style={styles.hint}>{box ? "영역을 선택했어요." : start ? "반대쪽 모서리를 눌러 주세요." : "첫 모서리를 눌러 주세요."}</Text>
    <Button label="선택 영역 적용" disabled={!box} onPress={() => { if (box) onSelect(box); }} /><Button label="사진 전체 영역 사용" secondary onPress={() => onSelect([0, 0, 1, 1])} />
  </Sheet>;
}
