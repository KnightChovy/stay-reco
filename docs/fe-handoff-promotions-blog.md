# Bàn giao cho FE: Khuyến mãi, Blog và Điểm đến

Trả lời ba file `be-request-promotions.md`, `be-request-blog.md` và yêu cầu API điểm đến cho trang chủ. Backend đã làm xong cả hai; phần còn lại là các trang phía khách.

Type dùng chung đều có trong `@stayreco/shared`. Swagger (`/api/docs`) có đủ mô tả, xem tag `promotions`, `stays` và `blog`.

---

## 0. Lấy code và dữ liệu

```
git pull
cd packages/shared && npm run build
cd ../../backend
npm run db:deploy        # migration mới: cột slug, blog_published_at của marketing_content
npm run db:seed:blog     # 8 bài blog thật (cần đã chạy npm run db:seed)
```

- `db:seed:blog` nạp **8 bài blog AI viết thật** cho 4 khách sạn demo ở Hà Nội, Đà Nẵng, TP.HCM, kèm ảnh AI vẽ (link Cloudinary). Không tốn tiền AI; chạy lại thì bỏ qua bài đã có.
- **Khuyến mãi** không có seed. Muốn có dữ liệu thử thì đăng nhập chủ khách sạn (ví dụ `partner.hanoi@stayreco.local`, mật khẩu `Demo@123456`) và tạo chương trình ở trang quản lý khuyến mãi, hoặc gọi `POST /hotels/:hotelId/promotions`. Chương trình phải **tự áp dụng** (không bật "chỉ dùng bằng mã") mới hiện công khai.

---

## 1. Khuyến mãi

### 1.1 `GET /promotions` (công khai, không cần đăng nhập)

Các chương trình **tự áp dụng** đang dùng được hôm nay: đang bật, trong thời hạn, còn lượt, không phải loại chỉ dùng bằng mã, ở khách sạn đang bán. Chương trình **toàn sàn** (`hotel: null`) áp dụng ở mọi khách sạn nên luôn có mặt, kể cả khi lọc theo `city` hay `hotelId`.

| Query | Ý nghĩa |
|---|---|
| `city` | Thành phố của khách sạn (không phân biệt hoa thường) |
| `hotelId` | Khuyến mãi một lượt đặt ở khách sạn này sẽ nhận |
| `sort` | `ending_soon` (mặc định, sắp hết hạn trước), `biggest` (giảm % trước, rồi giảm tiền, lớn nhất trước), `newest` |
| `page`, `pageSize` | `pageSize` tối đa 50 |

Mỗi phần tử: type `PublicPromotion`.

```ts
{
  id, name, description,
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT',
  discountValue,
  maxDiscountPercent: number | null,   // KHÁC yêu cầu, xem dưới
  minBookingAmount: number | null,
  validFrom: 'YYYY-MM-DD' | null,
  validTo: 'YYYY-MM-DD' | null,
  usesLeft: number | null,             // null = không giới hạn
  hotel: { id, name, city, starRating, coverImageUrl, rating } | null,
}
```

**Khác với yêu cầu:**
- **Không có `maxDiscount`**: bảng khuyến mãi không có trần giảm tiền. Thay vào đó có `maxDiscountPercent`: bằng **8** với chương trình toàn sàn (sàn không giảm quá 8% tiền phòng), `null` với chương trình của khách sạn. Ví dụ chương trình toàn sàn "Giảm 20%" thực tế chỉ giảm tối đa 8%; nên ghi "Giảm đến 8%" hoặc dùng `amount` ở mục 1.2.

### 1.2 Trang tìm kiếm `GET /hotels`

Mỗi khách sạn có thêm:

```ts
fromTotal: number                  // ĐÃ ĐỔI NGHĨA: giá cả kỳ ở SAU khuyến mãi tự áp dụng
fromTotalBeforeDiscount: number | null   // giá trước khuyến mãi; null nếu không có khuyến mãi
bestPromotion: {
  id, name, discountType, discountValue,
  amount: number                   // số tiền thật được giảm cho kỳ ở này
} | null
```

Query mới: `hasPromotion=true` chỉ lấy khách sạn đang có khuyến mãi tự áp dụng cho kỳ ở đó.

**Cần lưu ý:**
- **`fromTotal` giờ là giá đã giảm**, chính là số tiền khách sẽ trả khi không nhập mã. Bộ lọc `priceMin`/`priceMax` và sắp xếp theo giá cũng dùng giá này. Giá gạch là `fromTotalBeforeDiscount`.
- Giá được tính bằng **đúng hàm của bước đặt phòng**. Đã kiểm tra: giá thẻ tìm kiếm khớp `expectedTotal` của `POST /bookings/discount-quote` cho cùng kỳ ở. FE không cần tự tính.
- Nhãn "-20%": với chương trình toàn sàn nên dựa vào `amount` (đã áp trần 8%), không dựa vào `discountValue`.
- Trợ lý AI dùng chung kết quả tìm kiếm, nên cũng báo giá đã giảm.

### 1.3 Trang khách sạn

Không có API mới: gọi `GET /promotions?hotelId=<id>`.

### 1.4 Phát mã cho khách cũ (màn của chủ khách sạn)

`POST /promotions/:id/vouchers` nhận thêm cách chọn khách thứ hai:

```json
{ "audience": "PAST_GUESTS", "stayedSince": "2026-06-01" }
```

- Backend tự chọn khách **đã hoàn tất kỳ ở** tại khách sạn của chương trình (từ `stayedSince` nếu có) và **chưa có mã** của chương trình này. Chủ khách sạn **không thấy danh sách khách**.
- Trả về danh sách mã vừa phát. Mảng rỗng nghĩa là mọi khách cũ đều đã có mã.
- Gửi **một trong hai**: `customerIds` hoặc `audience`, không gửi cả hai. `stayedSince` chỉ đi với `audience`.
- Như trước, phát mã xong thì chương trình chuyển sang **chỉ dùng bằng mã**, không còn tự áp dụng, nên biến mất khỏi `GET /promotions`.

---

## 2. Blog

### 2.1 Bài nào lên blog

Chỉ bài loại **BLOG** đã được **chủ khách sạn duyệt** và được bấm **"Đăng lên blog StayReco"**, của khách sạn đang bán. Không cần đăng Facebook.

- API mới cho nhân viên: `POST /marketing-content/:id/publish-blog`. Nút đã có sẵn ở trang chi tiết bài của nhân viên (`/staff/marketing/content/[id]`, khối "Blog StayReco").
- `MarketingContent` có thêm `blogPublishedAt` và `slug`.
- Khách sạn bị tạm ngưng thì bài của nó ẩn khỏi blog.

### 2.2 `GET /blog/posts` (công khai)

| Query | Ý nghĩa |
|---|---|
| `search` | Tìm trong tiêu đề, nội dung, tên khách sạn |
| `city` | Thành phố |
| `hotelId` | Bài của một khách sạn |
| `page`, `pageSize` | `pageSize` tối đa 50 |

Mỗi phần tử: type `BlogPostSummary`, đúng như yêu cầu: `id, slug, title, excerpt, coverImageUrl, publishedAt, readingMinutes, hotel { id, name, city, starRating, coverImageUrl }`. Mới nhất trước.

`meta` có thêm `cities: { city, count }[]` để dựng tab. Danh sách này đếm **không tính `city`**, nên bấm tab nào thì các tab khác vẫn còn.

### 2.3 `GET /blog/posts/:slug` (công khai)

- Nhận **slug hoặc id**.
- Bài không đủ điều kiện trả `404` với `code: "CONTENT_NOT_FOUND"`.
- Type `BlogPost` = `BlogPostSummary` cộng thêm:
  - `body`: toàn văn.
  - `authorName`: `null` khi chủ khách sạn viết; khi đó ghi "Đội ngũ <tên khách sạn>".
  - `hotel.rating`, `hotel.reviewCount`, `hotel.fromPricePerNight`: giá phòng thấp nhất một đêm, để làm thẻ "Đặt phòng" cuối bài.
  - `related`: tối đa 3 bài cùng thành phố.

**Hiển thị `body`:** chữ thường, **các đoạn cách nhau bằng một dòng trống** (`\n\n`), không có markdown. Tách đoạn theo `\n\n` và render mỗi đoạn một `<p>`, hoặc dùng `whitespace-pre-line`.

### 2.4 Không có trong response công khai

`status`, lý do từ chối, người viết (id), khoá file ảnh, lịch đăng, id bài trên Facebook, số liệu tương tác, ngân sách AI, thông tin trang mạng xã hội.

---

## 2b. Điểm đến: `GET /destinations` (công khai)

Các thành phố có khách sạn **đang bán** (`ACTIVE`, đối tác đã duyệt và không bị tạm ngưng, có ít nhất một loại phòng đang mở bán), nhiều khách sạn nhất trước.

| Query | Ý nghĩa |
|---|---|
| `limit` | Mặc định 8, tối đa 20 |

Trả về **mảng** (không phân trang), type `Destination`:

```ts
{
  city: string;                      // đúng chuỗi GET /hotels?destination= nhận
  hotelCount: number;
  coverImageUrl: string | null;      // ảnh bìa của khách sạn điểm cao nhất (rồi nhiều đánh giá nhất)
  fromPricePerNight: number | null;  // giá phòng thấp nhất một đêm trong thành phố
}
```

- Không trả id hay chủ khách sạn.
- **`hotelCount` đếm mọi khách sạn đang bán, không theo ngày.** Kết quả `GET /hotels?destination=<city>&checkIn=…` có thể **ít hơn**, vì tìm kiếm chỉ hiện nơi còn phòng trống cho ngày đó. Ngược lại, tìm kiếm cũng khớp tên và địa chỉ khách sạn, nên đôi khi ra thêm khách sạn ở thành phố khác có tên chứa chữ đó. Ghi trên thẻ "N chỗ nghỉ" là đúng.
- Với dữ liệu seed hiện tại (có `db:seed:reco`), API ra khoảng 10 thành phố: Đà Nẵng, Hà Nội, Hội An, TP. Hồ Chí Minh, Phú Quốc, Nha Trang, Huế, Vũng Tàu…

---

## 3. Việc FE cần làm

### Khuyến mãi
- [ ] `/promotions`: thêm mục **"Khuyến mãi đang diễn ra"** từ `GET /promotions`, có tab hoặc ô chọn thành phố, mặc định sắp hết hạn trước, mỗi thẻ dẫn tới trang khách sạn (chương trình toàn sàn thì dẫn tới trang tìm kiếm).
- [ ] Thẻ khách sạn ở **tìm kiếm** và **trang chủ**: giá gạch `fromTotalBeforeDiscount`, giá `fromTotal`, nhãn giảm giá từ `bestPromotion`.
- [ ] Bộ lọc **"Đang giảm giá"** ở trang tìm kiếm: `hasPromotion=true`.
- [ ] **Trang khách sạn**: khối "Ưu đãi đang áp dụng" từ `GET /promotions?hotelId=`.
- [ ] (Đối tác) Màn **phát mã cho khách cũ**: nút gửi `{ audience: "PAST_GUESTS" }`, tuỳ chọn ngày `stayedSince`; báo "Đã gửi N mã" hoặc "Mọi khách cũ đều đã có mã" khi mảng rỗng.

### Điểm đến
- [ ] **Trang chủ**, mục "Điểm đến nổi bật": thay 4 thành phố cứng bằng `GET /destinations?limit=4`. Mỗi thẻ: ảnh, tên thành phố, "N chỗ nghỉ", "từ X / đêm", dẫn tới `/search?destination=<city>`. `coverImageUrl` null thì dùng ảnh mặc định.
- [ ] (Tuỳ chọn) Ô "Điểm đến" ở thanh tìm kiếm: gợi ý thành phố từ API này.

### Blog
- [ ] `/blog`: thay 8 bài viết cứng bằng `GET /blog/posts`: ô tìm kiếm, tab thành phố từ `meta.cities`, phân trang, bài mới nhất làm bài nổi bật.
- [ ] `/blog/[slug]`: thay nội dung cứng bằng `GET /blog/posts/:slug`: ảnh bìa, tiêu đề, tác giả (hoặc "Đội ngũ <khách sạn>"), ngày đăng, thời gian đọc, toàn văn theo đoạn, thẻ khách sạn có giá và nút "Đặt phòng", 3 bài liên quan. Trả 404 thì hiện trang không tìm thấy.
- [ ] (Tuỳ chọn) **Trang khách sạn**: khối "Bài viết về khách sạn" từ `GET /blog/posts?hotelId=`.
- [ ] **Trang chủ**: mục blog lấy 3 bài mới nhất (`pageSize=3`).
- [ ] Ảnh Cloudinary (`res.cloudinary.com`) đã nằm trong `remotePatterns` hiện tại (`hostname: '**'`), không cần sửa cấu hình `next/image`.

---

## 4. Tự kiểm tra

- Chưa đăng nhập vẫn mở được `/blog`, `/blog/<slug>`, mục khuyến mãi ở `/promotions`.
- `/blog` có 8 bài, 3 tab: Đà Nẵng (3), Hà Nội (3), TP. Hồ Chí Minh (2).
- Tạo một chương trình giảm 15% ở Hồ Gươm, tìm "Hà Nội" có ngày: thẻ Hồ Gươm hiện giá gạch và giá giảm. Vào đặt phòng thì tổng tiền ở bước thanh toán **đúng bằng** giá trên thẻ.
- Tắt chương trình đó: thẻ trở lại giá thường, mục "Khuyến mãi đang diễn ra" không còn chương trình.
