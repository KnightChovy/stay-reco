# Yêu cầu BE: API gợi ý cho ô "Điểm đến"

Người gửi: FE (customer). Phạm vi: `backend/src/modules/stays`, `packages/shared`. Không cần bảng mới.

---

## Hiện trạng

Ô "Điểm đến" của thanh tìm kiếm (`StaySearchBar` → `DestinationCombobox`) đã có dropdown giống Traveloka, chỉ dùng API sẵn có:

| Phần | Lấy từ | Hạn chế |
|---|---|---|
| Điểm đến phổ biến, thành phố khớp chữ gõ | `GET /destinations?limit=20`, FE lọc bằng `placeKey` | Chỉ thấy 20 thành phố nhiều khách sạn nhất; thành phố thứ 21 trở đi không gợi ý được. |
| Khách sạn khớp tên/thành phố | `GET /hotels?destination=<chữ gõ>&checkIn&checkOut&guests&rooms&pageSize=30`, FE lọc và xếp hạng | Chỉ ra khách sạn **còn phòng** ngày đang chọn; khách sạn hết phòng không hiện dù khớp tên. Mỗi lần gõ là một lượt tính giá cả trang tìm kiếm (nặng). Chỉ xét 30 kết quả đầu. |

## Đề nghị

```
GET /destinations/suggest?q=&limit=
```

- `@Public()`. `q` 1–100 ký tự (trim), `limit` 1–10, mặc định 5 cho mỗi danh sách.
- Chỉ khách sạn đang bán (`bookableHotel` và có loại phòng `sellableRoomType`), không phụ thuộc ngày.
- So khớp `unaccent(city) ILIKE` / `unaccent(name) ILIKE` như `matchDestination` (không xét địa chỉ).

Trả về:

```ts
{
  cities: { city: string; hotelCount: number }[];
  hotels: { id: string; name: string; city: string; address: string; starRating: number | null; coverImageUrl: string | null }[];
}
```

Thứ tự (FE đang làm y như vậy trong `src/features/stays/lib/destination-match.ts`, BE có thể dùng lại `placeKey`):

- Thành phố: khớp đầu tên → khớp đầu một từ → khớp giữa từ; cùng mức thì nhiều khách sạn trước.
- Khách sạn: tên khớp đầu → tên khớp đầu một từ → khách sạn ở thành phố khớp → tên khớp giữa từ ("Holiday" với "da"); cùng mức thì nhiều sao trước, rồi theo tên.

Thêm `destinationSuggestQuerySchema` và `destinationSuggestionsResponseSchema` vào `packages/shared`, test e2e trong `backend/test/stays.e2e-spec.ts`, ghi vào `docs/api/customer.md`. Khi có API, FE chỉ cần đổi `useHotelSuggestions` sang gọi endpoint này.
