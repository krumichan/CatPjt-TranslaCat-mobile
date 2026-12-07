// 레이아웃 측정 뒤 늦게 도착한 scroll 이벤트가 이전 키보드 높이를 되돌리지 않게 한다.
export class ChatScrollMetrics {
  viewport = 0;
  content = 0;
  offset = 0;
  private measuredViewport: number | null = null;
  private measuredContent: number | null = null;

  /** 레이아웃이 측정한 뷰포트 높이를 저장하고 이전 측정값과 달라졌는지 반환한다. */
  measureViewport(height: number) {
    const changed = this.measuredViewport !== height;
    this.measuredViewport = height;
    this.viewport = height;
    return changed;
  }

  /** 레이아웃이 측정한 메시지 콘텐츠 높이를 저장하고 이전 측정값과 달라졌는지 반환한다. */
  measureContent(height: number) {
    const changed = this.measuredContent !== height;
    this.measuredContent = height;
    this.content = height;
    return changed;
  }

  /** 스크롤 위치를 갱신하고 아직 직접 측정하지 않은 크기에만 이벤트 값으로 초기화한다. */
  observeScroll(offset: number, content: number, viewport: number) {
    this.offset = offset;

    // 측정 뒤에 도착한 스크롤 이벤트에서 예전 키보드·내용 높이를 다시 받아들이지 않는다.
    if (this.measuredContent === null) this.content = content;
    if (this.measuredViewport === null) this.viewport = viewport;
  }
}
