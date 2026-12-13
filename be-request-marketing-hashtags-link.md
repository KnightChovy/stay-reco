# Yêu cầu sửa BE — Hashtag và liên kết về website khi đăng bài marketing

Người gửi: FE (staff). Phạm vi: `backend/src/modules/marketing`, `packages/shared/src/schemas/marketing.ts`,
`backend/prisma/schema.prisma`, `docs/api/marketing.md`.

Gồm 4 việc:

1. [Thêm trường `hashtags` và `linkUrl` cho bài marketing](#1-thêm-trường-hashtags-và-linkurl) — **ưu tiên**
2. [Publisher đăng hashtag và liên kết đúng cách](#2-publisher-đăng-hashtag-và-liên-kết-đúng-cách)
3. [AI viết bài trả hashtag riêng](#3-ai-viết-bài-trả-hashtag-riêng)
4. [Chủ khách sạn thấy hashtag và liên kết khi duyệt](#4-chủ-khách-sạn-thấy-hashtag-và-liên-kết-khi-duyệt)

---

## 0. Hiện trạng (đã kiểm tra trong code)

Câu hỏi: hiện tại có đăng được nội dung cùng hashtag và liên kết dẫn về website không?

**Có, nhưng chỉ bằng cách viết thẳng vào nội dung bài (`body`).** Backend chưa có chỗ riêng cho cả hai.

| Phần | Hiện trạng | Chỗ trong code |
|---|---|---|
| Trường dữ liệu | `MarketingContent` chỉ có `title`, `body`, `mediaUrl`. Không có `hashtags`, không có link. | `prisma/schema.prisma` model `MarketingContent`; `createContentSchema` / `updateContentSchema` trong `packages/shared/src/schemas/marketing.ts` |
| Đăng Facebook | `message = title + "\n\n" + body`. Có ảnh thì gọi `/photos` với `caption = message`, không ảnh thì gọi `/feed` với `message`. Không gửi tham số `link`. | `publishers/facebook.publisher.ts` `publish()` |
| Hashtag | Chỉ là chữ trong `body`. AI chỉ được dặn thêm hashtag cho **Instagram** ("3 to 5 relevant hashtags"), Facebook thì không. | `content.service.ts` `PLATFORM_BRIEFS` |
| Liên kết về web | Không có gì. Không có `WEB_APP_URL` trong luồng marketing (`WEB_APP_URL` chỉ dùng cho email). AI cũng không được biết địa chỉ trang khách sạn. | `config/env.ts`, `mail-composer.ts` |

Hệ quả khi staff tự gõ hashtag và link vào cuối `body`:

- Bài **không có ảnh** (`/feed`): hashtag bấm được, link tự hiện thẻ xem trước. Chạy được.
- Bài **có ảnh** (`/photos`): hashtag bấm được, link chỉ là chữ trong chú thích, **Facebook không tạo thẻ xem trước**.
- Không kiểm tra gì: sai link, quá nhiều hashtag, link ra ngoài trang StayReco vẫn lưu và đăng được.
- Không biết lượt vào web đến từ bài nào (không có UTM).
- Chủ khách sạn duyệt một khối chữ; không thấy rõ đâu là hashtag, đâu là link.

FE đã thêm sẵn giao diện (hashtag dạng chip, ô liên kết, nút "Dùng trang khách sạn", công tắc UTM, gợi ý hashtag) tại
`frontend/src/features/staff/marketing/PostExtrasPanel.tsx`. Hiện nó ghi hashtag và link vào **đoạn cuối của `body`**
(logic ở `frontend/src/features/staff/lib/post-extras.ts`), nên chạy được ngay với API hiện tại. Khi BE có trường riêng, FE
chỉ cần đổi chỗ đọc/ghi sang trường đó; staff không thấy khác gì.

---

## 1. Thêm trường `hashtags` và `linkUrl`

### Yêu cầu

Thêm hai trường vào bài marketing (`MarketingContent`), lưu, trả ra và sửa được cùng với `title` và `body`.

| Trường | Kiểu | Quy tắc |
|---|---|---|
| `hashtags` | `string[]`, mặc định `[]` | tối đa **10**; mỗi phần tử bắt đầu bằng `#`, sau đó là chữ (có dấu tiếng Việt), số hoặc `_`, không dấu cách, tối đa 50 ký tự; không trùng nhau (không phân biệt hoa thường); server tự thêm `#` nếu thiếu |
| `linkUrl` | `string \| null`, mặc định `null` | URL `https` (hoặc `http` khi dev), tối đa 500 ký tự; **host phải là host của `WEB_APP_URL`** (chỉ cho dẫn về StayReco, không cho link ra ngoài); `null` để xoá |

Chi tiết:

- Cột DB: `hashtags String[] @default([])`, `linkUrl String? @db.VarChar(500)`. Cần một migration; dòng cũ nhận `[]` và `null`.
- `createContentSchema`: nhận `hashtags?` và `linkUrl?`. Bài do AI viết (`POST /hotels/:id/marketing-content` sau `variants`) lưu cả hai.
- `updateContentSchema`: nhận `hashtags?` và `linkUrl?` (`null` xoá được `linkUrl`; `[]` xoá hết hashtag). Điều kiện "ít nhất một trường" giữ nguyên, tính cả hai trường mới.
- `marketingContentSchema` (response) và `docs/api/marketing.md`: thêm `hashtags: string[]` và `linkUrl: string | null`.
- Lỗi sai định dạng: `400 VALIDATION_ERROR` với `details[].field` là `hashtags` hoặc `linkUrl` (FE đang map lỗi theo field). Thông điệp gợi ý: `at most 10 hashtags`, `a hashtag has letters, digits and _ only`, `the link must point to the StayReco site`.
- Gợi ý cho trang khách sạn: `linkUrl` có thể là `${WEB_APP_URL}/hotels/:hotelId`, `.../hotels/:hotelId/rooms/:roomId` hoặc `.../blog/:slug`. Chỉ cần kiểm tra host, không cần kiểm tra đường dẫn tồn tại.

### Tương thích với bài cũ

Bài cũ có thể đã có hashtag và link ở cuối `body`. Không bắt buộc BE tách; FE sẽ tự tách đoạn cuối khi mở bài cũ
(`splitPostExtras`) và gửi `hashtags` / `linkUrl` ở lần lưu tiếp theo.

---

## 2. Publisher đăng hashtag và liên kết đúng cách

### Hiện trạng

`FacebookPublisher.publish()` chỉ ghép `title` và `body`. `PublishablePost` (`publishers/social-publisher.ts`) chỉ có `title`, `body`, `mediaUrl`.

### Yêu cầu

Thêm `hashtags` và `linkUrl` vào `PublishablePost` và để từng publisher xử lý:

**Facebook**

- Nội dung đăng: `title` + `body` + một dòng hashtag nối bằng dấu cách ở cuối (nếu có). Không lặp lại hashtag đã nằm trong `body`.
- **Không có ảnh** (`/feed`): gửi `message` kèm tham số `link = linkUrl`. Khi đó Facebook tạo thẻ xem trước (ảnh, tiêu đề, mô tả lấy từ trang). Không đặt link trong `message` nữa để tránh hiện hai lần.
- **Có ảnh** (`/photos`): Facebook không cho gắn `link` vào bài ảnh. Đặt `linkUrl` thành một dòng riêng trong `caption`, trước dòng hashtag. FE đã ghi chú điều này cho staff ("liên kết là chữ trong chú thích, không có thẻ xem trước").

**Instagram**

- Hashtag ghép vào cuối `caption`.
- Instagram **không bấm được link trong chú thích**. Không ghép `linkUrl` vào caption; bỏ qua và ghi log mức debug. (Nếu muốn thì thêm dòng "Link ở bio" thay vì URL; hỏi lại FE nếu làm.)

**TikTok:** chưa đăng, giữ nguyên.

### UTM (theo dõi lượt vào web từ bài)

Khi đăng, BE gắn tham số vào `linkUrl` nếu chưa có `utm_*`:

```
utm_source=<facebook|instagram>&utm_medium=social&utm_campaign=<marketingContentId>
```

Lưu `linkUrl` gốc trong DB, chỉ gắn UTM lúc gửi sang nền tảng. Như vậy chủ khách sạn thấy link sạch khi duyệt, còn lượt truy cập vẫn phân biệt được từng bài. (FE có công tắc "Gắn mã theo dõi UTM" ghi `utm_source=facebook&utm_medium=social` vào link; nếu BE tự gắn thì FE sẽ bỏ công tắc này.)

---

## 3. AI viết bài trả hashtag riêng

### Hiện trạng

`PLATFORM_BRIEFS.FACEBOOK` không nhắc hashtag; `PLATFORM_BRIEFS.INSTAGRAM` bảo AI đặt 3 đến 5 hashtag **trong `body`**. Kết quả AI (`writtenContentSchema`) chỉ có `title` và `body`.

### Yêu cầu

- `writtenContentSchema` thêm `hashtags: string[]` (3 đến 5 phần tử, theo quy tắc ở việc 1). `POST .../marketing-content/variants` trả `hashtags` trong từng phương án; FE hiện sẵn cho staff chọn và sửa.
- Sửa `PLATFORM_BRIEFS`: Facebook "3 to 5 relevant hashtags" (đặt trong `hashtags`, không đặt trong `body`); Instagram cũng đưa hashtag vào `hashtags` thay vì cuối `body`.
- **AI không được tự viết URL** vào `body` hay `hashtags`. Link do staff chọn (hoặc BE điền mặc định bằng trang khách sạn ở việc 1), tránh AI bịa đường dẫn.
- Hashtag nên gồm tên khách sạn, thành phố và một hashtag chung của StayReco (`#StayReco`); không bịa tên địa danh không có trong dữ liệu khách sạn.

---

## 4. Chủ khách sạn thấy hashtag và liên kết khi duyệt

- `GET /hotels/:hotelId/marketing-content` và `GET /marketing-content/:id` đã trả hai trường mới (việc 1); màn "Duyệt bài đăng" của partner sẽ hiện chúng riêng.
- Đổi `hashtags` hoặc `linkUrl` được coi là sửa nội dung: theo quy tắc hiện có, bài `DRAFT` / `REJECTED` giữ `DRAFT`; nếu BE làm [`be-request-marketing.md`](./be-request-marketing.md) mục 1 (sửa bài đã duyệt) thì hai trường này cũng đưa bài về `DRAFT` và phải duyệt lại.
- `PUBLISHED`: không sửa được, như cũ.

---

## Kiểm tra sau khi sửa

1. Tạo bài có 3 hashtag và `linkUrl` = trang khách sạn, không ảnh, đăng ngay: bài Facebook có thẻ xem trước và hashtag ở cuối.
2. Cùng bài nhưng có ảnh: chú thích có link ở dòng riêng, hashtag cuối cùng.
3. `linkUrl` trỏ ra ngoài `WEB_APP_URL` → `400 VALIDATION_ERROR` field `linkUrl`; 11 hashtag → `400` field `hashtags`.
4. Mở link từ bài đã đăng: URL có `utm_source`, `utm_medium=social`, `utm_campaign=<id bài>`.
5. `variants` trả `hashtags` riêng, `body` không còn hashtag ở cuối.
6. Bài cũ (hashtag nằm trong `body`) vẫn đăng bình thường.

## Phía FE khi BE xong

- `PostExtrasPanel` đổi từ đọc/ghi đoạn cuối `body` sang `hashtags` / `linkUrl` của bài (một thay đổi nhỏ trong `useContentEditor`).
- Màn tạo bài bằng AI (`GenerateContentDialog`) hiện và cho sửa hashtag của từng phương án.
- Màn duyệt bài của partner hiện hashtag và liên kết (việc của người phụ trách partner).
- Xoá câu ghi chú "lưu ở cuối nội dung bài" và công tắc UTM nếu BE tự gắn UTM.
