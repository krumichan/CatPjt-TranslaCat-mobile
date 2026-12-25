// 외부 주소, 계정 ID, 제목을 저장하지 않고 앱이 직접 제공하는 메뉴만 다룬다.
export const servicePaths = {
  photo: "/image-translation",
  voice: "/voice",
  words: "/wordbook",
  ledger: "/ledger",
  novels: "/novels",
  learning: "/learning",
  listening: "/listening",
  chat: "/",
  support: "/support",
} as const;

export type ServiceId = keyof typeof servicePaths;
export type HomeLayout = "resume" | "translate";
export type HomePreferences = { layout: HomeLayout; order: ServiceId[]; mascot: "white" | "ink" };

const ids = Object.keys(servicePaths) as ServiceId[];
export const defaultHome: HomePreferences = { layout: "resume", order: ids, mascot: "white" };

// 현재 앱에서 허용한 서비스 이름만 복원한다.
function isService(value: unknown): value is ServiceId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(servicePaths, value);
}

/** 이전 앱의 순서를 살리고 추가된 서비스는 끝에 둔다. 저장값이 잘못돼도 기본 홈을 제공한다. */
export function readHome(raw: string | null): HomePreferences {
  if (!raw) return defaultHome;
  try {
    const saved = JSON.parse(raw);
    const order: ServiceId[] = Array.isArray(saved?.order) ? saved.order.filter(isService) : [];

    return {
      mascot: saved?.mascot === "ink" ? "ink" : "white",
      layout: saved?.layout === "translate" ? "translate" : "resume",
      order: [...new Set([...order, ...ids])],
    };
  } catch {
    return defaultHome;
  }
}

/** 바로가기와 최근 목록에 서비스 설정과 소설 권한을 적용한다. 저장된 원래 순서는 그대로 돌려 쓸 수 있다. */
export function visibleServices(
  entries: ServiceId[],
  novels: boolean,
  listening: boolean,
  available?: Partial<Record<ServiceId, boolean>>,
) {
  return entries.filter(id => available?.[id] !== false
    && (id !== "novels" || novels) && (id !== "listening" || listening));
}

/** 열린 화면의 서비스만 기록한다. 상세 경로의 문서 이름이나 대화방·장부 번호는 남기지 않는다. */
export function recordVisit(entries: ServiceId[], path: string, available?: Partial<Record<ServiceId, boolean>>): ServiceId[] {
  const id = path.startsWith("/account-books/") ? "ledger"
    : path.startsWith("/chat/") || path === "/friends" || path === "/open" ? "chat"
    : ids.find(key => path === servicePaths[key] || path.startsWith(servicePaths[key] + "/"));

  if (!id || available?.[id] === false || entries[0] === id) return entries;
  return [id, ...entries.filter(item => item !== id)].slice(0, 5);
}

/** 보이는 두 서비스만 교환해 현재 권한으로 숨긴 메뉴의 원래 순서를 지킨다. */
export function swapShortcuts(order: ServiceId[], first: ServiceId, second: ServiceId) {
  if (!order.includes(first) || !order.includes(second)) return order;
  return order.map(id => id === first ? second : id === second ? first : id);
}
