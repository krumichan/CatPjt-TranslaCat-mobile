import { ApiError } from "../../api/client.ts";
import { record, text } from "../../domain/chat/contracts.ts";

export interface DeletionReceipt {
  operationId: string;
  receiptSecret: string;
  expectedPublicId: string;
  returnScheme: "translacat-dev" | "translacat-preview" | "translacat";
}
export interface DeletionStatus {
  operationId: string;
  status: "PENDING" | "COMPLETED";
  requestedAtUtc: string;
  completedAtUtc: string | null;
  receiptExpiresAtUtc: string | null;
}

/** 브라우저 전달이나 상태 조회에 사용할 영수증을 검증한다. 작업 ID·증명·계정·복귀 스킴에 잘못된 값이 있으면 INVALID_DELETION_RECEIPT를 던진다. */
export function parseDeletionReceipt(value: unknown): DeletionReceipt {
  const dto = record(value);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(text(dto.operationId))
    || !/^[A-Za-z0-9_-]{43}$/.test(text(dto.receiptSecret))
    || !/^[A-Za-z0-9_-]{1,80}$/.test(text(dto.expectedPublicId))
    || !["translacat-dev", "translacat-preview", "translacat"].includes(text(dto.returnScheme))
  ) {
    throw new ApiError(0, "INVALID_DELETION_RECEIPT");
  }

  // 계약 검사를 통과한 필드만 새 영수증으로 옮겨 추가 응답 필드가 브라우저로 전달되지 않게 한다.
  return {
    operationId: dto.operationId as string, receiptSecret: dto.receiptSecret as string,
    expectedPublicId: dto.expectedPublicId as string, returnScheme: dto.returnScheme as DeletionReceipt["returnScheme"]
  };
}

/** 응답이 조회한 작업의 상태인지 검증한다. 다른 작업이나 잘못된 시각·상태가 오면 INVALID_DELETION_STATUS를 던진다. */
export function parseDeletionStatus(value: unknown, operationId: string): DeletionStatus {
  const dto = record(value);
  const date = (item: unknown): item is string => typeof item === "string" && Number.isFinite(Date.parse(item));

  // 완료 상태를 화면에 표시하기 전에 조회한 작업인지 확인하고 완료·만료 시각이 함께 있는지 검사한다.
  if (
    dto.operationId !== operationId
    || !["PENDING", "COMPLETED"].includes(text(dto.status))
    || !date(dto.requestedAtUtc)
    || (dto.completedAtUtc !== null && !date(dto.completedAtUtc))
    || (dto.receiptExpiresAtUtc !== null && !date(dto.receiptExpiresAtUtc))
    || (dto.status === "COMPLETED" && (dto.completedAtUtc === null || dto.receiptExpiresAtUtc === null))
  ) {
    throw new ApiError(0, "INVALID_DELETION_STATUS");
  }
  return {
    operationId, status: dto.status as DeletionStatus["status"], requestedAtUtc: dto.requestedAtUtc,
    completedAtUtc: dto.completedAtUtc as string | null, receiptExpiresAtUtc: dto.receiptExpiresAtUtc as string | null
  };
}

/** 검증한 영수증을 계정 삭제 웹 화면의 프래그먼트로 전달할 URL을 반환한다. 웹 주소는 자격 증명·경로·쿼리·해시 없는 HTTPS 주소여야 한다. */
export function deletionBrowserUrl(webBaseUrl: string, receipt: DeletionReceipt): string {
  const valid = parseDeletionReceipt(receipt);
  const base = new URL(webBaseUrl);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash || base.pathname !== "/") {
    throw new ApiError(0, "INVALID_DELETION_WEBSITE");
  }
  const url = new URL("/ko/account-deletion", base);
  // fragment는 HTTP 요청·referrer에 실리지 않고 페이지가 즉시 URL에서 제거한다. 인증 토큰은 포함하지 않는다.
  url.hash = new URLSearchParams({ ...valid }).toString();
  return url.toString();
}

/** 현재 영수증의 앱 복귀 주소인지 판단한다. 잘못된 주소나 다른 작업 ID는 false로 처리한다. 삭제 접수 여부는 상태 API에서 확인한다. */
export function validDeletionCallback(url: string, receipt: DeletionReceipt): boolean {
  try {
    const result = new URL(url);

    // 앱 환경과 복귀 목적지를 확인한 뒤, 쿼리에 현재 작업 ID 하나만 들어 있는지 확인한다.
    return result.protocol === receipt.returnScheme + ":"
      && result.hostname === "account-deletion"
      && (result.pathname === "" || result.pathname === "/")
      && !result.hash
      && !result.username
      && !result.password
      && Array.from(result.searchParams.keys()).length === 1
      && result.searchParams.get("operationId") === receipt.operationId;
  } catch {
    return false;
  }
}

/** 호출자가 준비한 난수 32바이트를 패딩 없는 URL-safe Base64 증명으로 변환한다. 입력 길이가 다르면 INVALID_RANDOM_SOURCE를 던진다. */
export function receiptSecret(bytes: Uint8Array): string {
  if (bytes.length !== 32) throw new ApiError(0, "INVALID_RANDOM_SOURCE");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let result = "";

  // 세 바이트씩 인코딩하고 끝 묶음에서는 실제 입력 바이트가 만드는 문자만 더해 43자 계약을 지킨다.
  for (let offset = 0; offset < bytes.length; offset += 3) {
    const number = (bytes[offset] << 16) | ((bytes[offset + 1] ?? 0) << 8) | (bytes[offset + 2] ?? 0);
    result += alphabet[(number >>> 18) & 63] + alphabet[(number >>> 12) & 63];
    if (offset + 1 < bytes.length) result += alphabet[(number >>> 6) & 63];
    if (offset + 2 < bytes.length) result += alphabet[number & 63];
  }
  return result;
}
