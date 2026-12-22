import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";

import { appText, isAppLanguage, type AppLanguage } from "./appLanguage";

const key = "translacat.language.v1";
const LanguageContext = createContext<{ language: AppLanguage; setLanguage: (value: AppLanguage) => void }>({
  language: "ko",
  setLanguage: () => { },
});

async function readLanguage() {
  return Platform.OS === "web" ? globalThis.localStorage?.getItem(key) : SecureStore.getItemAsync(key);
}

async function writeLanguage(value: AppLanguage) {
  if (Platform.OS === "web") globalThis.localStorage?.setItem(key, value);
  else await SecureStore.setItemAsync(key, value);
}

/** 현재 언어를 기기 환경에 맞게 복원하고 바꾼다. 복원 응답보다 화면에서 직접 고른 값을 우선한다. */
export function AppLanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<AppLanguage>("ko");
  const edited = useRef(false);
  const writes = useRef(Promise.resolve());

  // 저장값 복원이 늦어도 사용자가 방금 선택한 값을 우선한다.
  useEffect(() => {
    let active = true;
    void readLanguage().then(value => {
      if (active && !edited.current && isAppLanguage(value)) setLanguage(value);
    }).catch(() => { });
    return () => { active = false; };
  }, []);

  // 화면에는 바로 적용하고 저장 작업은 선택 순서대로 실행해 늦은 쓰기가 최신 언어를 덮지 않게 한다.
  function select(value: AppLanguage) {
    edited.current = true;
    setLanguage(value);
    writes.current = writes.current.then(() => writeLanguage(value)).catch(() => { });
  }

  return <LanguageContext.Provider value={{ language, setLanguage: select }}>{children}</LanguageContext.Provider>;
}

export function useAppLanguage() {
  const value = useContext(LanguageContext);
  return { ...value, t: (ko: string, ja: string, separator?: string) => appText(value.language, ko, ja, separator) };
}
