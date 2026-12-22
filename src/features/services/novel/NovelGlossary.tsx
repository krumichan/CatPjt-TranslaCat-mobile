import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { TextInput } from "react-native";

import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/ui/components";
import { useAppTheme } from "@/ui/ThemeProvider";
import { RequestState, ServiceCard, ServiceText } from "../ServicePage";
import { useServiceQuery } from "../useServiceQuery";
import type { NovelTargetLanguage } from "./contracts";

type Glossary = { version: string; targetLanguage?: NovelTargetLanguage; terms: Record<string, string> };

/** 회차의 번역 대상 언어에 맞는 용어집을 연다. 저장 성공 후 호출 화면에 본문 새로고침을 요청한다. */
export function NovelGlossary({ base, target, onSaved }: {
  base: string; target: NovelTargetLanguage; onSaved: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  // 닫혀 있는 동안에는 용어를 조회하지 않고, 새 서버 버전이 오면 해당 기준의 편집 인스턴스를 연다.
  const result = useServiceQuery<Glossary>(["novel", "glossary"], open ? base + "/glossary?targetLanguage=" + target : null);
  const glossary = result.data;
  return (
    <>
      <Button secondary label={open ? "용어집 닫기" : "용어집"} onPress={() => setOpen(!open)} />
      {open && <RequestState pending={result.isLoading} error={result.error} retry={() => { void result.refetch(); }} />}
      {open && glossary && <Editor key={glossary.version} base={base} target={target} glossary={glossary}
        onSaved={onSaved} reload={async () => { await result.refetch(); }} />}
    </>
  );
}

// 서버 버전의 용어를 편집한다. 충돌이 나면 로컬 입력을 자동 재전송하지 않고 새 버전의 조회를 안내한다.
function Editor({ base, target, glossary, onSaved, reload }: {
  base: string; target: NovelTargetLanguage; glossary: Glossary; onSaved: () => Promise<void>; reload: () => Promise<void>;
}) {
  const { api, isCurrentSession, sessionKey } = useAuth();
  const { colors } = useAppTheme();
  const client = useQueryClient();
  const [rows, setRows] = useState(() => Object.entries(glossary.terms ?? {}));
  const [source, setSource] = useState("");
  const [translation, setTranslation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const inputStyle = { minHeight: 48, color: colors.ink, borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10 };

  // 편집기를 닫거나 새 버전으로 교체되면 이전 인스턴스의 저장을 중단한다.
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  // 양쪽 내용을 정리해 새 용어를 추가하거나 같은 원문을 교체한다. 최대치에 도달해도 기존 용어는 교체할 수 있다.
  function add() {
    const key = source.trim();
    const value = translation.trim();
    if (
      !key
      || !value
      || (rows.length >= 100 && !rows.some(row => row[0] === key))
    ) return;

    setRows([...rows.filter(row => row[0] !== key), [key, value]]);
    setSource("");
    setTranslation("");
    setMessage("");
  }

  // 현재 버전과 언어의 용어를 보낸다. 활성 세션의 일치 응답일 때만 캐시와 번역 화면을 새로 고친다.
  async function save() {
    if (pending.current || !glossary.version || (glossary.targetLanguage ?? "ko") !== target) return;

    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage("");
    const timeout = setTimeout(() => controller.abort(), 25_000);
    try {
      // 서버 버전을 조건으로 저장해 다른 화면의 최신 변경을 덮지 않는다.
      const next = await api.request<Glossary>(base + "/glossary", {
        method: "POST",
        body: { expectedVersion: glossary.version, targetLanguage: target, terms: Object.fromEntries(rows) },
        signal: controller.signal,
      });
      if (!isCurrentSession(sessionKey) || pending.current !== controller) return;
      if ((next.targetLanguage ?? "ko") !== target || !next.version) throw new Error("INVALID_GLOSSARY");

      // 새 용어집을 먼저 캐시에 넣고 그 버전에 맞는 본문을 다시 읽는다.
      client.setQueryData(["services", sessionKey, "novel", "glossary", base + "/glossary?targetLanguage=" + target], next);
      await onSaved();
    } catch (error) {
      if (!isCurrentSession(sessionKey) || pending.current !== controller) return;

      const stale = error instanceof ApiError && error.status === 409;
      setConflict(stale);
      setMessage(stale ? "다른 화면에서 용어집이 바뀌었어요. 최신 버전을 다시 열어 주세요." : "용어집 저장 결과를 확인하지 못했어요.");
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <ServiceCard>
      <ServiceText heading>번역 용어집</ServiceText>
      {rows.map(([key, value]) => (
        <ServiceCard key={key}>
          <ServiceText>{key} → {value}</ServiceText>
          <Button secondary label="용어 삭제" disabled={busy} onPress={() => setRows(rows.filter(row => row[0] !== key))} />
        </ServiceCard>
      ))}
      <TextInput accessibilityLabel="원문 용어" placeholder="원문 용어" placeholderTextColor={colors.muted}
        value={source} onChangeText={setSource} editable={!busy} maxLength={100} style={inputStyle} />
      <TextInput accessibilityLabel="번역 용어" placeholder="번역 용어" placeholderTextColor={colors.muted}
        value={translation} onChangeText={setTranslation} editable={!busy} maxLength={100} style={inputStyle} />
      <Button secondary label="용어 추가 또는 교체" disabled={busy || !source.trim() || !translation.trim()} onPress={add} />
      <Button label="용어집 저장" disabled={busy || conflict || !!source.trim() || !!translation.trim()} onPress={() => { void save(); }} />
      {message ? <ServiceText>{message}</ServiceText> : null}
      {conflict && <Button secondary label="최신 용어집 다시 열기" onPress={() => { void reload(); }} />}
    </ServiceCard>
  );
}
