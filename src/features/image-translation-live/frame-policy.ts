/** 카메라 미리보기에서 0..1 좌표로 보는 영역. */
export type LiveRegionRect = { x: number; y: number; width: number; height: number };

/** 기기 안에서 인식해 화면 위치와 함께 보낸 원문. */
export type LiveRegion = { text: string; rect: LiveRegionRect };

/** 현재 카메라 표시 세대에서 검출한 영역. 나이는 캡처 시각 기준이다. */
export type LiveObservation = {
  epoch: number;
  sequence: number;
  ageMs: number;
  steady: boolean;
  regions: LiveRegion[];
};

/** 시작 시점의 대상과 범위를 고정하여 늦게 도착한 번역을 판별한다. */
export type LiveTranslationRequest = {
  requestId: string;
  generation: number;
  sequence: number;
  text: string;
};

/** 현재 모니터에 렌더링할 원문과 확인된 번역. */
export type LiveDisplay = {
  source: LiveRegion | null;
  translation: string | null;
  status: "aim" | "steady" | "working" | "translated" | "network";
};

type TrackedRegion = {
  region: LiveRegion;
  observedAt: number;
  sequence: number;
  matchingFrames: number;
};

const MINIMUM_OVERLAP = 0.6;
const MINIMUM_TRANSLATION_INTERVAL_MS = 1_000;
const RESULT_TTL_MS = 1_500;

/** 프레임 안정성·최신 결과 표시를 한 카메라 화면 세션 안에서 관리한다. */
export class LiveFramePolicy {
  private epoch = -1;
  private generation = 0;
  private lastSequence = -1;
  private lastRequestAt = Number.NEGATIVE_INFINITY;
  private tracked: TrackedRegion | null = null;
  private active: LiveTranslationRequest | null = null;
  private translation: string | null = null;
  private status: LiveDisplay["status"] = "aim";

  /** 카메라를 다시 시작하거나 회전·렌즈 전환이 일어날 때 이전 세대와 프레임 순서를 초기화한다. 진행 중인 응답도 표시할 수 없게 된다. */
  reset(): void {
    this.epoch = -1;
    this.lastSequence = -1;
    this.clear("aim");
  }

  /** 네이티브의 표시 세대가 새로울 때만 채택한다. 새 세대에서는 프레임 순서가 다시 시작되므로 기존 표시와 요청을 비운다. */
  changeEpoch(epoch: number): void {
    if (epoch <= this.epoch) return;

    this.epoch = epoch;
    this.lastSequence = -1;
    this.clear("aim");
  }

  /** 순서가 최신인 안정 프레임만 수용하고 중앙에 가장 가까운 영역을 추적한다. */
  observe(observation: LiveObservation, now: number): void {
    // 화면 세대를 먼저 갱신하고 지난 세대나 역순 프레임을 버린다. 늦은 프레임으로 이전 대상이 되살아나지 않는다.
    this.changeEpoch(observation.epoch);
    if (observation.epoch !== this.epoch || observation.sequence <= this.lastSequence) return;

    this.lastSequence = observation.sequence;

    // 하드웨어에서 늦게 전달된 프레임은 안정성 판정에도 사용하지 않는다.
    this.expire(now);
    const observedAt = now - Math.max(0, observation.ageMs);
    if (!Number.isFinite(observedAt) || now - observedAt >= RESULT_TTL_MS) return;
    if (!observation.steady) {
      this.clear("steady");
      return;
    }

    // 안정성 검사를 통과한 프레임에서만 중앙 대상을 고른다. 빈 화면은 현재 요청과 표시를 무효화한다.
    const region = centralRegion(observation.regions);
    if (!region) {
      this.clear("aim");
      return;
    }

    // 같은 원문이어도 화면의 다른 위치로 옮기면 별개의 대상으로 다룬다.
    const current = this.tracked;
    if (
      current
      && current.region.text === region.text
      && intersectionRatio(current.region.rect, region.rect) >= MINIMUM_OVERLAP
    ) {
      this.tracked = {
        region, observedAt, sequence: observation.sequence,
        matchingFrames: Math.min(2, current.matchingFrames + 1),
      };
      return;
    }

    this.clear("steady");
    this.tracked = { region, observedAt, sequence: observation.sequence, matchingFrames: 1 };
  }

  /** 현재 대상이 두 번 관찰되었고 호출 간격이 지나면 번역을 한 건만 예약한다. */
  begin(requestId: string, now: number): LiveTranslationRequest | null {
    this.expire(now);
    const target = this.tracked;

    // 만료 여부를 정리한 뒤 새 요청이 가능한지 판단한다. 활성 요청이나 이미 표시한 결과가 있으면 다시 보내지 않는다.
    if (
      !target
      || target.matchingFrames < 2
      || this.translation
      || this.active
      || now - this.lastRequestAt < MINIMUM_TRANSLATION_INTERVAL_MS
    ) return null;

    // 두 안정 프레임 중 최신 프레임을 현재 표시 세대에 귀속한다.
    this.lastRequestAt = now;
    this.active = {
      requestId, generation: this.generation, sequence: target.sequence, text: target.region.text,
    };
    this.status = "working";
    return this.active;
  }

  /** 네트워크 진행 중에 요청이 현재 대상에 속하는지 확인한다. */
  isCurrent(request: LiveTranslationRequest): boolean {
    return this.active === request && request.generation === this.generation;
  }

  /** 가장 최근에 다시 확인된 대상의 현재 요청일 때만 번역을 표시한다. */
  complete(request: LiveTranslationRequest, translation: string, now: number): void {
    this.expire(now);
    // 결과가 도착했어도 현재 표시에 속하는 요청인지 다시 확인한 뒤에만 화면에 반영한다.
    if (!this.isCurrent(request)) return;

    this.active = null;
    this.translation = translation;
    this.status = "translated";
  }

  /** 현재 요청 실패 시 원문을 남기고 다음 새 안정 프레임부터 다시 시작한다. */
  fail(request: LiveTranslationRequest, now: number): void {
    this.expire(now);
    if (!this.isCurrent(request) || !this.tracked) return;

    this.active = null;
    // 오래된 안정 관측으로 즉시 같은 요청을 보내지 않도록 다음 프레임부터 안정성 검사를 다시 시작한다.
    this.tracked.matchingFrames = 0;
    this.status = "network";
  }

  /** 허용된 관측 시간 안에만 원문과 번역을 렌더링한다. */
  display(now: number): LiveDisplay {
    this.expire(now);
    return { source: this.tracked?.region ?? null, translation: this.translation, status: this.status };
  }

  // 신규 관측이 오지 않아도 1.5초 뒤에 대상과 진행 중인 요청을 폐기한다.
  private expire(now: number): void {
    if (this.tracked && now - this.tracked.observedAt >= RESULT_TTL_MS) this.clear("aim");
  }

  // 세대를 먼저 올려 진행 중 요청을 무효화한 뒤 추적 대상과 번역을 비우고, 호출자가 고른 다음 표시 상태를 적용한다.
  private clear(status: LiveDisplay["status"]): void {
    this.generation += 1;
    this.tracked = null;
    this.active = null;
    this.translation = null;
    this.status = status;
  }
}

// 유효한 영역 중 중앙 좌표와 가장 가깝고 입력으로 보낼 수 있는 표현을 고른다.
function centralRegion(regions: LiveRegion[]): LiveRegion | null {
  let nearest = Number.POSITIVE_INFINITY;
  let target: LiveRegion | null = null;
  for (const region of regions) {
    // 요청할 수 있는 문자 수와 정규화한 화면 범위를 먼저 검사한 뒤, 유효 후보끼리만 중심 거리를 비교한다.
    const text = region.text.normalize("NFC").replace(/\s+/gu, " ").trim();
    const { x, y, width, height } = region.rect;
    if (
      !text
      || Array.from(text).length > 500
      || ![x, y, width, height].every(Number.isFinite)
      || x < 0 || y < 0
      || width <= 0 || height <= 0
      || x + width > 1 || y + height > 1
    ) continue;

    const distance = Math.hypot(x + width / 2 - 0.5, y + height / 2 - 0.5);
    if (distance < nearest) {
      nearest = distance;
      target = { rect: region.rect, text };
    }
  }
  return target;
}

// 두 정규화 사각형의 교집합 면적을 합집합으로 나눈다. 유효한 합집합이 없으면 겹침 비율은 0이다.
function intersectionRatio(left: LiveRegionRect, right: LiveRegionRect): number {
  const width = Math.max(
    0,
    Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x)
  );
  const height = Math.max(
    0,
    Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y)
  );

  // 축별 겹침을 구한 후 공통 면적을 한 번만 포함한 합집합을 만든다.
  const intersection = width * height;
  const union = left.width * left.height + right.width * right.height - intersection;
  return union > 0 ? intersection / union : 0;
}
