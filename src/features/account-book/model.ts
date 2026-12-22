import { ApiError } from "../../api/client.ts";
import { AMOUNT_SCALE, decimalToUnits } from "./decimalMoney.ts";

/** API 식별자를 안전한 양의 정수로 변환한다. 숫자 문자열을 허용하며 손실 가능하거나 부적합한 값은 예외다. */
export function validId(value: unknown): number {
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new Error("잘못된 항목 번호예요.");
  return id;
}

/** 정수 20자리와 소수 8자리 이내의 입력을 문자열로 정규화한다. 기본적으로 0은 거절하고 소수 끝자리는 보존한다. */
export function moneyInput(value: string, allowZero = false): string {
  const input = value.trim();
  if (!/^\d{1,20}(?:\.\d{1,8})?$/.test(input) || (!allowZero && !/[1-9]/.test(input))) {
    throw new Error("금액은 0보다 큰 숫자로, 정수 20자리·소수 8자리 이내로 입력해 주세요.");
  }
  return input.replace(/^0+(?=\d)/, "");
}

export function validDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + "T00:00:00Z"))
    || new Date(value + "T00:00:00Z").toISOString().slice(0, 10) !== value) throw new Error("올바른 날짜를 선택해 주세요.");
  return value;
}

/** 앞뒤 공백을 뺀 실제 입력이 1자 이상 max 이하면 반환한다. 다른 경우 필드 이름을 담은 입력 오류를 낸다. */
export function requiredText(value: string, label: string, max = 100): string {
  const result = value.trim();
  if (!result || result.length > max) throw new Error(`${label}: 1~${max}자로 입력해 주세요.`);
  return result;
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 연·월 입력을 2000~9999년과 1~12월의 정수로 바꾼다. 범위 밖의 값이나 분수는 예외다. */
export function period(year: string | number, month: string | number) {
  const y = Number(year), m = Number(month);
  if (!Number.isInteger(y)
    || y < 2000
    || y > 9999
    || !Number.isInteger(m)
    || m < 1
    || m > 12) throw new Error("연도는 2000~9999, 월은 1~12로 입력해 주세요.");
  return { year: y, month: m };
}

/** 금액을 숫자로 재변환하지 않고 그룹 구분과 통화 문자열을 붙인다. 값이 없으면 대시, 숫자 형식이 아니면 원문을 표시한다. */
export function formatMoney(value: number | string | null | undefined, currency = "") {
  if (value === null || value === undefined) return "—";

  const text = String(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return `${text} ${currency}`.trim();

  const [whole, fraction] = text.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction ? "." + fraction : ""}${currency ? " " + currency : ""}`;
}

type LedgerCurrency = {
  currencyCode?: string | null;
  currencySymbol?: string | null;
  currencyDecimalPlaces?: number | null;
};

const standardCurrencyPlaces = new Map<string, number>();

/** 저장 정밀도 안의 설정값을 사용하며 생략된 경우 통화의 표준 표시 자릿수를 구해 캐시에 보관한다. */
function currencyPlaces(code: string, configured: LedgerCurrency["currencyDecimalPlaces"]) {
  if (typeof configured === "number"
    && Number.isInteger(configured)
    && configured >= 0
    && configured <= AMOUNT_SCALE) return configured;


  // 명시 설정을 먼저 사용하고 구형 응답에만 기기 런타임의 통화 기준을 재사용한다.
  const cached = standardCurrencyPlaces.get(code);
  if (cached !== undefined) return cached;

  // 예전 응답에 소수 자릿수가 없으면 통화 코드의 표준 자릿수를 사용한다.
  const places = Math.min(
    AMOUNT_SCALE,
    new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2
  );
  standardCurrencyPlaces.set(code, places);
  return places;
}

/** 화면에 표시할 금액을 통화 자릿수에 맞춰 변환한다. 값이 없으면 대시를 표시하고 유효한 정밀도 변환이 안 되면 기본 표기를 사용한다. */
export function formatLedgerAmount(value: number | string | null | undefined, currency: LedgerCurrency) {
  if (value == null) return "—";

  const code = currency.currencyCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{3}$/.test(code)) return formatMoney(value, code);

  // 저장된 정밀도를 유지하고 화면에 표시할 때만 정확한 정수 연산으로 반올림한다.
  let units: bigint;
  try {
    units = decimalToUnits(typeof value === "string" ? value.trim() : value);
  } catch {
    return formatMoney(value, code);
  }

  // 저장된 값을 정수 단위로 읽은 뒤 화면 자릿수를 계산해 문자열에만 반올림을 적용한다.
  const places = currencyPlaces(code, currency.currencyDecimalPlaces);
  const divisor = BigInt(10) ** BigInt(AMOUNT_SCALE - places);
  const negative = units < BigInt(0);
  const rounded = ((negative ? -units : units) + divisor / BigInt(2)) / divisor;
  const digits = rounded.toString().padStart(places + 1, "0");
  const amount = formatMoney(places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits);
  const sign = negative && rounded !== BigInt(0) ? "-" : "";
  return currency.currencySymbol ? `${sign}${currency.currencySymbol}${amount}` : `${sign}${amount} ${code}`;
}

/** 가계부 오류를 화면 문구에 연결한다. 알 수 없는 API 오류의 쓰기 안내에는 저장 여부부터 확인하도록 표시한다. */
export function bookError(error: unknown, mutation = false): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : "요청을 처리하지 못했어요.";
  if (error.code === "SESSION_CHANGED" || error.status === 401) return "로그인이 만료됐어요. 다시 로그인해 주세요.";
  if (error.status === 403) return "이 가계부에 접근하거나 변경할 권한이 없어요.";
  if (error.status === 404) return "항목 또는 기능을 찾을 수 없어요. 새로고침 후 다시 확인해 주세요.";
  if (error.status === 409) return "이미 처리됐거나 내용이 변경됐어요. 최신 내역을 확인해 주세요.";
  if (error.status === 413) return "사진 용량이 너무 커요. 5MiB 이하의 사진을 선택해 주세요.";
  if (error.status === 429) return "요청이 많아요. 잠시 후 다시 시도해 주세요.";
  if (error.status === 400 || error.status === 422) return "입력 내용이나 환율 견적이 유효하지 않아요. 내용을 확인하고 다시 시도해 주세요.";
  if (error.code === "API_NOT_CONFIGURED") return "서버 연결 설정을 확인할 수 없어요.";

  // 원인을 특정하지 못한 쓰기 오류에는 곧바로 같은 요청을 반복하지 않도록 저장 확인을 안내한다.
  return mutation
    ? "처리 결과를 확인하지 못했어요. 내역을 새로고침해 저장 여부를 확인한 뒤 다시 시도해 주세요."
    : "불러오지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요.";
}
