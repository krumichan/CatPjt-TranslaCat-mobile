import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ApiError } from "@/api/client";
import type { ImageArea, ImagePoint, LanguagePair, OcrImage, OcrJob } from "./contracts";
import { languagePairs } from "./contracts";
import { fullImage, imageArea } from "./imageGeometry";
import {
  chooseImage, chooseSharedImage, ocrForm, prepareOcrCrop, pruneImages, recognizeLocally, releasePhoto, releasePreparedImage,
  type OcrCrop, type TranslationPhoto,
} from "./nativeImage";
import { acceptOcr, cancelOcr, readOcr, translateExpression } from "./serviceApi";

type WorkType = "picker" | "localOcr" | "serverOcr" | "translate";
type OcrDisplay = { result: OcrImage; crop: OcrCrop };
type ServerRead = { id: string; key: string; crop: OcrCrop | null; jobId: string | null };

/** 다음 조회까지 1초 대기한다. 이미 취소했거나 대기 중 취소하면 ABORTED로 실패한다. */
function waitForPoll(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) throw new Error("ABORTED");

    // 대기가 끝나든 화면이 취소되든, 다음 조회나 타이머가 남지 않게 다른 쪽을 정리한다.
    const stop = () => {
      clearTimeout(timer);
      reject(new Error("ABORTED"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, 1000);
    signal.addEventListener("abort", stop, { once: true });
  });
}

/** 촬영·스크린샷과 원문 확인을 현재 화면과 로그인 세션에만 묶는다. */
export function useImageTranslation() {
  const { api, sessionKey, isCurrentSession } = useAuth();
  const [photo, setPhoto] = useState<TranslationPhoto | null>(null);
  const [first, setFirst] = useState<ImagePoint | null>(null);
  const [area, setArea] = useState<ImageArea>(fullImage);
  const [pair, setPair] = useState<LanguagePair>(languagePairs[0]);
  const [ocr, setOcr] = useState<OcrDisplay | null>(null);
  const [sourceText, setSourceText] = useState("");
  const [targetText, setTargetText] = useState("");
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [busy, setBusy] = useState<WorkType | null>(null);
  const [error, setError] = useState<unknown>(null);
  const active = useRef<{ controller: AbortController; type: WorkType } | null>(null);
  const photoRef = useRef<TranslationPhoto | null>(null);
  const server = useRef<ServerRead | null>(null);

  // 현재 OCR의 임시 파일을 반납한다. 서버 취소는 해당 작업의 로그인 세션이 유지될 때만 보낸다.
  const cleanupServer = useCallback(() => {
    const current = server.current;
    // 같은 작업의 정리가 다시 호출돼도 취소와 파일 반환을 반복하지 않도록 참조를 먼저 분리한다.
    server.current = null;
    if (current?.crop?.owned) releasePreparedImage(current.crop);
    if (current?.jobId && isCurrentSession(sessionKey)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      void cancelOcr(api, controller.signal, current.jobId).catch(() => { /* 만료 정책으로 반납된다. */ })
        .finally(() => clearTimeout(timer));
    }
  }, [api, isCurrentSession, sessionKey]);

  useEffect(() => {
    pruneImages();
    const subscription = AppState.addEventListener("change", state => {
      // 시스템 선택 결과를 기다리는 작업은 유지한다. 카메라·사진 화면이 앱을 일시 중단할 수 있다.
      if (state === "active" || !active.current || active.current.type === "picker") return;

      active.current.controller.abort();
      active.current = null;
      cleanupServer();
      setBusy(null);
    });
    return () => {
      subscription.remove();
      active.current?.controller.abort();
      active.current = null;
      cleanupServer();
      releasePhoto(photoRef.current);
      photoRef.current = null;
    };
  }, [cleanupServer]);

  // 화면의 현재 세션에서 비어 있는 작업 슬롯 하나를 사용한다. 완료 결과는 같은 실행일 때만 apply로 전달하고,
  // 결과가 늦어 이미 닫힌 경우 discard로 자원을 반납한다. 현재 작업의 실패만 화면 오류로 남긴다.
  async function run<T>(
    type: WorkType, work: (signal: AbortSignal) => Promise<T>, apply: (value: T) => void,
    discard?: (value: T) => void,
  ) {
    if (active.current || !isCurrentSession(sessionKey)) return;

    // 외부 I/O 전에 실행의 참조를 등록해 같은 화면에서 두 처리 결과가 교차하지 않게 한다.
    const controller = new AbortController();
    const running = { controller, type };
    active.current = running;
    setBusy(type);
    setError(null);
    const timer = type === "picker"
      ? null
      : setTimeout(
          () => controller.abort(),
          type === "serverOcr" ? 25_000 : 12_000
        );
    try {
      // 시작 이후 세션이나 작업이 바뀔 수 있으므로 응답을 받은 뒤 화면 상태를 다시 검증한다.
      const value = await work(controller.signal);
      if (
        active.current === running &&
        !controller.signal.aborted &&
        isCurrentSession(sessionKey)
      ) {
        apply(value);
      } else {
        discard?.(value);
      }
    } catch (failure) {
      if (active.current === running && isCurrentSession(sessionKey)) setError(failure);
    } finally {
      // 타이머는 항상 닫되, 이전 실행이 끝나도 새 작업의 진행 표시를 끄지 않는다.
      if (timer !== null) clearTimeout(timer);
      if (active.current === running) {
        active.current = null;
        setBusy(null);
      }
    }
  }

  // 현재 서버 OCR과 임시 자원을 정리하고 이미지 또는 영역의 이전 인식·번역 상태를 지운다.
  function clearResult() {
    cleanupServer();
    setOcr(null);
    setSelectedRegion(null);
    setSourceText("");
    setTargetText("");
    setError(null);
  }

  /** 기존 사진을 바꾸는 것은 새 이미지가 확인된 뒤 실행한다. */
  async function pick(kind: "CAMERA_CAPTURE" | "SCREENSHOT_PICKER") {
    await run("picker", () => chooseImage(kind), applyPhoto, releasePhoto);
  }

  /** 공유한 사진은 확인 버튼을 누른 뒤에만 현재 이미지로 가져온다. */
  async function pickShared(id: string) {
    await run("picker", () => chooseSharedImage(id), applyPhoto, releasePhoto);
  }

  // 새 이미지가 준비된 뒤에만 이전 이미지와 표현을 버린다.
  function applyPhoto(next: TranslationPhoto | null) {
    if (!next) return;

    // 실제 선택이 끝났을 때만 이전 이미지와 결과를 버리고, 새 이미지에서는 전체 영역부터 시작한다.
    clearResult();
    releasePhoto(photoRef.current);
    photoRef.current = next;
    setPhoto(next);
    setArea(fullImage);
    setFirst(null);
  }

  /** 원본을 화면에서 닫고 진행 중이거나 완료된 OCR 작업도 정리한다. */
  function closePhoto() {
    // 먼저 실행을 중단해 늦게 온 OCR이 화면을 되살리지 못하게 한 뒤 임시 이미지를 정리한다.
    active.current?.controller.abort();
    active.current = null;
    setBusy(null);
    clearResult();
    releasePhoto(photoRef.current);
    photoRef.current = null;
    setPhoto(null);
    setArea(fullImage);
    setFirst(null);
  }

  /** 이미지 안의 대각선 두 모서리를 순서에 상관없이 확정한다. */
  function tapImage(point: ImagePoint) {
    if (active.current) return;
    if (!first) {
      setFirst(point);
      return;
    }

    // 첫 좌표는 화면 표시만 갱신한다. 두 번째 좌표로 유효한 새 영역이 생겼을 때만 이전 결과를 지운다.
    const selected = imageArea(first, point);
    setFirst(null);
    if (!selected) return;

    clearResult();
    setArea(selected);
  }

  /** 다른 작업이 실행 중이 아닐 때 전체 영역을 다시 선택한다. 이전 결과와 미완성 꼭짓점을 지운다. */
  function selectWholeImage() {
    if (active.current) return;

    clearResult();
    setArea(fullImage);
    setFirst(null);
  }

  /** 원문 언어가 달라지고 작업이 비어 있을 때 현재 언어 쌍을 바꾼다. 새 언어에 기존 결과를 사용하지 않도록 초기화한다. */
  function changePair(next: LanguagePair) {
    if (active.current || pair.sourceLanguage === next.sourceLanguage) return;

    clearResult();
    setPair(next);
  }

  /** 현재 사진의 선택 영역을 서버 OCR에 요청하고 같은 이미지 ID와 작업의 결과만 반영한다. 응답을 잃으면 기존 crop과 접수 키로 재시도한다. */
  async function recognizeOnServer() {
    if (!photo) return;

    // 첫 접수 이전에 이미지 ID와 멱등 키를 저장한다. 응답이 늦거나 유실돼도 재요청에서 동일한 작업을 찾을 수 있다.
    const current = server.current ?? { id: randomUUID(), key: randomUUID(), crop: null, jobId: null };
    server.current = current;

    await run("serverOcr", async signal => {
      // crop은 응답 유실 후 재시도할 때도 동일한 바이트와 이미지 ID를 사용한다.
      const crop = current.crop ?? await prepareOcrCrop(photo, area);
      if (signal.aborted || server.current !== current) {
        if (crop.owned) releasePreparedImage(crop);
        throw new Error("ABORTED");
      }

      // 현재 작업이 아직 같은지를 확인한 후에만 임시 crop과 접수 결과를 이어받는다.
      current.crop = crop;
      if (!current.jobId) {
        const job = await acceptOcr(api, signal, ocrForm(crop, pair.sourceLanguage, current.id), current.key);
        current.jobId = job.jobId;
      }
      if (!current.jobId) throw new Error("INVALID_OCR_RESPONSE");

      // 완료·실패를 확인할 때까지 전경의 현재 이미지 작업만 조회한다.
      while (true) {
        let job: OcrJob;
        try {
          job = await readOcr(api, signal, current.jobId);
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 404) cleanupServer();
          throw failure;
        }
        if (job.jobId !== current.jobId) throw new Error("INVALID_OCR_RESPONSE");
        if (job.status === "SUCCEEDED" && job.result?.imageId === current.id) return { result: job.result, crop };
        if (job.status !== "QUEUED" && job.status !== "RUNNING") {
          cleanupServer();
          throw new Error(job.errorCode ?? "OCR_FAILED");
        }

        await waitForPoll(signal);
      }
    }, applyOcr);
  }

  /** 현재 사진의 선택 영역을 기기에서 인식하고 동일 이미지 ID의 결과만 표시한다. 이 작업에서 만든 임시 crop은 종료 때 반환한다. */
  async function recognizeOnDevice() {
    if (!photo) return;

    cleanupServer();
    await run("localOcr", async signal => {
      const crop = await prepareOcrCrop(photo, area);
      try {
        if (signal.aborted) throw new Error("ABORTED");

        // 취소 확인 뒤 이 인식의 ID를 만든다. 기기 응답을 확인할 때 같은 이미지에서 온 결과인지를 다시 대조한다.
        const imageId = randomUUID();
        const result = await recognizeLocally(crop, pair.sourceLanguage, imageId);
        if (!result) throw new Error("LOCAL_OCR_UNAVAILABLE");
        if (result.imageId !== imageId) throw new Error("INVALID_OCR_RESPONSE");
        return { result, crop };
      } finally {
        if (crop.owned) releasePreparedImage(crop);
      }
    }, applyOcr);
  }

  // 새 인식 결과와 좌표를 보관하고 앞서 고른 영역과 번역문을 초기화한다. OCR 결과에서 자동으로 번역을 시작하지 않는다.
  function applyOcr(next: OcrDisplay) {
    setOcr(next);
    setSelectedRegion(null);
    setSourceText("");
    setTargetText("");
  }

  /** 작업 중이 아니면 선택한 영역 ID와 원문을 편집 상태에 복사한다. 앞서 번역한 결과는 지운다. */
  function chooseRegion(id: string, text: string) {
    if (active.current) return;

    setSelectedRegion(id);
    setSourceText(text);
    setTargetText("");
  }

  /** 작업 중이 아니면 사용자의 원문 교정을 보관한다. 이전 원문으로 받은 번역 결과는 초기화한다. */
  function editOriginal(text: string) {
    if (active.current) return;

    setSourceText(text);
    setTargetText("");
  }

  /** 현재 언어와 정규화한 교정 텍스트를 최대 500 코드포인트까지 전송한다. 빈 입력이나 범위를 넘는 입력에는 요청을 보내지 않는다. */
  async function translate() {
    const original = sourceText.normalize("NFC").trim();
    if (!original || Array.from(original).length > 500) return;

    // 전송 가능한 교정문을 확보했을 때 이전 번역을 지우고, 같은 화면·세션의 결과만 적용하는 실행 함수에 넘긴다.
    setTargetText("");
    await run(
      "translate",
      signal => translateExpression(api, signal, randomUUID(), pair, original, "STILL"),
      setTargetText
    );
  }

  return {
    photo, first, area, pair, ocr, sourceText, targetText, selectedRegion, busy, error,
    pick, pickShared, closePhoto, tapImage, selectWholeImage, changePair, recognizeOnServer,
    recognizeOnDevice, chooseRegion, editOriginal, translate,
  };
}
