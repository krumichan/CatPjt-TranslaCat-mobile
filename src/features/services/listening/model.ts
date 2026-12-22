/** 서버가 공개한 회차의 시작·끝은 원본 음원의 밀리초 단위다. */
export type Episode = {
  id: string;
  title: string;
  audio?: string;
  kind: "radio" | "shorts" | "world" | "drama";
  level: string;
  slot?: string;
  lines: {
    speaker: string;
    ja: string;
    ko: string;
    reading: string;
    term?: string;
    note?: string;
    startMs: number;
    endMs: number;
  }[];
};

export type Mark = { episode: string; line: number; kind: "saved" | "rewind" };

/** 이동이나 배속 변경 후에도 기기에서 읽은 재생 시간을 기준으로 자막을 선택한다. */
export function activeLine(episode: Episode, seconds: number) {
  let index = 0;
  for (const line of episode.lines) {
    if (line.startMs > seconds * 1000) break;
    index++;
  }
  return Math.max(0, index - 1);
}
