import { getVoiceWebSocketUrl } from "./voiceWebSocketUrl";
import type {
  VoiceChannel,
  VoiceClientChannelState,
  VoicePublicEvent,
} from "./contracts";

const READY_TIMEOUT_MS = 10_000;
const MAX_RECONNECT_ATTEMPTS = 4;
const RECONNECT_BASE_DELAY_MS = 400;
const STABLE_CONNECTION_MS = 30_000;
const MAX_CLIENT_BUFFERED_BYTES = 512 * 1024;
const GRACEFUL_CLOSE_TIMEOUT_MS = 30_000;

type TicketProvider = () => Promise<string>;

type VoiceChannelSocketOptions = {
  sessionId: string;
  channel: VoiceChannel;
  ticketProvider: TicketProvider;
  onEvent: (event: VoicePublicEvent) => void;
  onStateChange: (state: VoiceClientChannelState) => void;
};

/** 한 음성 채널의 연결, 송신량 제어, 종료 응답 대기를 관리한다. */
export class VoiceChannelSocket {
  private readonly sessionId: string;
  private readonly channel: VoiceChannel;
  private readonly ticketProvider: TicketProvider;
  private readonly onEvent: (event: VoicePublicEvent) => void;
  private readonly onStateChange: (state: VoiceClientChannelState) => void;

  private socket: WebSocket | null = null;
  private allowReconnect = true;
  private intentionallyClosed = false;
  private terminalError = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private bufferedAmountTimer: ReturnType<typeof setTimeout> | null = null;
  private ready = false;
  private readySince: number | null = null;
  private connectionRevision = 0;
  private serverRetryAt = 0;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private drainPromise: Promise<boolean> | null = null;
  private resolveDrain: ((acknowledged: boolean) => void) | null = null;
  private seenEventIds = new Set<string>();
  private seenEventOrder: string[] = [];

  /** 세션·채널과 티켓·화면 상태 콜백을 연결한다. 소켓은 connect 호출에서 연다. */
  constructor(options: VoiceChannelSocketOptions) {
    this.sessionId = options.sessionId;
    this.channel = options.channel;
    this.ticketProvider = options.ticketProvider;
    this.onEvent = options.onEvent;
    this.onStateChange = options.onStateChange;
  }

  /**
   * 새 연결 세대를 시작한다. 현재 소켓에서 STREAM_READY를 확인하면 완료되고,
   * 티켓 발급·접속 실패나 READY 시간 초과는 호출자에게 오류로 전달한다.
   */
  async connect(): Promise<void> {
    this.connectionRevision += 1;
    this.allowReconnect = true;
    this.intentionallyClosed = false;
    this.terminalError = false;
    this.reconnectAttempt = 0;

    // 새 세대의 재시도 예산을 준비한 뒤 티켓 요청과 READY 대기를 시작한다.
    await this.openSocket("CONNECTING");
  }

  /** 프레임을 소켓에 전달했으면 true, 연결 또는 송신량 때문에 보류했으면 false를 반환한다. */
  sendAudio(frame: ArrayBuffer): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || !this.ready) {
      return false;
    }

    // 서버가 정한 대기시간과 브라우저의 송신 버퍼 상한을 모두 적용한다.
    if (
      (socket.bufferedAmount ?? 0) >= MAX_CLIENT_BUFFERED_BYTES ||
      Date.now() < this.serverRetryAt
    ) {
      this.setState("BACKPRESSURED");
      this.scheduleBufferedAmountCheck();
      return false;
    }

    socket.send(frame);
    return true;
  }

  /**
   * 열린 소켓에 flush 또는 close와 선택 사유를 보낸다. 열린 소켓이 없으면 보내지 않는다.
   * 서버의 종료 응답을 기다리려면 closeGracefully를 사용한다.
   */
  sendControl(type: "STREAM_FLUSH" | "STREAM_CLOSE", reason?: string): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;

    socket.send(
      JSON.stringify({
        type,
        ...(reason ? { reason } : {}),
      }),
    );
  }

  /** 현재 소켓을 유지한 채 이후 자동 재연결과 송신 상태 확인을 멈춘다. */
  disableReconnect(): void {
    this.allowReconnect = false;
    // 먼저 새 접속을 금지해, 이미 기다리는 티켓도 종료 처리 후 소켓을 열지 못하게 한다.
    this.clearReconnectTimer();
    this.clearBufferedAmountTimer();
  }

  /** 로컬 소켓과 대기 중인 작업을 종료한다. */
  closeLocal(): void {
    // 이미 발급을 요청한 티켓이 돌아와도 새 소켓을 만들 수 없게 연결 세대를 바꾼다.
    this.connectionRevision += 1;
    this.disableReconnect();
    this.intentionallyClosed = true;
    this.terminalError = false;
    this.ready = false;
    this.readySince = null;
    this.serverRetryAt = 0;

    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) {
      socket.close(1000, "CLIENT_CLEANUP");
    }
    this.setState("DISCONNECTED");
    this.finishDrain();
  }

  /** 전송이 끝난 발화의 결과를 기다린다. STREAM_CLOSED를 받았으면 true를 반환한다. */
  closeGracefully(reason = "INPUT_ENDED"): Promise<boolean> {
    if (this.drainPromise) return this.drainPromise;

    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || !this.ready) {
      this.closeLocal();
      return Promise.resolve(false);
    }

    // 입력은 즉시 멈추지만 이미 전송한 마지막 발화의 결과는 STREAM_CLOSED까지 받는다.
    this.disableReconnect();
    this.ready = false;
    this.setState("DISCONNECTED");

    // 종료 메시지의 응답을 놓치지 않도록 Promise와 시간 제한을 먼저 등록한다.
    const pending = new Promise<boolean>((resolve) => {
      this.resolveDrain = resolve;
      this.drainTimer = setTimeout(() => this.closeLocal(), GRACEFUL_CLOSE_TIMEOUT_MS);
    });
    this.drainPromise = pending;
    try {
      this.sendControl("STREAM_CLOSE", reason);
    } catch {
      this.closeLocal();
    }
    return pending;
  }

  // 종료 응답 또는 시간 초과를 이미 대기 중인 호출자에게 전달한다.
  private finishDrain(acknowledged = false): void {
    if (this.drainTimer) clearTimeout(this.drainTimer);
    this.drainTimer = null;

    // 타이머를 닫고 나서 서버 응답을 받았는지 알린다. 이후에는 같은 완료 콜백을 호출하지 않는다.
    this.resolveDrain?.(acknowledged);
    this.resolveDrain = null;
    this.drainPromise = null;
  }

  // 발급 티켓으로 연결을 열고, 현재 연결에서 받은 READY만 승인한다.
  private async openSocket(
    state: "CONNECTING" | "RECONNECTING",
  ): Promise<void> {
    const revision = this.connectionRevision;
    this.setState(state);
    this.ready = false;
    this.readySince = null;

    // 최초 연결도 재연결과 동일하게 늦은 ticket이 종료된 연결을 되살리지 못하게 한다.
    const ticket = await this.ticketProvider();
    if (
      !this.allowReconnect ||
      this.intentionallyClosed ||
      revision !== this.connectionRevision
    ) {
      throw new DOMException("Voice connection cancelled.", "AbortError");
    }

    const url = getVoiceWebSocketUrl(this.sessionId, this.channel, ticket);

    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.binaryType = "arraybuffer";
      this.socket = socket;
      this.serverRetryAt = 0;
      let settled = false;

      // WebSocket이 열려도 READY가 오지 않으면 초기 연결 실패로 처리한다.
      const timeout = setTimeout(() => {
        if (settled) return;

        settled = true;
        socket.close(4000, "STREAM_READY_TIMEOUT");
        reject(new Error("Voice STREAM_READY timeout."));
      }, READY_TIMEOUT_MS);

      const settleReady = () => {
        if (settled) return;

        settled = true;
        clearTimeout(timeout);
        this.ready = true;
        this.readySince = Date.now();
        this.setState("STREAMING");
        resolve();
      };

      socket.onmessage = (message) => {
        // 교체된 연결의 이벤트와 비문자열 프레임을 걸러낸다.
        if (
          this.socket !== socket ||
          revision !== this.connectionRevision ||
          typeof message.data !== "string"
        ) return;

        const event = this.parseEvent(message.data);
        if (!event || this.isDuplicate(event.eventId)) return;

        if (event.type === "STREAM_READY") {
          settleReady();
        } else if (event.type === "BACKPRESSURE" && this.ready) {
          // 서버가 안내한 대기시간과 클라이언트 송신 버퍼가 모두 해소되어야 재개한다.
          const retryAfterMs = Number.isFinite(event.retryAfterMs)
            ? Math.max(0, Math.min(30_000, event.retryAfterMs!))
            : 100;
          this.serverRetryAt = Math.max(this.serverRetryAt, Date.now() + retryAfterMs);
          this.setState("BACKPRESSURED");
          this.scheduleBufferedAmountCheck();
        }

        // 저장/중계의 비복구 오류만 연결을 중단한다. 개별 발화의 언어·번역 실패는 계속 받는다.
        if (event.type === "VOICE_PIPELINE_FAILED"
          && event.error?.code === "VOICE_BE_INTERNAL_ERROR"
          && event.error.stage === "STREAM"
          && event.error.retryable === false) {
          this.terminalError = true;
          this.disableReconnect();
          this.ready = false;
          this.readySince = null;
          this.setState("ERROR");
        }

        this.onEvent(event);
        if (event.type === "STREAM_CLOSED") {
          this.finishDrain(true);
          this.closeLocal();
        }
      };

      socket.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error("Voice WebSocket connection failed."));
        }
      };

      socket.onclose = () => {
        clearTimeout(timeout);

        if (!settled) {
          settled = true;
          reject(new Error("Voice WebSocket closed before STREAM_READY."));
          return;
        }

        // 이전 소켓의 지연 이벤트는 현재 소켓 상태를 변경하지 않는다.
        if (this.socket !== socket || revision !== this.connectionRevision) return;

        const wasStable = this.ready && this.readySince !== null
          && Date.now() - this.readySince >= STABLE_CONNECTION_MS;
        this.ready = false;
        this.readySince = null;
        this.clearBufferedAmountTimer();

        if (this.intentionallyClosed || !this.allowReconnect) {
          this.setState(this.terminalError ? "ERROR" : "DISCONNECTED");
          this.finishDrain();
          return;
        }

        // 짧게 READY만 반복하는 서버 오류는 재시도 예산을 회복시키지 않는다.
        // 30초 이상 안정적으로 연결된 뒤의 새 단절만 별도 장애로 취급한다.
        if (wasStable) this.reconnectAttempt = 0;
        this.scheduleReconnect();
      };
    });
  }

  // 중복 타이머를 만들지 않고 연결 실패 횟수에 따라 대기시간을 늘린다.
  private scheduleReconnect(): void {
    if (!this.allowReconnect || this.reconnectTimer) return;

    if (this.reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
      this.setState("ERROR");
      return;
    }

    // 현재 실패 횟수로 대기 시간을 계산한 뒤 횟수를 늘려 다음 실패에 반영한다.
    const delay = Math.min(
      RECONNECT_BASE_DELAY_MS * 2 ** this.reconnectAttempt,
      4_000,
    );
    this.reconnectAttempt += 1;
    this.setState("RECONNECTING");

    // 다음 연결을 열기 전에 타이머 소유권을 비워, 실패한 시도만 이어서 예약할 수 있게 한다.
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openSocket("RECONNECTING").catch(() => {
        this.scheduleReconnect();
      });
    }, delay);
  }

  // 서버 대기시간이 끝나고 로컬 버퍼가 상한의 절반 아래로 내려가면 전송을 재개한다.
  private scheduleBufferedAmountCheck(): void {
    if (this.bufferedAmountTimer || !this.allowReconnect || this.intentionallyClosed) return;

    this.bufferedAmountTimer = setTimeout(() => {
      this.bufferedAmountTimer = null;
      const socket = this.socket;
      if (
        !socket ||
        socket.readyState !== WebSocket.OPEN ||
        !this.ready ||
        !this.allowReconnect
      ) {
        return;
      }

      if (
        Date.now() >= this.serverRetryAt &&
        (socket.bufferedAmount ?? 0) < MAX_CLIENT_BUFFERED_BYTES / 2
      ) {
        this.setState("STREAMING");
        return;
      }

      this.scheduleBufferedAmountCheck();
    }, this.serverRetryAt > Date.now()
      ? Math.max(10, Math.min(100, this.serverRetryAt - Date.now()))
      : 100);
  }

  /** 대기 중인 송신량 확인을 취소하고 다음 확인을 예약할 수 있게 타이머 참조를 비운다. */
  private clearBufferedAmountTimer(): void {
    if (!this.bufferedAmountTimer) return;

    clearTimeout(this.bufferedAmountTimer);
    this.bufferedAmountTimer = null;
  }

  /** 예정된 재연결을 취소한다. 이후 이전 세대의 타이머를 다시 쓰지 않도록 참조를 비운다. */
  private clearReconnectTimer(): void {
    if (!this.reconnectTimer) return;

    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  /** 공개 이벤트를 읽고 문자열 type과 선택 세션·채널이 맞는지 확인한다. 파싱 실패와 다른 채널 이벤트는 null이다. */
  private parseEvent(raw: string): VoicePublicEvent | null {
    try {
      const parsed = JSON.parse(raw) as VoicePublicEvent;
      if (!parsed || typeof parsed.type !== "string") return null;
      if (parsed.sessionId && parsed.sessionId !== this.sessionId) return null;
      if (parsed.channel && parsed.channel !== this.channel) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  /** 같은 이벤트 ID를 본 적이 있는지 반환하고 새 ID는 최근 1,000건에 기록한다. ID가 없는 이벤트는 기록하지 않는다. */
  private isDuplicate(eventId?: string): boolean {
    if (!eventId) return false;
    if (this.seenEventIds.has(eventId)) return true;

    this.seenEventIds.add(eventId);
    this.seenEventOrder.push(eventId);

    // 새 ID를 기록한 뒤 가장 오래된 값만 제거해 재접속 직전의 이벤트를 우선 보존한다.
    if (this.seenEventOrder.length > 1_000) {
      const oldest = this.seenEventOrder.shift();
      if (oldest) this.seenEventIds.delete(oldest);
    }
    return false;
  }

  private setState(state: VoiceClientChannelState): void {
    this.onStateChange(state);
  }
}
