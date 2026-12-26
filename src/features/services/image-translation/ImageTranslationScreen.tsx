import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { AppState, Linking } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { runtime } from "@/config/runtime";
import { isLiveCameraAvailable } from "@/features/image-translation-live/native-camera";
import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { ActionRow, Button } from "@/ui/components";
import { RequestState, ServiceCard, ServicePage, ServiceText } from "../ServicePage";
import { useServiceCommand } from "../useServiceCommand";
import { ImageRegion } from "./ImageRegion";
import { PairButtons, TranslationInput, WordFields, pairText, requestError, sourceText } from "./WordFields";
import type { ImageSource, WordDraft } from "./contracts";
import { regionOnImage } from "./imageGeometry";
import { canImportSharedImage, canRecognizeLocalImage, listSharedImages, type SharedImageNotice } from "./nativeImage";
import { createWord } from "./serviceApi";
import { useImageTranslation } from "./useImageTranslation";
import { normalizeWord, textLength, validWord } from "./wordForm";

/** 서비스 화면에서 현재 로그인 계정의 이미지 번역을 연다. */
export default function ImageTranslationScreen() {
  const { t } = useAppLanguage();
  // 지원되는 일회용 공유 ID만 가져오기 대상으로 넘긴다. 잘못된 링크에서도 일반 사진 선택은 사용할 수 있다.
  const { shareId } = useLocalSearchParams<{ shareId?: string }>();
  const shared = typeof shareId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(shareId) ? shareId : null;
  return (
    <ServicePage scene="photo"
      title={t("이미지 번역", "画像翻訳")}
      description={t("촬영하거나 사진을 고르세요.", "撮影するか、写真を選べます。")}
    >
      <ImageTranslationFlow key={shared ?? ""} shared={shared} />
    </ServicePage>
  );
}

// 파일 선택에서 인식·원문 교정·번역까지 현재 이미지에 묶어서 표시한다.
function ImageTranslationFlow({ shared }: { shared: string | null }) {
  const router = useRouter();
  const { t } = useAppLanguage();
  const flow = useImageTranslation();
  const [saveDraft, setSaveDraft] = useState<WordDraft | null>(null);
  const [shareOpened, setShareOpened] = useState(false);
  const [shareInbox, setShareInbox] = useState<SharedImageNotice[]>([]);
  const { photo, ocr, sourceText: original, targetText, selectedRegion, busy, error } = flow;

  // 서버·기기 인식 좌표를 보정된 표시 이미지에 맞춘다. 원문이 검증 길이 안일 때만 번역을 요청한다.
  const region = ocr?.result.regions.find(item => item.segmentId === selectedRegion);
  const highlighted = ocr && region ? regionOnImage(ocr.result, region.polygon, ocr.crop.area, ocr.crop) : null;
  const translationReady = textLength(original) > 0 && textLength(original) <= 500;

  useFocusEffect(useCallback(() => {
    let active = true;
    let request = 0;

    // 사진 앱의 공유 확장에서 돌아올 때마다 사본 목록을 갱신한다.
    const refresh = () => {
      const id = ++request;
      void listSharedImages().then(entries => {
        if (active && id === request) setShareInbox(entries);
      }).catch(() => {
        if (active && id === request) setShareInbox([]);
      });
    };
    refresh();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") refresh(); });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []));

  return (
    <>
      <ServiceCard>
        {shared && canImportSharedImage && !shareOpened && (
          <Button label={t("공유한 사진 열기", "共有した写真を開く")} disabled={Boolean(busy || saveDraft)}
            onPress={() => {
              setShareOpened(true);
              void flow.pickShared(shared);
            }} />
        )}
        {shareInbox.map(entry => (
          <Button key={entry.id}
            label={t("공유한 사진 열기", "共有した写真を開く") + " · " + new Date(entry.receivedAt).toLocaleTimeString()}
            disabled={Boolean(busy || saveDraft)}
            onPress={() => {
              setShareInbox(entries => entries.filter(item => item.id !== entry.id));
              void flow.pickShared(entry.id);
            }}
          />
        ))}
        <Button label={t("카메라로 촬영", "カメラで撮影")} onPress={() => void flow.pick("CAMERA_CAPTURE")} disabled={Boolean(busy || saveDraft)} />
        {isLiveCameraAvailable() && (
          <Button label={t("실시간 보기", "リアルタイム表示")} secondary disabled={Boolean(busy || saveDraft)}
            onPress={() => router.push({ pathname: "/image-translation/live", params: { sourceLanguage: flow.pair.sourceLanguage } })} />
        )}
        <Button label={t("스크린샷 선택", "スクリーンショットを選択")} secondary onPress={() => void flow.pick("SCREENSHOT_PICKER")} disabled={Boolean(busy || saveDraft)} />
        {runtime.services.words && <ActionRow title={t("내 단어장", "マイ単語帳")}
          description={t("저장한 표현을 읽고 복습해요.", "保存した表現を読み返して復習できます。")}
          onPress={() => router.push("/wordbook")} />}
        {busy === "picker" && <RequestState pending />}
        {!photo && Boolean(error) && <ServiceText>{requestError(error, t)}</ServiceText>}
        {error instanceof Error && error.message === "CAMERA_SETTINGS" && (
          <Button label={t("카메라 설정 열기", "カメラ設定を開く")} secondary onPress={() => void Linking.openSettings().catch(() => {})} />
        )}
      </ServiceCard>
      {photo && !saveDraft && (
        <>
          <ServiceCard>
            <ServiceText heading>{t("번역할 영역", "翻訳する範囲")}</ServiceText>
            <ImageRegion photo={photo} area={flow.area} highlight={highlighted}
              first={flow.first} disabled={Boolean(busy)} choose={flow.tapImage} />
            <ServiceText>{flow.first
              ? t("반대쪽 모서리를 눌러 주세요.", "反対側の角をタップしてください。")
              : t("대각선 두 모서리를 눌러 번역할 범위를 좁힐 수 있어요.", "対角の二点をタップして翻訳の範囲を絞れます。")}</ServiceText>
            <Button label={t("전체 영역 선택", "画像全体を選択")} secondary onPress={flow.selectWholeImage} disabled={Boolean(busy)} />
            <PairButtons selected={flow.pair} disabled={Boolean(busy)} choose={pair => { if (pair) flow.changePair(pair); }} />
            <Button label={t("이미지 닫기", "画像を閉じる")} secondary onPress={flow.closePhoto} />
          </ServiceCard>

          <ServiceCard>
            <ServiceText heading>{t("원문 확인", "原文の確認")}</ServiceText>
            {photo.prepared && canRecognizeLocalImage && (
              <Button label={t("기기에서 글자 읽기", "端末で文字を認識")} secondary
                disabled={Boolean(busy)} onPress={() => void flow.recognizeOnDevice()} />
            )}
            {photo.prepared && (
              <>
                <ServiceText>{t("서버에서 읽기를 누르면 선택한 영역 이미지만 전송돼요.", "サーバーで認識を押すと、選択した範囲の画像だけを送信します。")}</ServiceText>
                <Button label={t("선택 영역을 서버에서 읽기", "選択範囲をサーバーで認識")} secondary
                  disabled={Boolean(busy)} onPress={() => void flow.recognizeOnServer()} />
              </>
            )}
            {ocr?.result.status === "NO_TEXT" && <ServiceText>{t("글자를 찾지 못했어요. 영역을 조정하거나 원문을 직접 적어 주세요.", "文字が見つかりません。範囲を変えるか、原文を入力してください。")}</ServiceText>}
            {ocr?.result.status === "UNCERTAIN" && <ServiceText>{t("인식한 원문을 확인하고 필요한 부분을 고쳐 주세요.", "認識された原文を確認し、必要な箇所を修正してください。")}</ServiceText>}
            {[...(ocr?.result.regions ?? [])].sort((a, b) => a.readingOrder - b.readingOrder).map(item => (
              <Button key={item.segmentId} label={item.sourceText} secondary={item.segmentId !== selectedRegion}
                disabled={Boolean(busy)} onPress={() => flow.chooseRegion(item.segmentId, item.sourceText)} />
            ))}
            <TranslationInput label={t("선택한 원문 또는 직접 입력", "選択した原文、または直接入力")}
              value={original} onChange={flow.editOriginal} disabled={Boolean(busy)} />
            <Button label={t("원문 번역", "原文を翻訳")} disabled={Boolean(busy) || !translationReady}
              onPress={() => void flow.translate()} />
            {Boolean(busy && busy !== "picker") && <RequestState pending />}
            {Boolean(error) && <ServiceText>{requestError(error, t)}</ServiceText>}
          </ServiceCard>
        </>
      )}
      {photo && targetText && !saveDraft && (
        <ServiceCard>
          <ServiceText heading>{t("번역", "訳文")}</ServiceText>
          <ServiceText>{targetText}</ServiceText>
          {runtime.services.words && <Button label={t("표현 저장", "表現を保存")} onPress={() => setSaveDraft({
            ...flow.pair, sourceText: original, targetText, context: null, sourceLabel: null,
          })} />}
        </ServiceCard>
      )}
      {photo && saveDraft && (
        <SaveExpression draft={saveDraft} sourceKind={photo.sourceKind} update={setSaveDraft} close={() => setSaveDraft(null)} />
      )}
    </>
  );
}

// 저장 직전 사용자 편집 값으로 멱등 범위를 정하고 성공 시 저장된 항목을 열 수 있게 한다.
function SaveExpression({ draft, sourceKind, update, close }: {
  draft: WordDraft; sourceKind: ImageSource; update: (next: WordDraft) => void; close: () => void;
}) {
  const { t } = useAppLanguage();
  const { sessionKey } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();
  const command = useServiceCommand();
  const [saved, setSaved] = useState<{ id: string; duplicate: boolean } | null>(null);

  // 요청이 성공하면 이전 목록 cache를 무효화하고 중복과 신규 저장을 구별해 표시한다.
  async function save() {
    const value = normalizeWord(draft);
    await command.run((api, signal, key) => createWord(api, signal, value, sourceKind, key(JSON.stringify(value))), result => {
      setSaved({ id: result.entry.id, duplicate: result.duplicate });
      void queryClient.invalidateQueries({ queryKey: ["services", sessionKey, "wordbook"] });
    });
  }

  return (
    <ServiceCard>
      <ServiceText heading>{t("단어장에 저장", "単語帳に保存")}</ServiceText>
      <ServiceText>{pairText(draft, t)} · {sourceText(sourceKind, t)}</ServiceText>
      {saved ? (
        <>
          <ServiceText>{saved.duplicate ? t("이미 단어장에 저장된 표현이에요.", "単語帳に保存済みの表現です。") : t("단어장에 저장했어요.", "単語帳に保存しました。")}</ServiceText>
          <Button label={t("단어장에서 보기", "単語帳で表示")}
            onPress={() => router.push({ pathname: "/wordbook", params: { entryId: saved.id } })} />
        </>
      ) : (
        <>
          <WordFields draft={draft} update={update} disabled={command.busy} />
          {!validWord(draft) && <ServiceText>{t("원어는 200자, 번역어와 문맥은 500자, 출처 이름은 80자까지 저장할 수 있어요.", "原文は200文字、訳文と文脈は500文字、出典名は80文字まで保存できます。")}</ServiceText>}
          <Button label={t("저장 확인", "保存する")} onPress={() => void save()} disabled={command.busy || !validWord(draft)} />
          {command.busy && <RequestState pending />}
          {Boolean(command.error) && <ServiceText>{requestError(command.error, t)}</ServiceText>}
        </>
      )}
      <Button label={t("번역 화면으로", "翻訳画面に戻る")} secondary onPress={close} disabled={command.busy} />
    </ServiceCard>
  );
}
