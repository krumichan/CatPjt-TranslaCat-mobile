import type { CatalogSnapshot, CatalogSelector } from "./contracts.ts";

/**
 * 목록 종류·필터·페이지·언어를 고정 순서로 묶어 같은 조회 조건인지 비교할 키를 만든다.
 */
export const catalogSelectorKey = (selector: CatalogSelector) => JSON.stringify([
  selector.kind,
  selector.period ?? "",
  selector.genreId ?? "",
  selector.keyword ?? "",
  selector.page,
  selector.language
]);

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
const id = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(value);
// 목록 카드의 본문과 번역 필드가 안전한 표시 길이와 지원 언어 범위에 있는지 검사한다.
const unit = (value: unknown) => record(value) && typeof value.rawJa === "string" && typeof value.ja === "string"
  && (value.ko === null || typeof value.ko === "string")
  && (value.translatedText === undefined || value.translatedText === null || typeof value.translatedText === "string")
  && (value.targetLanguage === undefined || ["ko", "en"].includes(String(value.targetLanguage)))
  && [value.rawJa, value.ja, value.ko ?? "", value.translatedText ?? ""].every(text => String(text).length <= 100_000);

/**
 * 서버가 제공한 목록의 현재 페이지를 검사해 화면용 스냅샷으로 반환한다.
 * 페이지 형식, 개별 항목, 영어 번역 대상, 집계가 맞지 않으면 해당 단계의 계약 오류를 던진다.
 */
export function parseCatalog(value: unknown): CatalogSnapshot {
  // 서버가 확보한 현재 페이지와 완료 이벤트만 받는다. 배열 인덱스로 rank/ID를 만들지 않는다.
  if (!record(value)
    || !id(value.snapshotId)
    || !integer(value.eventSequence)
    || !integer(value.total)
    || Number(value.total) > 100
   
    || !integer(value.ready)
    || !integer(value.failed)
    || !["RUNNING", "PARTIAL", "SUCCEEDED", "CANCELLED"].includes(String(value.state))
   
    || !record(value.selector)
    || !["RANKING", "SEARCH"].includes(String(value.selector.kind))
   
    || !["ja", "ko", "en"].includes(String(value.selector.language))
    || !integer(value.selector.page)
    || Number(value.selector.page) < 1
   
    || !Array.isArray(value.items)
    || value.items.length > Number(value.total))
    throw new Error("INVALID_CATALOG_CONTRACT");

  // 카드 ID와 작품 ID를 따로 확인하고, 수신 순서와 상태별 집계를 실제 항목에서 확인한다.
  const ids = new Set();
  const works = new Set();
  let lastArrival = -1;
  let ready = 0;
  let failed = 0;
  for (const item of value.items) {
    if (!record(item)
      || !id(item.itemId)
      || !id(item.identifier)
      || ids.has(item.itemId)
      || works.has(item.identifier)
      || !(item.rank === null || integer(item.rank))
      || !integer(item.sourcePosition)
     
      || !integer(item.arrivalSequence)
      || Number(item.arrivalSequence) <= lastArrival
      || !["READY", "FAILED", "PENDING", "RUNNING"].includes(String(item.status))
      || !unit(item.title)
      || !unit(item.author)
     
      || !unit(item.synopsis)
      || !unit(item.statusText)
      || typeof item.isShortStory !== "boolean"
      || typeof item.cached !== "boolean"
      || !(item.errorCode === null
      || typeof item.errorCode === "string"))
      throw new Error("INVALID_CATALOG_ITEM");
    // 영어 selector가 한국어 캐시를 완료 결과로 반환해도 화면에 섞지 않는다.
    if (value.selector.language === "en" && [item.title, item.author, item.synopsis, item.statusText].some(field =>
      !record(field) || field.targetLanguage !== "en" || field.ko !== null)) throw new Error("INVALID_TRANSLATION_TARGET");

    ids.add(item.itemId);
    works.add(item.identifier);
    lastArrival = Number(item.arrivalSequence);
    if (item.status === "READY") ready++;
    if (item.status === "FAILED") failed++;
  }

  // 모든 카드를 확인한 뒤 서버 집계와 비교한다. 성공 상태는 전체 항목이 준비됐을 때만 허용한다.
  if (ready !== value.ready
    || failed !== value.failed
    || (value.state === "SUCCEEDED" && ready !== value.total)) throw new Error("INVALID_CATALOG_COUNTS");
  return value as unknown as CatalogSnapshot;
}

/**
 * 동일 목록의 새 스냅샷을 기존 화면에 적용할 수 있는지 반환한다.
 * 이전 카드의 식별자·위치·원본 순위를 유지하며 완료로 표시된 본문도 그대로여야 한다.
 */
export function acceptCatalog(previous: CatalogSnapshot, next: CatalogSnapshot) {
  // 같은 스냅샷에서 먼저 받은 카드의 위치를 고정한다. 아직 준비되지 않은 카드는 같은 자리의 새 결과로 갱신할 수 있다.
  return previous.snapshotId === next.snapshotId
    && next.eventSequence >= previous.eventSequence
    && catalogSelectorKey(previous.selector) === catalogSelectorKey(next.selector)
    && previous.total === next.total
    && previous.items.every((item, index) => {
      const candidate = next.items[index];
      return !!candidate
        && candidate.itemId === item.itemId
        && candidate.identifier === item.identifier
        && candidate.rank === item.rank
        && candidate.sourcePosition === item.sourcePosition
        && candidate.arrivalSequence === item.arrivalSequence
        && (item.status !== "READY" || (candidate.status === "READY" && ["title", "author", "synopsis", "statusText"].every(key =>
          JSON.stringify(item[key as "title"]) === JSON.stringify(candidate[key as "title"]))));
    });
}

/**
 * 목록을 수신 순서로 반환하거나 복사한 배열을 원본 순서로 정렬한다. 스냅샷의 배열은 바꾸지 않는다.
 */
export function orderedCatalogItems(snapshot: CatalogSnapshot, sort: "arrival" | "source") {
  return sort === "arrival" ? snapshot.items : [...snapshot.items].sort((a, b) => a.sourcePosition - b.sourcePosition);
}
