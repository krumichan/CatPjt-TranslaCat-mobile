import type { ImageArea, ImagePoint, OcrImage } from "./contracts.ts";

export const fullImage: ImageArea = [0, 0, 1, 1];

/** 양수인 화면·이미지 폭과 높이에서 비율을 보존한 실제 표시 사각형을 계산한다. 좌표는 화면 컨테이너의 왼쪽 위 기준이다. */
export function imageFrame(width: number, height: number, imageWidth: number, imageHeight: number) {
  const scale = Math.min(width / imageWidth, height / imageHeight);
  const displayWidth = imageWidth * scale;
  const displayHeight = imageHeight * scale;

  // 두 축에서 잘리지 않는 배율을 먼저 정하고 남는 공간을 양쪽에 나눠 실제 이미지 원점을 구한다.
  return {
    left: (width - displayWidth) / 2,
    top: (height - displayHeight) / 2,
    width: displayWidth,
    height: displayHeight,
  };
}

/** 화면 컨테이너 기준 탭 위치를 실제 이미지의 0–1 좌표로 반환한다. 표시 영역이 없거나 탭이 여백에 있으면 null이다. */
export function toImagePoint(x: number, y: number, frame: ReturnType<typeof imageFrame>): ImagePoint | null {
  if (frame.width <= 0 || frame.height <= 0) return null;

  // 실제 이미지의 원점을 먼저 빼야 가운데 맞춤으로 생긴 여백이 좌표에 들어가지 않는다.
  const px = (x - frame.left) / frame.width;
  const py = (y - frame.top) / frame.height;
  return px >= 0 && px <= 1 && py >= 0 && py <= 1 ? [px, py] : null;
}

/** 정규화한 두 점을 왼쪽·위·오른쪽·아래 순서의 잘라내기 범위로 반환한다. 폭이나 높이가 0.02 미만이면 null이다. */
export function imageArea(first: ImagePoint, second: ImagePoint): ImageArea | null {
  const [x, y] = first;
  const [u, v] = second;
  if (Math.abs(x - u) < 0.02 || Math.abs(y - v) < 0.02) return null;

  // 최소 폭과 높이가 실제로 확보된 뒤에만 모서리를 정렬해 서버에 넘길 수 있는 범위를 만든다.
  return [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
}

/** 방향 보정된 OCR 꼭짓점 네 개를 원본 이미지 위의 표시 영역으로 변환한다. 변환할 수 없는 좌표나 크기는 null로 처리한다. */
export function regionOnImage(
  result: OcrImage,
  polygon: readonly ImagePoint[],
  area: ImageArea,
  cropDimensions: { width: number; height: number },
): ImageArea | null {
  // 차원과 원소를 확인한 뒤 역변환 가능 여부를 검사한다. 역행렬이 없는 응답을 화면에 배치하지 않는다.
  const matrix = result.image.inputToImage;
  if (matrix.length !== 6 || !matrix.every(Number.isFinite) || polygon.length !== 4) return null;

  const [a, b, c, d, e, f] = matrix;
  const determinant = a * e - b * d;
  if (Math.abs(determinant) < 1e-10) return null;

  // 정규화하기 전에 결과의 표시 크기와 역변환된 업로드 크기를 각각 확인한다.
  const [left, top, right, bottom] = area;
  const { width, height } = cropDimensions;
  if (!(width > 0 && height > 0 && result.image.widthPx > 0 && result.image.heightPx > 0)) return null;

  // 서버 표시 픽셀 좌표를 먼저 검사하고 실제 업로드 좌표로 역변환한다. 그 결과를 전체 이미지 쪽 비율로 옮긴다.
  const points: ImagePoint[] = [];
  for (const [x, y] of polygon) {
    if (!Number.isFinite(x) || !Number.isFinite(y)
      || x < 0 || x > result.image.widthPx || y < 0 || y > result.image.heightPx) return null;

    const originalX = (e * (x - c) - b * (y - f)) / determinant / width;
    const originalY = (-d * (x - c) + a * (y - f)) / determinant / height;
    if (
      originalX < -0.001 || originalX > 1.001
      || originalY < -0.001 || originalY > 1.001
    ) return null;

    // 반올림으로 생긴 작은 범위 초과만 경계에 고정한다. 허용 오차를 벗어난 점은 위에서 거절한다.
    points.push([
      left + (right - left) * Math.max(0, Math.min(1, originalX)),
      top + (bottom - top) * Math.max(0, Math.min(1, originalY)),
    ]);
  }

  // 네 꼭짓점의 외접 사각형은 표시 전용이다. 원문 탭은 별도 읽기 순서 목록에서도 가능하다.
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** 선택 영역을 픽셀 단위로 다시 표현해 실제 crop 반올림과 화면 표시를 맞춘다. */
export function pixelRoundedArea(area: ImageArea, width: number, height: number): ImageArea {
  return [
    Math.floor(area[0] * width) / width,
    Math.floor(area[1] * height) / height,
    Math.ceil(area[2] * width) / width,
    Math.ceil(area[3] * height) / height,
  ];
}
