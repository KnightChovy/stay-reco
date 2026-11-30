import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  ContentStatus,
  ContentType,
  Prisma,
  PrismaClient,
  ScheduleStatus,
  SocialPlatform,
} from '../src/generated/prisma/client';

/**
 * Demo data for the staff marketing screens (phase 5) of Hồ Gươm Heritage Hotel, the hotel of staff.hanoi:
 * drafts, posts published over the last four weeks with their likes, shares and comments, two posts scheduled,
 * one that failed, and a month of AI use for the budget card.
 *
 * Nothing here can reach a real page. Published posts are already PUBLISHED, so the publisher never sends them; the
 * scheduled ones go to a demo Instagram account with no token, so when they fall due the publisher marks them FAILED
 * ("reconnect it") instead of posting. Their numbers are made up: "Cập nhật số liệu" on one of them asks Meta about a
 * post that does not exist and fails.
 *
 * Run again at will: the demo rows (external ids `demo_…`, the demo account, the titles below) are removed first.
 * The hotel's real posts and its connected Facebook page are left alone.
 *
 *   npx tsx prisma/seed-marketing-demo.ts
 */
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const HOTEL = 'Hồ Gươm Heritage Hotel';
const STAFF_EMAIL = 'staff.hanoi@stayreco.local';
const DEMO_INSTAGRAM = 'hoguomheritage.hanoi';
const DAY = 86_400_000;

type Demo = {
  title: string;
  body: string;
  type: ContentType;
  status: ContentStatus;
  /** Days ago it was written. */
  createdAgo: number;
  /** Published this many days ago on the hotel's Facebook page, with these final numbers. */
  published?: {
    ago: number;
    views: number;
    likes: number;
    shares: number;
    comments: number;
  };
  /** Scheduled this many days ahead on the demo Instagram account. */
  scheduledIn?: number;
  /** Failed this many days ago on the demo Instagram account. */
  failedAgo?: number;
};

const POSTS: Demo[] = [
  {
    title: 'Sáng phố cổ bên Hồ Gươm',
    body: 'Sáu giờ sáng, Hồ Gươm còn phủ một lớp sương mỏng. Từ ban công phòng Deluxe Lake View, bạn có thể nhìn các cụ tập thể dục quanh hồ, nghe tiếng xe đạp bán hoa leng keng qua phố Hàng Khay.\n\nMột ly cà phê trứng mang lên tận phòng, và Hà Nội cứ thế chậm lại cùng bạn. ☕🌿\n\n📍 15 Hàng Khay, Hoàn Kiếm\n#HoGuomHeritage #HaNoiPhoCo #StayReco',
    type: 'POST',
    status: 'PUBLISHED',
    createdAgo: 27,
    published: { ago: 26, views: 4820, likes: 312, shares: 41, comments: 27 },
  },
  {
    title: 'Ưu đãi cuối năm: giảm 15% khi đặt trước 30 ngày',
    body: 'Lên kế hoạch cho kỳ nghỉ cuối năm sớm, nhận ưu đãi sớm! 🎁\n\nĐặt phòng tại Hồ Gươm Heritage Hotel trước 30 ngày để được giảm 15% cho mọi hạng phòng, áp dụng cho kỳ lưu trú từ 01/12 đến 15/01.\n\n✔️ Bữa sáng kiểu Hà Nội cho 2 người\n✔️ Huỷ miễn phí trước 3 ngày\n\nĐặt ngay trên StayReco, không cần nhập mã. #UuDaiCuoiNam #HoGuomHeritage',
    type: 'PROMOTION',
    status: 'PUBLISHED',
    createdAgo: 21,
    published: { ago: 20, views: 7350, likes: 486, shares: 118, comments: 64 },
  },
  {
    title: '48 giờ ở phố cổ: lịch trình cho cặp đôi',
    body: 'Ngày 1: Sáng dạo Hồ Gươm và đền Ngọc Sơn, trưa bún chả Hàng Mành, chiều cà phê phố Đinh Tiên Hoàng ngắm hồ, tối xem múa rối nước rồi đi bộ phố đêm.\n\nNgày 2: Sáng phở gánh Hàng Chiếu, ghé Nhà hát Lớn và phố sách Đinh Lễ, chiều trà sen trên sân thượng khách sạn, tối ăn tối ở phố Tạ Hiện.\n\nTất cả đều trong vòng 15 phút đi bộ từ Hồ Gươm Heritage Hotel. Lưu lại cho chuyến đi sắp tới nhé! 💑',
    type: 'BLOG',
    status: 'PUBLISHED',
    createdAgo: 15,
    published: { ago: 14, views: 3910, likes: 257, shares: 96, comments: 31 },
  },
  {
    title: 'Trà sen chiều trên sân thượng',
    body: 'Ba giờ chiều, nắng nghiêng trên mái ngói phố cổ. Một ấm trà sen Tây Hồ, vài miếng bánh cốm, và cả Hồ Gươm trong tầm mắt. 🍵\n\nMiễn phí cho khách lưu trú từ 2 đêm. #HoGuomHeritage #TraSen',
    type: 'CAPTION',
    status: 'PUBLISHED',
    createdAgo: 9,
    published: { ago: 8, views: 2640, likes: 198, shares: 22, comments: 15 },
  },
  {
    title: 'Executive Suite: căn phòng nhìn trọn Hồ Gươm',
    body: '52 m², cửa kính từ sàn tới trần, bồn tắm hướng hồ. Executive Suite là căn phòng khách quay lại nhắc tên nhiều nhất. ✨\n\nPhù hợp cho kỳ trăng mật hoặc dịp kỷ niệm: đặt kèm gói trang trí hoa hồng và rượu vang ngay trên StayReco.\n#ExecutiveSuite #HoGuomHeritage',
    type: 'POST',
    status: 'PUBLISHED',
    createdAgo: 4,
    published: { ago: 3, views: 1880, likes: 143, shares: 19, comments: 12 },
  },
  {
    title: 'Giáng sinh ở phố cổ',
    body: 'Phố Hàng Mã đã lên đèn, nhà thờ Lớn chỉ cách 10 phút đi bộ. 🎄\n\nGói Giáng sinh tại Hồ Gươm Heritage Hotel: 2 đêm phòng Deluxe, bữa tối Giáng sinh cho 2 người và quà tặng thủ công từ làng gốm Bát Tràng. Số lượng có hạn!\n#GiangSinhHaNoi #HoGuomHeritage',
    type: 'PROMOTION',
    status: 'SCHEDULED',
    createdAgo: 2,
    scheduledIn: 4,
  },
  {
    title: 'Đếm ngược năm mới trên sân thượng',
    body: 'Đêm 31/12, sân thượng Hồ Gươm Heritage mở cửa cho khách lưu trú: nhạc acoustic, rượu vang nóng và pháo hoa Hồ Gươm ngay trước mặt. 🎆\n\nĐặt phòng từ hôm nay để giữ chỗ đẹp nhất!',
    type: 'POST',
    status: 'SCHEDULED',
    createdAgo: 1,
    scheduledIn: 9,
  },
  {
    title: 'Bữa sáng kiểu Hà Nội',
    body: 'Phở bò, bánh cuốn Thanh Trì, xôi xéo và cà phê trứng: bữa sáng ở Hồ Gươm Heritage là một chuyến đi ẩm thực Hà Nội thu nhỏ. 🍜',
    type: 'CAPTION',
    // A post whose only schedule failed goes back to DRAFT (content-status.ts), with the failure on its schedule.
    status: 'DRAFT',
    createdAgo: 6,
    failedAgo: 5,
  },
  {
    title: 'Ẩm thực đêm phố cổ: 7 món phải thử',
    body: 'Đêm phố cổ Hà Nội có 7 món bạn không nên bỏ lỡ: nem chua rán Hàng Buồm, bánh mì Phố Huế, chè Hàng Bạc, ốc luộc Đinh Liệt, phở cuốn Ngũ Xã, kem Tràng Tiền và cà phê muối. Bài viết này tổng hợp địa chỉ, giờ mở cửa và quãng đường đi bộ từ khách sạn…',
    type: 'BLOG',
    status: 'DRAFT',
    createdAgo: 1,
  },
  {
    title: 'Mùa hoa sữa',
    body: 'Hà Nội tháng 11, hoa sữa nồng nàn trên phố Nguyễn Du. Mở cửa sổ phòng, để mùi hương ấy chào buổi tối của bạn. 🌼',
    type: 'CAPTION',
    status: 'DRAFT',
    createdAgo: 0,
  },
  {
    title: 'Ở lâu hơn, nhận nhiều hơn',
    body: 'Lưu trú từ 3 đêm tại Hồ Gươm Heritage Hotel: tặng 1 bữa tối cho 2 người và đưa đón sân bay Nội Bài một chiều. Áp dụng đến hết tháng 12.',
    type: 'PROMOTION',
    status: 'DRAFT',
    createdAgo: 0,
  },
];

/** Three readings of a post's numbers: after a day, after a few days, now. Growth slows, as real posts do. */
function snapshots(final: NonNullable<Demo['published']>, publishedAt: Date) {
  const span = Math.max(final.ago, 1) * DAY;
  return [0.55, 0.85, 1].map((share, i) => ({
    views: Math.round(final.views * share),
    likes: Math.round(final.likes * share),
    shares: Math.round(final.shares * share),
    comments: Math.round(final.comments * share),
    recordedAt: new Date(publishedAt.getTime() + [DAY, span * 0.5, span][i]),
  }));
}

async function main() {
  const hotel = await prisma.hotel.findFirstOrThrow({
    where: { name: HOTEL },
    select: { hotelId: true },
  });
  const staff = await prisma.userAccount.findUniqueOrThrow({
    where: { email: STAFF_EMAIL },
    select: { userAccountId: true },
  });
  const facebook = await prisma.socialAccount.findFirst({
    where: { hotelId: hotel.hotelId, platform: 'FACEBOOK' },
    select: { socialAccountId: true },
  });
  const now = Date.now();

  // Remove the previous demo rows, never the hotel's real posts.
  const titles = POSTS.map((p) => p.title);
  const old = await prisma.marketingContent.findMany({
    where: { hotelId: hotel.hotelId, title: { in: titles } },
    select: { marketingContentId: true },
  });
  const oldIds = old.map((c) => c.marketingContentId);
  await prisma.$transaction([
    prisma.contentMetric.deleteMany({
      where: { contentSchedule: { marketingContentId: { in: oldIds } } },
    }),
    prisma.contentSchedule.deleteMany({
      where: { marketingContentId: { in: oldIds } },
    }),
    prisma.marketingContent.deleteMany({
      where: { marketingContentId: { in: oldIds } },
    }),
    prisma.aiUsage.deleteMany({
      where: { hotelId: hotel.hotelId, purpose: { startsWith: 'demo-' } },
    }),
  ]);

  // The demo Instagram account: no token, so nothing scheduled on it can ever be posted.
  const instagram =
    (await prisma.socialAccount.findFirst({
      where: { hotelId: hotel.hotelId, accountName: DEMO_INSTAGRAM },
      select: { socialAccountId: true },
    })) ??
    (await prisma.socialAccount.create({
      data: {
        hotelId: hotel.hotelId,
        platform: SocialPlatform.INSTAGRAM,
        accountName: DEMO_INSTAGRAM,
      },
      select: { socialAccountId: true },
    }));
  // Published posts sit on the real Facebook page when there is one (the analytics screen reads its posts), else on
  // the demo account. Being PUBLISHED, they are never sent anywhere.
  const publishedOn = facebook ?? instagram;

  let n = 0;
  for (const p of POSTS) {
    n++;
    const content = await prisma.marketingContent.create({
      data: {
        hotelId: hotel.hotelId,
        hotelStaffId: staff.userAccountId,
        title: p.title,
        body: p.body,
        contentType: p.type,
        status: p.status,
        createdAt: new Date(now - p.createdAgo * DAY - n * 3_600_000),
      },
      select: { marketingContentId: true },
    });
    if (p.published) {
      const publishedAt = new Date(now - p.published.ago * DAY);
      const schedule = await prisma.contentSchedule.create({
        data: {
          marketingContentId: content.marketingContentId,
          socialAccountId: publishedOn.socialAccountId,
          scheduledAt: publishedAt,
          publishedAt,
          status: ScheduleStatus.PUBLISHED,
          externalPostId: `demo_${n}`,
        },
        select: { contentScheduleId: true },
      });
      await prisma.contentMetric.createMany({
        data: snapshots(p.published, publishedAt).map((m) => ({
          ...m,
          contentScheduleId: schedule.contentScheduleId,
          platform: facebook
            ? SocialPlatform.FACEBOOK
            : SocialPlatform.INSTAGRAM,
        })),
      });
    } else if (p.scheduledIn !== undefined) {
      await prisma.contentSchedule.create({
        data: {
          marketingContentId: content.marketingContentId,
          socialAccountId: instagram.socialAccountId,
          scheduledAt: new Date(now + p.scheduledIn * DAY),
          status: ScheduleStatus.SCHEDULED,
        },
      });
    } else if (p.failedAgo !== undefined) {
      await prisma.contentSchedule.create({
        data: {
          marketingContentId: content.marketingContentId,
          socialAccountId: instagram.socialAccountId,
          scheduledAt: new Date(now - p.failedAgo * DAY),
          status: ScheduleStatus.FAILED,
          failureReason: 'The page has no usable token: reconnect it',
        },
      });
    }
  }

  // A month of AI writing for the budget card: drafts, variants, a brand voice and two pictures.
  const usage: Prisma.AiUsageCreateManyInput[] = [];
  for (let i = 0; i < 18; i++) {
    const picture = i % 9 === 4;
    usage.push({
      hotelId: hotel.hotelId,
      hotelStaffId: staff.userAccountId,
      purpose: picture
        ? 'demo-marketing-image'
        : i % 6 === 0
          ? 'demo-brand-voice'
          : 'demo-marketing-variants',
      model: picture ? 'gemini-3.1-flash-image' : 'gemini-3.8-flash',
      inputTokens: picture ? 400 : 1800 + i * 40,
      outputTokens: picture ? 1100 : 900 + i * 25,
      costUsd: new Prisma.Decimal(picture ? 0.0663 : 0.0047 + i * 0.0002),
      latencyMs: picture ? 9200 : 3100 + i * 90,
      createdAt: new Date(
        Math.max(
          now - (27 - i * 1.4) * DAY,
          new Date(new Date(now).setDate(1)).getTime(),
        ),
      ),
    });
  }
  await prisma.aiUsage.createMany({ data: usage });

  console.log(
    `Marketing demo for ${HOTEL}: ${POSTS.length} pieces (5 published, 2 scheduled, 1 failed back to draft, 3 drafts), ${usage.length} AI calls.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
