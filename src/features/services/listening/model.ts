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
export type ListeningTab = "all" | Mark["kind"];
export type ListeningQueueItem = { entry: Episode; line: number };

/** 회차 ID를 한 번만 색인한다. 중복 ID가 있으면 기존 조회와 같이 첫 항목을 사용한다. */
export function indexEpisodes(episodes: readonly Episode[]): ReadonlyMap<string, Episode> {
  const result = new Map<string, Episode>();
  for (const episode of episodes) {
    if (!result.has(episode.id)) result.set(episode.id, episode);
  }
  return result;
}

/** 카탈로그 또는 표시 목록의 순서를 유지하며, 현재 열 수 있는 회차와 대사만 반환한다. */
export function listeningQueue(
  tab: ListeningTab,
  episodes: readonly Episode[],
  byId: ReadonlyMap<string, Episode>,
  marks: readonly Mark[],
): ListeningQueueItem[] {
  if (tab === "all") return episodes.map(entry => ({ entry, line: 0 }));

  return marks.flatMap(mark => {
    if (mark.kind !== tab) return [];
    const entry = byId.get(mark.episode);
    return entry?.lines[mark.line] ? [{ entry, line: mark.line }] : [];
  });
}

/** 서버가 수락한 표시를 반영한다. 아직 읽지 않은 캐시는 만들지 않고, 읽은 빈 목록에는 첫 표시를 추가한다. */
export function applySavedMark(
  marks: Mark[] | null | undefined,
  mark: Mark,
  enabled: boolean,
): Mark[] | null | undefined {
  if (marks === undefined) return undefined;

  // 서버는 회차·대사·종류의 조합으로 저장하며 새 항목을 먼저 반환한다.
  const items = marks ?? [];
  const index = items.findIndex(item => item.episode === mark.episode
    && item.line === mark.line && item.kind === mark.kind);
  if (enabled) return index < 0 ? [mark, ...items] : marks;
  return index < 0 ? marks : [...items.slice(0, index), ...items.slice(index + 1)];
}

/** 이동이나 배속 변경 후에도 기기에서 읽은 재생 시간을 기준으로 자막을 선택한다. */
export function activeLine(episode: Episode, seconds: number) {
  let index = 0;
  for (const line of episode.lines) {
    if (line.startMs > seconds * 1000) break;
    index++;
  }
  return Math.max(0, index - 1);
}
