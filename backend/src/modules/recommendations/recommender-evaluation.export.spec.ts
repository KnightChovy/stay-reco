import type { RecommenderEvaluation } from '@stayreco/shared';
import ExcelJS from 'exceljs';
import { evaluationWorkbook } from './recommender-evaluation.export';

const now = new Date('2026-12-21T03:00:00Z');

async function reopened(data: RecommenderEvaluation) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await evaluationWorkbook(data, now).xlsx.writeBuffer());
  return (sheet: string, cell: string) =>
    book.getWorksheet(sheet)!.getCell(cell).value;
}

describe('evaluationWorkbook', () => {
  it('writes the figures of the page as numbers, one sheet per section', async () => {
    const cell = await reopened({
      run: {
        id: '00000000-0000-4000-8000-000000000001',
        version: 'v1',
        finishedAt: '2026-12-20T20:00:00.000Z',
        customers: 385,
        hotels: 73,
      },
      split: null,
      methods: [
        {
          key: 'served',
          rmse: null,
          precision: 0.1,
          recall: 0.303,
          ndcg: 0.21,
          newShare: 0.2,
          coldstartCoverage: 0.9,
          coverage: 0.95,
          tailShare: 0.5,
          byGroup: [
            { group: '0-none', users: 3, recall: 0.1, ndcg: 0.1 },
            { group: '5+', users: 179, recall: 0.57, ndcg: 0.3 },
          ],
        },
      ],
      longTail: [
        {
          band: 1,
          hotels: 15,
          minReviews: 20,
          maxReviews: 90,
          reviewShare: 0.6,
          slotShare: 0.3,
        },
      ],
      bookings: { total: 12, fromRecommendations: 4, medianRank: 2.5 },
    });
    // 20:00 UTC is 03:00 the next day in Vietnam.
    expect(cell('Tổng quan', 'B2')).toEqual(new Date('2026-12-21T03:00:00Z'));
    expect(cell('Tổng quan', 'B7')).toBe(2.5);
    expect(cell('So sánh cách gợi ý', 'A2')).toBe('StayReco (đang dùng)');
    expect(cell('So sánh cách gợi ý', 'B2')).toBe(0.303);
    expect(cell('So sánh cách gợi ý', 'E2')).toBeNull();
    // `0-none` is left out, as on the page.
    expect(cell('Theo nhóm khách', 'A2')).toBe('Đã ở 5 lần trở lên');
    expect(cell('Phân bổ gợi ý', 'F2')).toBe(0.3);
  });

  it('opens before the first run', async () => {
    const cell = await reopened({
      run: null,
      split: null,
      methods: [],
      longTail: [],
      bookings: { total: 0, fromRecommendations: 0, medianRank: null },
    });
    expect(cell('Tổng quan', 'B2')).toBeNull();
    expect(cell('So sánh cách gợi ý', 'A2')).toBeNull();
  });
});
