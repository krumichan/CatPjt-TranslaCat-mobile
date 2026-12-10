export class NotificationIntake {
  private active = true;
  private liveSeen = false;
  private receive: (data: unknown) => void;

  constructor(receive: (data: unknown) => void) { this.receive = receive; }

  /** 활성 리스너에서 받은 응답을 전달한다. 이후 초기 조회가 완료되어도 더 오래된 응답으로 대체하지 않는다. */
  live(data: unknown): boolean {
    if (!this.active) return false;
    // 사용자가 방금 탭한 응답은 시작 시 getter에 남아 있던 오래된 응답보다 우선한다.
    this.liveSeen = true;
    this.receive(data);
    return true;
  }

  /** 설치 시 가져온 응답은 새 탭을 받기 전까지만 전달한다. 중지됐거나 새 탭이 선행하면 false다. */
  cold(data: unknown): boolean {
    if (!this.active || this.liveSeen) return false;
    this.receive(data);
    return true;
  }

  stop() { this.active = false; }
}
