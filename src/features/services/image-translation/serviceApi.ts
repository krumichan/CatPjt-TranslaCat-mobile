import type { createApiClient } from "../../../api/client.ts";
import type {
  ImageSource, ImageTranslation, LanguagePair, OcrJob, OcrJobAccepted, WordDraft, WordEntry, WordList,
} from "./contracts.ts";

type Api = ReturnType<typeof createApiClient>;
const translationPath = "/image-translation/translations";
const ocrPath = "/image-translation/ocr-jobs";
const wordPath = "/wordbook/entries";

/** 동일한 요청 ID가 돌아온 경우에만 선택 표현의 번역을 반환한다. */
export async function translateExpression(
  api: Api, signal: AbortSignal, requestId: string, pair: LanguagePair, text: string, mode: "STILL" | "PREVIEW",
) {
  const result = await api.request<ImageTranslation>(translationPath, {
    method: "POST", signal, body: { requestId, mode, ...pair, segments: [{ id: "selected", text }] },
  });

  // 표현별 실패에서는 사용자가 정정한 원문을 화면에서 계속 사용할 수 있다.
  const segment = result?.requestId === requestId ? result.segments?.find(item => item.id === "selected") : null;
  if (segment?.status !== "TRANSLATED" || !segment.translatedText?.trim()) {
    throw new Error("TRANSLATION_FAILED");
  }
  return segment.translatedText;
}

/** 사용자가 확인한 단일 JPEG crop의 추가 OCR 작업을 접수한다. */
export function acceptOcr(api: Api, signal: AbortSignal, formData: FormData, idempotencyKey: string) {
  return api.request<OcrJobAccepted>(ocrPath, { method: "POST", signal, formData, idempotencyKey });
}

/** 현재 이미지의 OCR 작업을 읽는다. */
export function readOcr(api: Api, signal: AbortSignal, jobId: string) {
  return api.request<OcrJob>(ocrPath + "/" + encodeURIComponent(jobId), { signal });
}

/** 이미지가 닫히거나 바뀐 작업의 결과를 서버에서 제거한다. */
export function cancelOcr(api: Api, signal: AbortSignal, jobId: string) {
  return api.request<void>(ocrPath + "/" + encodeURIComponent(jobId), { method: "DELETE", signal });
}

/** 현재 계정의 단어장 목록을 한 번에 최대 20개 조회한다. 다음 페이지에는 서버가 준 커서와 같은 언어쌍을 넘겨야 한다. */
export function listWords(api: Api, signal: AbortSignal, pair: LanguagePair | null, cursor: string | null) {
  const params = new URLSearchParams({ limit: "20" });
  if (pair) {
    params.set("sourceLanguage", pair.sourceLanguage);
    params.set("targetLanguage", pair.targetLanguage);
  }

  // 필터를 먼저 구성한 뒤 해당 필터로 받은 불투명 커서를 붙인다. 첫 페이지 요청에는 커서가 없다.
  if (cursor) params.set("cursor", cursor);
  return api.request<WordList>(wordPath + "?" + params.toString(), { signal });
}

/** 확인한 표현을 계정 단어장에 저장하고 중복일 때 기존 항목을 받는다. */
export function createWord(api: Api, signal: AbortSignal, draft: WordDraft, sourceKind: ImageSource, idempotencyKey: string) {
  return api.request<{ entry: WordEntry; duplicate: boolean }>(wordPath, {
    method: "POST", body: { ...draft, sourceKind }, signal, idempotencyKey,
  });
}

/** 충돌이 발생하거나 목록 버전이 오래됐을 때 계정의 최신 항목을 읽는다. */
export function readWord(api: Api, signal: AbortSignal, id: string) {
  return api.request<WordEntry>(wordPath + "/" + encodeURIComponent(id), { signal });
}

/** 현재 편집본에 대응하는 ETag로만 항목을 교체한다. */
export function replaceWord(api: Api, signal: AbortSignal, entry: WordEntry, draft: WordDraft) {
  return api.request<WordEntry>(wordPath + "/" + encodeURIComponent(entry.id), {
    method: "PUT", signal, body: draft, ifMatch: String(entry.version),
  });
}

/** 확인한 항목 버전으로만 삭제를 요청한다. */
export function deleteWord(api: Api, signal: AbortSignal, entry: WordEntry) {
  return api.request<void>(wordPath + "/" + encodeURIComponent(entry.id), {
    method: "DELETE", signal, ifMatch: String(entry.version),
  });
}
