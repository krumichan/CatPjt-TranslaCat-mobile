import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/** 화면 포커스와 앱 활성 상태를 함께 감지한다. isActive는 다음 React 렌더를 기다리지 않고 실제 화면 수명을 검사한다. */
export function useActivityGate() {
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(AppState.currentState === "active");
  const focusRef = useRef(false);

  // 포커스 콜백에서 ref를 먼저 갱신해 연결과 읽음 타이머가 그 즉시 상태 전환을 확인할 수 있게 한다.
  useFocusEffect(useCallback(() => {
    focusRef.current = true;
    setFocused(true);
    return () => { focusRef.current = false; setFocused(false); };
  }, []));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setActive(state === "active"));
    return () => subscription.remove();
  }, []);
  // 타이머가 React의 다음 렌더 전에 실행되더라도 실제 앱·화면 상태로 읽음 요청을 막는다.
  const isActive = useCallback(() => focusRef.current && AppState.currentState === "active", []);
  return { active: focused && active, isActive };
}

export function useFocusedActive(): boolean {
  return useActivityGate().active;
}
