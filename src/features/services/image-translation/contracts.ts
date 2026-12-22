/** 이미지 번역과 단어장이 공통으로 지원하는 언어와 입력 유형이다. */
export type ImageLanguage = "ja" | "ko" | "en";
export type ImageSource = "CAMERA_CAPTURE" | "SCREENSHOT_PICKER" | "SCREENSHOT_SHARE";
export type LanguagePair = { sourceLanguage: ImageLanguage; targetLanguage: ImageLanguage };

export const languagePairs: readonly LanguagePair[] = [
  { sourceLanguage: "ja", targetLanguage: "ko" },
  { sourceLanguage: "ko", targetLanguage: "ja" },
  { sourceLanguage: "en", targetLanguage: "ko" },
];

export type ImagePoint = readonly [x: number, y: number];
export type ImageArea = readonly [left: number, top: number, right: number, bottom: number];

export type OcrRegion = {
  segmentId: string;
  readingOrder: number;
  sourceText: string;
  polygon: readonly ImagePoint[];
  confidence: number | null;
};

export type OcrImage = {
  schemaVersion: 1;
  imageId: string;
  coordinateSpace: "image-pixels-top-left";
  image: { widthPx: number; heightPx: number; inputToImage: readonly number[] };
  status: "OK" | "NO_TEXT" | "UNCERTAIN";
  regions: readonly OcrRegion[];
};

export type OcrStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELED";
export type OcrJobAccepted = { jobId: string; status: OcrStatus; expiresAt: string };
export type OcrJob = OcrJobAccepted & { result: OcrImage | null; errorCode: string | null };

export type ImageTranslation = {
  requestId: string;
  segments: { id: string; status: "TRANSLATED" | "FAILED"; translatedText: string | null; errorCode: string | null }[];
};

export type WordDraft = LanguagePair & {
  sourceText: string;
  targetText: string;
  context: string | null;
  sourceLabel: string | null;
};

export type WordEntry = WordDraft & {
  id: string;
  sourceKind: ImageSource;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type WordList = { items: WordEntry[]; nextCursor: string | null };
