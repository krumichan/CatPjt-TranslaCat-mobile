/** 숫자 입력의 정수부만 묶어 표시한다. 입력 중인 소수 자릿수와 끝의 소수점도 그대로 보존한다. */
export function formatDecimalInput(value: string | number | null | undefined): string {
  if (value == null) return "";

  const raw = String(value).replaceAll(",", "");
  if (!/^\d*(?:\.\d*)?$/.test(raw)) return raw;


  // 숫자 입력 중간 상태일 때만 표시 형식을 적용한다. 나머지는 호출 화면의 입력 검증에 맡긴다.
  const [integer, fraction] = raw.split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped || "0"}.${fraction}`;
}

export function isPositiveDecimal(value: string): boolean {
  return /^\d+(\.\d+)?$/.test(value.trim()) && /[1-9]/.test(value);
}

/** Input grouping is presentation only; retain all entered decimal digits. */
export function parsePositiveDecimalInput(value: string): string | null {
  const decimal = value.replaceAll(",", "").trim();
  return isPositiveDecimal(decimal) ? decimal : null;
}
