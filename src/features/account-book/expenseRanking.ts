import type { AccountBookRankingChartItem } from "./types.ts";
import { decimalToUnits, sumDecimalAmounts } from "./decimalMoney.ts";

/** 금액이 전체에서 차지하는 비율을 소수점 둘째 자리까지 반환한다. 전체가 양수가 아니면 0이다. */
export function calculatePercentage(amount: number | string, totalAmount: number | string) {
  const totalUnits = decimalToUnits(totalAmount);
  if (totalUnits <= BigInt(0)) {
    return 0;
  }


  // 정수 단위에서 반올림한 뒤 표시용 퍼센트로 변환해 부동소수점 합산을 피한다.
  return Number((decimalToUnits(amount) * BigInt(10000) + totalUnits / BigInt(2)) / totalUnits) / 100;
}

/** 기존 순위의 상위 항목을 유지하고, 표시 한도를 넘으면 나머지의 금액과 건수를 묶는다. */
export function buildPieChartItems(
  items: AccountBookRankingChartItem[],
  totalAmount: number | string,
  maxItems: number,
  othersName: string
): AccountBookRankingChartItem[] {
  if (items.length <= maxItems) {
    return items;
  }

  const visibleCount = Math.max(maxItems - 1, 1);
  const visibleItems = items.slice(0, visibleCount);
  const othersItems = items.slice(visibleCount);

  // 나머지 금액을 정확한 소수 단위로 더하고 전체 지출 기준 비율을 한 번 계산한다.
  const othersAmount = sumDecimalAmounts(othersItems.map((item) => item.amount));

  const othersTransactionCount = othersItems.reduce(
    (total, item) => total + item.transactionCount,
    0
  );

  return [
    ...visibleItems,
    {
      name: othersName,
      amount: othersAmount,
      transactionCount: othersTransactionCount,
      percentage: calculatePercentage(othersAmount, totalAmount),
    },
  ];
}

export type ExpenseRankingSelection = AccountBookRankingChartItem & {
  groupKeys: (string | null)[];
  excludedGroupKeys?: (string | null)[];
};

/** 차트 표시 행에 원래 집계 키를 붙인다. 합산 행은 상위 그룹을 제외하는 거래 조회도 지원한다. */
export function buildPieChartSelections(
  items: AccountBookRankingChartItem[],
  totalAmount: number | string,
  maxItems: number,
  othersName: string
): ExpenseRankingSelection[] {
  const visibleCount = Math.max(maxItems - 1, 1);

  // 표시명 대신 원래 집계 키를 보존해 실제 '기타'와 합산 항목을 구분한다.
  return buildPieChartItems(items, totalAmount, maxItems, othersName).map((item, index) => {
    const isCombined = items.length > maxItems && index === visibleCount;
    const members = isCombined
      ? items.slice(visibleCount)
      : [items[index]];
    const groupKey = (member: AccountBookRankingChartItem) => member.groupKey === undefined ? member.name : member.groupKey;

    return {
      ...item,
      groupKeys: members.map(groupKey),
      // 기타는 보이는 소수의 그룹을 제외해 매장이 많아도 요청이 커지지 않게 한다.
      ...(isCombined ? { excludedGroupKeys: items.slice(0, visibleCount).map(groupKey) } : {}),
    };
  });
}
