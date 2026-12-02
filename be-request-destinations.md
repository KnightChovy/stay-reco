# Yêu cầu BE: API điểm đến cho trang chủ

Người gửi: FE (customer). Phạm vi: `backend/src/modules/hotels` (hoặc module `stays`), `packages/shared/src/responses`.
Không cần bảng mới.

---

## Hiện trạng

Mục "Điểm đến nổi bật" ở trang chủ (`frontend/src/app/page.tsx`) đang **viết cứng**:

| Đang cứng | Vấn đề |
|---|---|
| 4 thành phố: Hội An, Đà Lạt, Phú Quốc, Ninh Bình | Có thể không có khách sạn nào đang bán ở đó; bấm vào ra trang tìm kiếm rỗng. Trong khi Hà Nội, Đà Nẵng, TP.HCM có khách sạn thì lại không hiện. |
| Số chỗ nghỉ "240+", "310+", "180+", "95+" | Số bịa. FE đã tạm bỏ, thay bằng chữ "Xem khách sạn →". |
| Ảnh thành phố (link googleusercontent) | Ảnh mẫu, không gắn với dữ liệu. |

Không có API nào trả danh sách thành phố kèm số khách sạn đang bán. `GET /hotels` bắt buộc có ngày và chỉ trả theo một điểm đến, nên FE không tự đếm được.

---

## Đề nghị

```
GET /destinations
```

- `@Public()`: không cần đăng nhập.
- Gom các khách sạn **đang bán** (`ACTIVE`, đã duyệt, có ít nhất một loại phòng đang mở bán) theo `city`.
- Sắp xếp theo số khách sạn giảm dần.

Query:

| Tham số | Kiểu | Ý nghĩa |
|---|---|---|
| `limit` | number, tuỳ chọn | Mặc định 8, tối đa 20 |

Mỗi phần tử (`Destination`):

```ts
{
  city: string;               // đúng chuỗi mà GET /hotels?destination= nhận, để FE dẫn link tìm kiếm
  hotelCount: number;         // số khách sạn đang bán
  coverImageUrl: string | null;  // ảnh bìa của khách sạn điểm cao nhất (hoặc nhiều đánh giá nhất) ở thành phố đó
  fromPricePerNight: number | null;  // giá phòng thấp nhất một đêm trong thành phố, null nếu không tính được
}
```

Thêm `destinationResponseSchema` vào `packages/shared` để FE dùng chung type.

## Không trả ra ngoài

Không trả id khách sạn, thông tin chủ khách sạn, hay khách sạn đang chờ duyệt hoặc bị tạm ngưng.

## Kiểm tra

- Chưa đăng nhập gọi `GET /destinations` → 200.
- Dữ liệu seed hiện tại phải ra Hà Nội, Đà Nẵng, TP. Hồ Chí Minh với số khớp số khách sạn mà `GET /hotels?destination=<city>` trả.
- Tạm ngưng một khách sạn → `hotelCount` của thành phố đó giảm đi 1; thành phố không còn khách sạn nào thì biến mất.

---

## FE sẽ làm khi có API

- Trang chủ: thay 4 điểm đến cứng bằng `GET /destinations?limit=4`. Mỗi thẻ hiện ảnh, tên thành phố, "N chỗ nghỉ", "từ X / đêm", dẫn tới `/search?destination=<city>`.
- Ô "Điểm đến" ở thanh tìm kiếm (tuỳ chọn): gợi ý các thành phố từ API này.
