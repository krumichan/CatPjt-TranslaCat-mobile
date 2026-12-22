import type { ReceiptBatchRegistrationRequest } from "./types.ts";
import type { ReceiptBatchAttempt } from "./receipt-review/types.ts";

export type SavedReceiptAttempt = ReceiptBatchAttempt & { request: ReceiptBatchRegistrationRequest };

/** 등록 시도를 로그인 세션과 장부별로 임시 보관한다. 같은 중복 방지 키와 본문으로 재시도할 수 있고 디스크에는 쓰지 않는다. */
export function createReceiptAttemptStore() {
  const sessions = new Map<string, Map<number, SavedReceiptAttempt>>();
  return {
    read(session: string, book: number) { return sessions.get(session)?.get(book) ?? null; },
    // 요청 객체의 이후 변경과 분리해, 동일한 등록 시도를 보낼 본문 사본을 보관한다.
    write(session: string, book: number, attempt: SavedReceiptAttempt) {
      let books = sessions.get(session);
      if (!books) {
        books = new Map();
        sessions.set(session, books);
      }


      // 화면 이동 중에도 동일 payload/key를 회수한다. 금융 원문은 디스크나 로그에 보존하지 않는다.
      books.set(book, JSON.parse(JSON.stringify(attempt)) as SavedReceiptAttempt);
    },
    // 지정 장부의 시도만 지우고, 보관 항목이 없으면 해당 로그인 세션의 버킷도 제거한다.
    clear(session: string, book: number) {
      const books = sessions.get(session); books?.delete(book);
      if (!books?.size) sessions.delete(session);
    },
    clearSession(session: string) { sessions.delete(session); },
    clearAll() { sessions.clear(); },
  };
}

export const receiptAttemptMemory = createReceiptAttemptStore();
