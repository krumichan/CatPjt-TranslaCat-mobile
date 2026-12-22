import type { AppLanguage } from "../../../ui/appLanguage.ts";
import type { RubyRun } from "../../../ui/RubyText.tsx";
import type { CatalogText, NovelSegment, NovelTargetLanguage } from "./contracts.ts";
import { novelTranslation } from "./translationLanguage.ts";

export type ReaderView = "source" | "both" | "translation";

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

// 표시용 문자 참조만 해석한다. 유효한 유니코드 문자가 아닌 숫자 참조는 원문 그대로 둔다.
function decode(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, name: string) => {
    if (!name.startsWith("#")) return entities[name.toLowerCase()] ?? match;

    const code = name[1].toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match;
  });
}

/** 웹과 같은 루비 표기를 모바일의 텍스트와 읽기 묶음으로 변환한다. 입력이 비면 빈 배열을 돌려준다. */
export function rubyRuns(value: string | null | undefined): RubyRun[] {
  if (!value) return [];
  // 웹과 같은 루비 태그만 읽기 정보로 해석하고 다른 태그는 일반 텍스트로 둔다.
  const runs: RubyRun[] = [];
  let base = "";
  let annotation: "rt" | "rp" | null = null;
  let reading = "";

  // 태그 경계에서 본문이 있는 묶음만 현재 읽기와 함께 기록하고 버퍼를 초기화한다. 새 본문에 이전 읽기가 연결되지 않게 한다.
  function flush() {
    if (base) runs.push(reading ? { text: base, reading } : { text: base });
    base = "";
    reading = "";
  }

  // 먼저 지원하는 태그를 나눠야 문자 참조로 들어온 꺾쇠가 실제 태그로 오해되지 않는다.
  for (const token of value.split(/(<\/?(?:ruby|rb|rt|rp)>|<br\s*\/?>)/gi)) {
    if (!token) continue;

    const tag = token.toLowerCase();
    if (tag === "<ruby>" || tag === "</ruby>" || tag === "<rb>") {
      annotation = null;
      flush();
    } else if (tag === "<rt>" || tag === "<rp>") {
      annotation = tag === "<rt>" ? "rt" : "rp";
    } else if (tag === "</rt>" || tag === "</rp>") {
      if (tag === "</rt>") flush();
      annotation = null;
    } else if (tag !== "</rb>") {
      const text = /^<br\s*\/?>$/i.test(token) ? "\n" : decode(token);
      if (annotation === "rt") reading += text;
      else if (!annotation) base += text;
    }
  }

  // 마지막 태그 뒤의 일반 텍스트도 결과에 남긴다.
  flush();
  return runs;
}

// 정규 원문을 우선한다. raw의 루비는 읽기를 제외한 본문이 같은 경우에만 채택한다.
function sourceRuns(plain: string, raw: string): RubyRun[] {
  const runs = rubyRuns(plain || raw);
  if (!plain
    || plain === raw
    || runs.some(run => run.reading)) return runs;

  // 읽기를 복원하기 전에 raw 본문이 화면의 원문과 실제로 일치하는지 확인한다.
  const annotated = rubyRuns(raw);
  return annotated.some(run => run.reading)
    && annotated.map(run => run.text).join("") === runs.map(run => run.text).join("") ? annotated : runs;
}

/** 리더 계약에서 검증한 UTF-16 루비 범위를 본문에 합친다. 토큰이 없는 옛 응답은 표시용 태그를 사용한다. */
export function segmentRuns(segment: Pick<NovelSegment, "plainJa" | "rawJa" | "rubyTokens">): RubyRun[] {
  if (!segment.rubyTokens?.length) return sourceRuns(segment.plainJa, segment.rawJa);
  // 리더 계약에서 검증한 원문 오프셋을 그대로 사용한다.
  const runs: RubyRun[] = [];
  let offset = 0;
  for (const token of segment.rubyTokens) {
    runs.push(...rubyRuns(segment.plainJa.slice(offset, token.startOffset)), { text: token.text, reading: token.reading });
    offset = token.endOffset;
  }
  // 마지막 읽기 범위 뒤의 원문도 빠짐없이 추가한다.
  runs.push(...rubyRuns(segment.plainJa.slice(offset)));
  return runs;
}

/** 앱 언어에 맞는 기본 리더 모드인 원문, 병기, 번역 중 하나를 돌려준다. */
export function defaultReaderView(language: AppLanguage): ReaderView {
  return language === "jp" ? "source" : language === "jpko" ? "both" : "translation";
}

/** UI 모드와 번역 언어에 맞춰 제목 또는 설명의 표시 묶음을 만든다. 번역이 없으면 읽을 수 있는 원문을 사용한다. */
export function novelDisplayRuns(value: CatalogText, language: AppLanguage, target: NovelTargetLanguage = "ko"): RubyRun[] {
  const translated = novelTranslation(value, target);
  const view = target === "en" && language === "jp" ? "translation" : defaultReaderView(language);
  if (view === "translation" && translated) return rubyRuns(translated);

  // 번역 단독 화면을 먼저 처리한 뒤, 병기나 번역 누락에 필요한 원문과 루비를 구성한다.
  const source = sourceRuns(value.ja, value.rawJa);
  return view === "both" && translated && source.length
    ? [...source, { text: "\n" }, ...rubyRuns(translated)]
    : source.length ? source : rubyRuns(translated);
}
