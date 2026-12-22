export type NovelTargetLanguage = "ko" | "en";
export interface NovelPlatform { id: number; code: string; nameJa: string; nameKo: string }
export interface NovelGenre { id: number; identifier: string; nameJa: string; nameKo: string }
export interface RankingPeriod { code: string; label: string }
export interface PageNumber {
  currentPage: number;
  prevPage: number | null;
  nextPage: number | null;
}
export interface NovelDetail {
  pageInfo: PageNumber;
  title: CatalogText;
  author: CatalogText;
  synopsis: CatalogText;
  episodes: { sequence: number; identifier: string; title: CatalogText }[];
}
export interface CatalogText { rawJa: string; ja: string; ko: string | null; translatedText?: string | null; targetLanguage?: NovelTargetLanguage }

export interface CatalogSelector {
  kind: "RANKING" | "SEARCH";
  period?: string;
  genreId?: string;
  keyword?: string;
  page: number;
  language: "ja" | "ko" | "en";
}
export interface CatalogItem {
  itemId: string;
  identifier: string;
  rank: number | null;
  sourcePosition: number;
  status: "READY" | "FAILED" | "PENDING" | "RUNNING";
  title: CatalogText;
  author: CatalogText;
  synopsis: CatalogText;
  statusText: CatalogText;
  genreText: string;
  isShortStory: boolean;
  arrivalSequence: number;
  errorCode: string | null;
  cached: boolean;
}
export interface CatalogSnapshot {
  snapshotId: string;
  eventSequence: number;
  state: "RUNNING" | "PARTIAL" | "SUCCEEDED" | "CANCELLED";
  total: number;
  ready: number;
  failed: number;
  pageInfo: PageNumber | null;
  selector: CatalogSelector;
  items: CatalogItem[];
  traceId?: string;
}

export type NovelLanguage = "ja" | "ko" | "en";
export type ReadingMode = "all" | "single" | "from";
export type SegmentStatus = "PENDING" | "SUCCEEDED" | "FAILED";
export type ReaderState = "SOURCE_READY" | "QUEUED" | "RUNNING" | "PARTIAL" | "SUCCEEDED" | "FAILED" | "CANCELLED";

export interface NovelSegment {
  id: string;
  paragraphId: string;
  order: number;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  rawJa: string;
  plainJa: string;
  ko: string | null;
  translatedText?: string | null;
  targetLanguage?: NovelTargetLanguage;
  status: SegmentStatus;
  errorCode: string | null;
  rubyTokens?: { startOffset: number; endOffset: number; text: string; reading: string }[];
}

export interface ReaderSnapshot {
  targetLanguage?: NovelTargetLanguage;
  revision: string;
  segmentationVersion: string;
  title: { rawJa: string; ja: string; ko: string | null; translatedText?: string | null; targetLanguage?: NovelTargetLanguage };
  pagerInfo: { prevIdentifier: string | null; nextIdentifier: string | null; listIdentifier: string } | null;
  segments: NovelSegment[];
  totalSegments: number;
  completedSegments: number;
  state: ReaderState;
  jobId: string | null;
  eventSequence: number;
  durableComplete: boolean;
  traceId?: string;
  runTraceId?: string;
  audioPolicyVersion?: string;
  policyVersion?: string;
  glossaryVersion?: string;
  transport?: NovelTransportTiming;
  execution?: { executionDeadlineMs?: number; jobElapsedMs?: number; profileIdentity?: string };
  timings?: { sourceFetchIncluded?: boolean };
  initialAttemptState?: ReaderState;
  recovery?: { repairId: string; state: ReaderState; targetIds: string[]; committedIds: string[]; errorCode: string | null; traceId: string } | null;
}

export interface NovelTransportTiming {
  traceId?: string;
  requestToHeadersMs: number;
  bodyReadMs: number;
  beDurationMs?: number;
  beAuthDispatchMs?: number;
  upstreamHeadersMs?: number;
  upstreamDurationMs?: number;
  beValidationMs?: number;
}

