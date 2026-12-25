/** 기존 메뉴 ID의 의미를 유지하며 채팅과 계정 관리는 선택 모듈 설정 밖에 둔다. */
export type OptionalService = "photo" | "voice" | "words" | "ledger" | "novels" | "learning" | "listening";
export type ServiceAvailability = Readonly<Record<OptionalService, boolean>>;

/** 선택 모듈의 거부 목록을 적용한다. 듣기는 기존 명시 활성화 값을 유지하며 나머지는 기본 활성화다. */
export function resolveServiceAvailability(disabled: unknown, listeningEnabled: boolean): ServiceAvailability {
  const disabledIds = new Set(Array.isArray(disabled) ? disabled : []);
  return {
    photo: !disabledIds.has("photo"),
    voice: !disabledIds.has("voice"),
    words: !disabledIds.has("words"),
    ledger: !disabledIds.has("ledger"),
    novels: !disabledIds.has("novels"),
    learning: !disabledIds.has("learning"),
    listening: listeningEnabled && !disabledIds.has("listening"),
  };
}
