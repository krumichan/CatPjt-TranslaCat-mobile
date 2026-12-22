import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, useColorScheme } from "react-native";

import { colors, darkColors } from "./theme";

type AppearancePreference = "system" | "light" | "dark";
type AppTheme = {
  mode: "light" | "dark";
  colors: typeof colors;
  preference: AppearancePreference;
  setPreference: (preference: AppearancePreference) => void;
};

const storageKey = "translacat.appearance.v1";
const ThemeContext = createContext<AppTheme>({
  mode: "light", colors, preference: "system", setPreference: () => { },
});

async function readPreference() {
  return Platform.OS === "web" ? globalThis.localStorage?.getItem(storageKey) : SecureStore.getItemAsync(storageKey);
}

async function writePreference(value: AppearancePreference) {
  if (Platform.OS === "web") globalThis.localStorage?.setItem(storageKey, value);
  else await SecureStore.setItemAsync(storageKey, value);
}

/** 기기에 저장된 테마와 시스템 설정으로 팔레트를 선택한다. 사용자 값이 있으면 시스템 변경과 별개로 유지한다. */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPreference] = useState<AppearancePreference>("system");
  const edited = useRef(false);
  const writes = useRef(Promise.resolve());

  // 읽기가 끝나기 전에 설정을 바꾼 경우 사용자의 새 선택을 유지한다.
  useEffect(() => {
    let active = true;
    void readPreference().then(value => {
      if (active && !edited.current && (value === "light" || value === "dark" || value === "system")) {
        setPreference(value);
      }
    }).catch(() => { });
    return () => { active = false; };
  }, []);

  // 빠르게 여러 모드를 선택해도 마지막 선택이 저장되도록 기록 순서를 유지한다.
  const select = (value: AppearancePreference) => {
    edited.current = true;
    setPreference(value);
    writes.current = writes.current.then(() => writePreference(value)).catch(() => { });
  };
  const mode = preference === "system" ? system === "dark" ? "dark" : "light" : preference;
  return <ThemeContext.Provider value={{ mode, colors: mode === "dark" ? darkColors : colors, preference, setPreference: select }}>
    {children}
  </ThemeContext.Provider>;
}

export function useAppTheme() {
  return useContext(ThemeContext);
}

export function createThemedStyles<T>(createStyles: (palette: typeof colors) => T) {
  const variants = { light: createStyles(colors), dark: createStyles(darkColors) };
  return function useThemedStyles() {
    return variants[useAppTheme().mode];
  };
}
