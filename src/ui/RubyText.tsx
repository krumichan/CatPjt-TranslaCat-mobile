import { Text } from "react-native";

export type RubyRun = { text: string; reading?: string };

export function RubyText({ runs, fontSize = 15 }: { runs: RubyRun[]; fontSize?: number }) {
  return <>{runs.map(({ text, reading }, index) => (
    <Text key={index}>{text}{reading && <Text style={{ fontSize: fontSize * 0.78, opacity: 0.8 }}>（{reading}）</Text>}</Text>
  ))}</>;
}
