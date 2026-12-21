import type { RecommenderEvaluation } from '@stayreco/shared';
import ExcelJS from 'exceljs';
import { vietnamWallClock } from '../../common/http/calendar-date';
import { DATE_TIME, INT, listSheet } from '../stats/stats-export.service';

const PERCENT = '0.0%';
const SCORE = '0.000';

/** The names the admin page shows (frontend AdminRecommender.tsx). */
const METHODS: Record<RecommenderEvaluation['methods'][number]['key'], string> =
  {
    served: 'StayReco (đang dùng)',
    content: 'Chỉ theo sở thích',
    cf: 'Chỉ theo lịch sử',
    popularity: 'Gợi ý chung',
    random: 'Chọn bừa',
  };
/** Like the page, without `0-none`: a new guest always has onboarding answers. */
const GROUPS: Record<string, string> = {
  '0-prefs': 'Khách mới (đã trả lời câu hỏi sở thích)',
  '1-4': 'Đã ở 1–4 lần',
  '5+': 'Đã ở 5 lần trở lên',
};

/** The evidence page of the recommender as a workbook, one sheet per section. */
export function evaluationWorkbook(data: RecommenderEvaluation, now: Date) {
  const book = new ExcelJS.Workbook();
  book.creator = 'StayReco';
  book.created = now;

  const overview = listSheet(
    book,
    'Tổng quan',
    [
      { header: 'Chỉ số', width: 44 },
      { header: 'Giá trị', width: 18, numFmt: INT },
    ],
    [
      [
        'Cập nhật lần cuối',
        data.run && vietnamWallClock(new Date(data.run.finishedAt)),
      ],
      ['Khách có danh sách gợi ý riêng', data.run?.customers],
      ['Khách sạn', data.run?.hotels],
      ['Lượt đặt phòng 30 ngày qua', data.bookings.total],
      ['Lượt đặt phòng đến từ gợi ý', data.bookings.fromRecommendations],
      ['Thứ hạng trung vị của khách sạn được đặt', data.bookings.medianRank],
    ],
  );
  overview.getCell('B2').numFmt = DATE_TIME;
  overview.getCell('B7').numFmt = '0.0';

  listSheet(
    book,
    'So sánh cách gợi ý',
    [
      { header: 'Cách gợi ý', width: 24 },
      { header: 'Đoán trúng (Recall@10)', width: 24, numFmt: PERCENT },
      { header: 'Độ chính xác (Precision@10)', width: 28, numFmt: PERCENT },
      { header: 'Chất lượng thứ hạng (NDCG@10)', width: 32, numFmt: SCORE },
      { header: 'Sai số dự đoán điểm (RMSE)', width: 28, numFmt: SCORE },
      { header: 'Khách sạn mới được gợi ý', width: 26, numFmt: PERCENT },
      { header: 'Chỗ dành cho khách sạn mới', width: 28, numFmt: PERCENT },
      { header: 'Độ phủ khách sạn', width: 18, numFmt: PERCENT },
      { header: 'Chỗ ngoài nhóm nổi tiếng', width: 26, numFmt: PERCENT },
    ],
    data.methods.map((m) => [
      METHODS[m.key],
      m.recall,
      m.precision,
      m.ndcg,
      m.rmse,
      m.coldstartCoverage,
      m.newShare,
      m.coverage,
      m.tailShare,
    ]),
  );

  listSheet(
    book,
    'Theo nhóm khách',
    [
      { header: 'Nhóm khách', width: 40 },
      { header: 'Cách gợi ý', width: 24 },
      { header: 'Số khách', width: 12, numFmt: INT },
      { header: 'Đoán trúng (Recall@10)', width: 24, numFmt: PERCENT },
      { header: 'Chất lượng thứ hạng (NDCG@10)', width: 32, numFmt: SCORE },
    ],
    Object.entries(GROUPS).flatMap(([group, label]) =>
      data.methods.flatMap((m) =>
        m.byGroup
          .filter((g) => g.group === group)
          .map((g) => [label, METHODS[m.key], g.users, g.recall, g.ndcg]),
      ),
    ),
  );

  listSheet(
    book,
    'Phân bổ gợi ý',
    [
      { header: 'Nhóm (1 = nhiều đánh giá nhất)', width: 32 },
      { header: 'Số khách sạn', width: 14, numFmt: INT },
      { header: 'Đánh giá ít nhất', width: 18, numFmt: INT },
      { header: 'Đánh giá nhiều nhất', width: 20, numFmt: INT },
      { header: 'Phần đánh giá', width: 16, numFmt: PERCENT },
      { header: 'Phần chỗ trong gợi ý', width: 22, numFmt: PERCENT },
    ],
    data.longTail.map((b) => [
      b.band,
      b.hotels,
      b.minReviews,
      b.maxReviews,
      b.reviewShare,
      b.slotShare,
    ]),
  );
  return book;
}
