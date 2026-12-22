export const VOICE_PCM_SAMPLE_RATE = 16_000;
export const VOICE_PCM_FRAME_DURATION_MS = 100;
export const VOICE_PCM_SAMPLES_PER_FRAME =
  (VOICE_PCM_SAMPLE_RATE * VOICE_PCM_FRAME_DURATION_MS) / 1000;

// 호출자가 들고 있는 입력 배열과 분리된 새 버퍼를 반환한다.
function concatFloat32(
  left: Float32Array,
  right: Float32Array,
): Float32Array {
  if (left.length === 0) return right.slice();
  if (right.length === 0) return left.slice();

  // 앞 조각부터 복사해 세션에 들어온 원래 샘플 순서를 유지한다.
  const result = new Float32Array(left.length + right.length);
  result.set(left, 0);
  result.set(right, left.length);
  return result;
}

// 출력 샘플의 위치 양쪽에서 선형 보간해 목표 길이를 맞춘다.
function resampleFrame(
  input: Float32Array,
  outputLength: number,
): Float32Array {
  if (input.length === outputLength) return input.slice();

  const output = new Float32Array(outputLength);
  const scale = input.length / outputLength;

  // 출력 위치를 입력 위치에 대응시키되 오른쪽 이웃은 프레임 마지막 샘플을 넘지 않게 한다.
  for (let i = 0; i < outputLength; i += 1) {
    const position = i * scale;
    const leftIndex = Math.floor(position);
    const rightIndex = Math.min(leftIndex + 1, input.length - 1);
    const mix = position - leftIndex;
    const left = input[leftIndex] ?? 0;
    const right = input[rightIndex] ?? left;
    output[i] = left + (right - left) * mix;
  }

  return output;
}

// 실수 진폭을 부호 있는 16비트 값으로 변환해 리틀 엔디안으로 기록한다.
function floatToPcmS16Le(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);

  // 값 범위를 먼저 제한하고 양수·음수의 다른 16비트 최대 진폭으로 변환한다.
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
    const value = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    view.setInt16(i * 2, Math.round(value), true);
  }

  return buffer;
}

/** AudioWorklet의 입력을 모아 100ms마다 16kHz 모노 PCM S16LE 프레임을 만든다. */
export class VoicePcmFrameEncoder {
  private pending: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private sourceSampleRate: number | null = null;

  /** 입력 조각을 누적하고 완성된 100ms 프레임만 반환한다. 입력 샘플레이트 단위는 Hz다. */
  push(input: Float32Array, sourceSampleRate: number): ArrayBuffer[] {
    if (sourceSampleRate <= 0) return [];

    // 샘플레이트가 바뀌면 이전 시간축으로 쌓은 미완성 샘플을 비운다.
    if (
      this.sourceSampleRate !== null &&
      this.sourceSampleRate !== sourceSampleRate
    ) {
      this.pending = new Float32Array(0);
    }
    this.sourceSampleRate = sourceSampleRate;
    this.pending = concatFloat32(this.pending, input);

    // 입력 시간축에서 한 프레임만큼 자른 뒤 출력 샘플 수를 1,600개로 맞춘다.
    const sourceSamplesPerFrame = Math.max(
      1,
      Math.round(
        (sourceSampleRate * VOICE_PCM_FRAME_DURATION_MS) / 1000,
      ),
    );
    const frames: ArrayBuffer[] = [];

    while (this.pending.length >= sourceSamplesPerFrame) {
      const sourceFrame = this.pending.slice(0, sourceSamplesPerFrame);
      this.pending = this.pending.slice(sourceSamplesPerFrame);
      frames.push(
        floatToPcmS16Le(
          resampleFrame(sourceFrame, VOICE_PCM_SAMPLES_PER_FRAME),
        ),
      );
    }

    return frames;
  }

  /** 다음 캡처가 이전 세션의 샘플과 샘플레이트를 이어받지 않게 초기화한다. */
  reset() {
    this.pending = new Float32Array(0);
    this.sourceSampleRate = null;
  }
}
