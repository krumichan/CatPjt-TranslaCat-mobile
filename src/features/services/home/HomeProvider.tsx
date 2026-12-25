import { usePathname } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { runtime } from "@/config/runtime";
import { defaultHome, readHome, recordVisit, type HomePreferences, type ServiceId } from "./model";

type PreferenceState = { owner: string | null; value: HomePreferences; failed: boolean };
type HomeContextValue = HomePreferences & {
  recent: ServiceId[];
  save: (next: HomePreferences) => void;
  failed: boolean;
};
const HomeContext = createContext<HomeContextValue>({ ...defaultHome, recent: [], save: () => {}, failed: false });

// 순서와 화면 선택만 기기에 저장한다. 계정 전환 후에는 다른 계정의 설정을 읽지 않는다.
async function loadSettings(key: string) {
  return Platform.OS === "web" ? globalThis.localStorage?.getItem(key) ?? null : SecureStore.getItemAsync(key);
}

async function storeSettings(key: string, value: HomePreferences) {
  const raw = JSON.stringify(value);
  if (Platform.OS === "web") globalThis.localStorage.setItem(key, raw);
  else await SecureStore.setItemAsync(key, raw);
}

/** 앱 탐색은 유지하면서 홈 설정은 사용자별로 복원한다. 방문 기록은 현재 세션 메모리에서만 사용한다. */
export function HomeProvider({ children }: { children: ReactNode }) {
  const { user, sessionKey, status } = useAuth();
  const path = usePathname();
  const owner = status === "signedIn" ? sessionKey : null;
  const key = owner && user ? "translacat.home.v1." + user.id : null;
  const [settings, setSettings] = useState<PreferenceState>({ owner: null, value: defaultHome, failed: false });
  const [history, setHistory] = useState<{ owner: string | null; recent: ServiceId[] }>({ owner: null, recent: [] });
  const revision = useRef(0);
  const writes = useRef(Promise.resolve());

  // 계정 또는 방문 서비스가 달라졌을 때만 이전 목록을 교체한다. 첫 채팅 탭은 방문 기록에서 뺀다.
  const entries = history.owner === owner ? history.recent : [];
  const recent = owner && path !== "/" ? recordVisit(entries, path, runtime.services) : entries;
  if (history.owner !== owner || history.recent !== recent) setHistory({ owner, recent });

  // 같은 계정으로 곧바로 재로그인해도 마지막 저장이 끝난 뒤 복원한다.
  useEffect(() => {
    let active = true;
    const requested = revision.current;
    if (key) {
      void writes.current.then(() => loadSettings(key)).then(raw => {
        if (active && requested === revision.current) setSettings({ owner, value: readHome(raw), failed: false });
      }).catch(() => {
        if (active && requested === revision.current) setSettings({ owner, value: defaultHome, failed: true });
      });
    }
    return () => { active = false; };
  }, [key, owner]);

  // 화면에는 즉시 적용하고 연속 저장은 순서대로 실행한다. 실패해도 현재 선택을 유지한다.
  function save(value: HomePreferences) {
    if (!key) return;
    const request = ++revision.current;
    setSettings({ owner, value, failed: false });
    writes.current = writes.current.then(() => storeSettings(key, value)).catch(() => {
      if (request === revision.current) setSettings(previous => previous.owner === owner ? { ...previous, failed: true } : previous);
    });
  }

  return <HomeContext.Provider value={{
    ...(settings.owner === owner ? settings.value : defaultHome),
    recent,
    failed: settings.owner === owner && settings.failed,
    save,
  }}>{children}</HomeContext.Provider>;
}

/** 설정과 홈에서 동일한 현재 계정의 배치·순서·세션 기록을 사용한다. */
export function useHome() {
  return useContext(HomeContext);
}
