export type AppLanguage = "ko" | "jp" | "jpko";

export function isAppLanguage(value: unknown): value is AppLanguage {
  return value === "ko" || value === "jp" || value === "jpko";
}

/** 현재 앱 언어로 번역 문구를 고른다. 병기 모드는 두 문구가 다를 경우에만 일본어와 한국어를 함께 보여 준다. */
export function appText(language: AppLanguage, ko: string, ja: string, separator = "\n"): string {
  if (language === "jp") return ja || ko;
  if (language === "jpko" && ko && ja && ko !== ja) return ja + separator + ko;
  return ko || ja;
}
