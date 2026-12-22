/** 전송이 확정됐거나 별도 확인 영역으로 옮긴 본문만 비운다. 이후 입력과 확정 거절은 보존한다. */
export function draftAfterSend(current: string, sent: string, accepted: boolean, uncertain: boolean) {
  return current === sent && (accepted || uncertain) ? "" : current;
}
