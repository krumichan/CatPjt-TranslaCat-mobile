// Account-book storage supports eight fractional digits. These helpers only
// aggregate displayed amounts; exchange-rate calculation remains on the server.
export const AMOUNT_SCALE = 8;

/** 금액을 장부 저장 정밀도의 정수 단위로 변환한다. 형식과 범위를 벗어나거나 정확히 표현할 수 없으면 예외다. */
export function decimalToUnits(value: number | string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!match) throw new Error("Invalid decimal amount.");

  // 실제 소수 길이와 지수에서 장부 배율을 먼저 산출한다.
  const fraction = match[3] ?? "";
  const shift = AMOUNT_SCALE - fraction.length + Number(match[4] ?? 0);
  if (!Number.isSafeInteger(shift) || Math.abs(shift) > 100) throw new Error("Invalid decimal scale.");

  // 나눗셈으로 유효 자릿수가 버려질 경우를 먼저 찾아 반올림 없이 거절한다.
  const unsigned = BigInt(match[2] + fraction);
  if (
    shift < 0
    && unsigned % (BigInt(10) ** BigInt(-shift)) !== BigInt(0)
  ) throw new Error("Amount exceeds storage precision.");

  const units = shift >= 0 ? unsigned * BigInt(10) ** BigInt(shift) : unsigned / BigInt(10) ** BigInt(-shift);
  return match[1] ? -units : units;
}

/** 장부의 정수 금액 단위를 소수 문자열로 복원한다. 소수부의 뒤쪽 0은 줄이고 부호는 유지한다. */
export function unitsToDecimal(units: bigint): string {
  const negative = units < BigInt(0);
  const digits = (negative ? -units : units).toString().padStart(AMOUNT_SCALE + 1, "0");
  const fraction = digits.slice(-AMOUNT_SCALE).replace(/0+$/, "");
  return `${negative ? "-" : ""}${digits.slice(0, -AMOUNT_SCALE)}${fraction ? `.${fraction}` : ""}`;
}

export function sumDecimalAmounts(amounts: (number | string)[]): string {
  return unitsToDecimal(amounts.reduce<bigint>((sum, amount) => sum + decimalToUnits(amount), BigInt(0)));
}
