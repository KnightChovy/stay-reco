# Plan: Sở thích du lịch và gợi ý

Ngày lập: 02/12/2026.

**Trạng thái (03/12/2026):**
- Web (trang Sở thích, popup): xong, commit "rework travel preferences and onboarding around three required answers".
- Backend và recommender: xong Bước 1, Bước 2 (trừ API đếm riêng, web vẫn đếm qua `GET /me/onboarding/hotels`, tối đa 12) và Bước 3 (phía server). C1–C5 làm theo đề xuất.
- Còn lại: mobile (Bước 5) và báo cáo SRS LaTeX.

## 1. Vấn đề hiện tại

1. **Gợi ý sai phong cách.** Chọn "Nghỉ dưỡng" + "dưới 350.000 ₫" thì danh sách ra toàn homestay "Cà phê & chụp ảnh". Không resort nào rẻ như vậy (rẻ nhất 1.150.000 ₫), và hệ thống xếp **ngân sách trước phong cách**, nên homestay rẻ chiếm hết đầu danh sách.
2. **Chọn nửa vời.** Popup chỉ cần 3 lựa chọn bất kỳ (ví dụ ngân sách + 2 tiện ích, không có phong cách hay điểm đến). Trang Sở thích còn không có ràng buộc nào. Thiếu thông tin nên gợi ý dễ lệch.
3. **Popup và trang Sở thích khác nhau.** Popup có Tầm nhìn và tick khách sạn, trang Sở thích không có, nên chọn rồi không xem lại hay sửa được (dù vẫn ảnh hưởng gợi ý). Điểm đến ở popup chọn từ danh sách, ở trang Sở thích lại gõ tay (gõ sai vẫn lưu).
4. **Ngân sách không khớp giá thật.** Mức cao nhất là 350.000 ₫, trong khi nhiều khách sạn trên 1 triệu.
5. **Lỗi nhỏ:**
   - Gõ thành phố mà quên bấm "Thêm" thì bị mất.
   - Rời trang khi chưa lưu thì không được hỏi.
   - Ngân sách đã lưu nhưng không trùng nút nào thì không nút nào sáng.
   - Người chỉ tick khách sạn bị ghi "Bạn chưa chọn gì".
   - Câu "dựa trên những gì bạn chọn **khi đăng ký**" sai với người sửa sở thích sau này.

## 2. Đã chốt

| # | Quyết định |
|---|---|
| Q1 | **Một là chọn đủ, hai là bỏ qua hết.** Không có trạng thái ở giữa, áp dụng cho cả popup lẫn trang Sở thích, và backend cũng chặn. |
| Q2 | **Không có** nút "Đâu cũng được" hay "Gì cũng được". |
| Q3 | Ba câu bắt buộc: **Điểm đến** (≥1), **Phong cách** (≥1), **Khoảng giá**. |
| Q4 | Ngân sách là **khoảng giá (từ – đến)**, chọn bằng thanh kéo 2 đầu cộng 2 ô nhập số. Hai đầu thanh lấy từ giá rẻ nhất và đắt nhất trong hệ thống. |
| Q5 | Thứ tự gợi ý: **phong cách → thành phố → trong khoảng giá**. Phong cách là thứ không bỏ qua, còn giá thì lệch được. |
| Q6 | Khách sạn ngoài khoảng giá vẫn hiện nhưng xếp sau, **nơi gần khoảng giá nhất lên trước**. |
| Q7 | Khi chọn, hiện số khách sạn khớp **cả phong cách, thành phố và giá**. Ra 0 thì cảnh báo, kèm nút "Nới khoảng giá tới X" và "Đổi phong cách". |
| Q8 | Popup và trang Sở thích dùng **chung bộ câu hỏi**. Popup có thêm bước thông tin cá nhân và voucher. |

## 3. Cần chốt thêm

| # | Câu hỏi | Đề xuất |
|---|---|---|
| C1 | Khi ra 0 khách sạn: vẫn cho lưu (kèm cảnh báo) hay chặn? | Cho lưu. Chặn dễ làm người dùng bực rồi bấm "Bỏ qua". |
| C2 | Khách sạn **rẻ hơn** mức tối thiểu có xếp sau không? | Có. Người chọn mức tối thiểu cao thường muốn ở chỗ xịn. |
| C3 | Giữ độ lệch 20% không (đặt tối đa 1 triệu, khách sạn 1,05 triệu vẫn tính là vừa)? | Giữ. |
| C4 | Tiện ích, Tầm nhìn, Khách sạn yêu thích: bắt buộc hay tuỳ chọn? | Tuỳ chọn. Ba câu chính đã đủ để gợi ý đúng. |
| C5 | Tài khoản cũ đang có sở thích thiếu: chỉ nhắc hay bắt hoàn thiện? | Chỉ nhắc ("Hoàn thiện sở thích để gợi ý chính xác hơn"), không xoá dữ liệu. |
| C6 | Có làm bản mobile trong đợt này không? | Cần nhóm chốt. |

## 4. Bộ câu hỏi chung

| Câu | Bắt buộc | Cách chọn |
|---|---|---|
| Điểm đến | ✅ | Chọn từ danh sách thành phố có khách sạn, tối đa 5. Bỏ ô gõ tay. |
| Phong cách | ✅ | Chọn ít nhất 1 trong 6 phong cách hiện có. |
| Khoảng giá | ✅ | Thanh kéo 2 đầu cộng ô nhập số, kèm số khách sạn khớp. Có thể thêm mốc nhanh "Bình dân / Tầm trung / Cao cấp". |
| Tiện ích | Tuỳ C4 | Như hiện nay. |
| Tầm nhìn | Tuỳ C4 | Thêm vào trang Sở thích. |
| Khách sạn yêu thích | Tuỳ C4 | Thêm vào trang Sở thích: xem, bỏ bớt, chọn thêm từ gợi ý hợp với các câu trả lời. |

## 5. Các bước làm

### Bước 1: Sửa thứ tự gợi ý (làm trước, sửa ngay lỗi trong ảnh)
- `recommender/reco_pipeline.py` (`recommend`): đổi thứ tự cho người chưa có chuyến đi thành phong cách → thành phố → ngân sách. Nơi ngoài khoảng giá xếp theo độ xa khoảng giá.
- `backend/src/modules/recommendations/preference-ranking.ts`: đổi y hệt để khớp với mô hình. Cho đọc thêm `likedHotels`.
- Cảnh báo trên trang gợi ý (`RecommendationProfileCard.tsx`): đổi câu thành "Danh sách vẫn ưu tiên khách sạn đúng gu, nơi gần khoảng giá nhất lên trước". Bỏ nút "Xem khách sạn đúng gu" vì thừa.
- Test: thêm test cho đúng trường hợp resort vượt ngân sách và homestay trong ngân sách.
- Có sẵn bản patch từ lần sửa trước (thứ tự mới + các lỗi nhỏ ở mục 1.5), có thể dùng lại.

### Bước 2: Khoảng giá
- Lưu trữ: giữ key `budgetPerNight` làm **giá tối đa** để mô hình Python, trợ lý AI và dữ liệu demo cũ vẫn chạy. Thêm key mới `budgetMin`.
- API mới:
  - Lấy giá rẻ nhất và đắt nhất trong hệ thống (làm 2 đầu thanh kéo).
  - Đếm số khách sạn khớp điểm đến + phong cách + khoảng giá, kèm giá rẻ nhất của phong cách đó (cho cảnh báo).
- Xếp hạng (mô hình và backend): đọc thêm `budgetMin`.
- Cảnh báo `budgetConflict`: tính theo khoảng giá.

### Bước 3: Luật "đủ hoặc không"
- `packages/shared/src/schemas/onboarding.ts`: bỏ luật `minPicks` (≥3 lựa chọn bất kỳ), thay bằng 3 câu bắt buộc.
- `POST /me/onboarding`: kiểm tra theo luật mới.
- `PUT /me/preferences`: khi request đụng tới các key chính thì sau khi gộp với dữ liệu cũ chỉ cho **đủ cả 3** hoặc **xoá hết**. Còn lại trả về `400 PREFERENCES_INCOMPLETE` kèm tên câu thiếu. Các key khác của endpoint này (ví dụ `beds`) không bị ảnh hưởng.
- Popup (`OnboardingDialog.tsx`): mỗi câu bắt buộc là một bước, chưa trả lời thì khoá "Tiếp tục". Giữ "Bỏ qua". Bỏ dòng đếm "đã chọn 2, cần thêm 1".
- E2E: lưu đủ, lưu thiếu bị từ chối, xoá hết.

### Bước 4: Làm lại trang Sở thích (`frontend/src/app/(actors)/account/preferences/page.tsx`)
- Câu thiếu thì báo "Chưa chọn" tại chỗ. Nút Lưu khoá và ghi rõ còn thiếu gì.
- Điểm đến chọn từ danh sách. Thêm Tầm nhìn và Khách sạn yêu thích.
- Lưu ý: danh sách thành phố và tầm nhìn hiện chỉ trả về khi chưa hoàn tất onboarding (`GET /me/onboarding` trả `options: null` sau khi `COMPLETED`), cần cho lấy được cả sau đó.
- Nút "Xoá hết sở thích" (có hỏi lại trước khi xoá).
- Hỏi trước khi rời trang nếu chưa lưu.
- Tài khoản cũ đang thiếu: hiện lời nhắc (theo C5).

### Bước 5: Mobile (theo C6)
- `mobile/src/app/onboarding.tsx` và `mobile/src/app/account/preferences.tsx`: làm y hệt web.

### Bước 6: Tài liệu
- `docs/api/onboarding.md`, `docs/api/assistant.md` (thứ tự xếp hạng, `budgetConflict`).
- `docs/design/onboarding-welcome-voucher.md` (quyết định W2: luật ≥3 lựa chọn).
- `recommender/README.md`, `frontend/AGENTS.md`, nhật ký `docs/phases/phase-5-ai-marketing.md`.
- **Báo cáo SRS LaTeX** (`docs/latex-report/chapters/03-srs.tex`, dòng 1333) đang ghi thứ tự cũ và luật cũ: người viết báo cáo tự sửa.

## 6. Kiểm tra khi xong

| Tình huống | Kết quả mong đợi |
|---|---|
| Nghỉ dưỡng + khoảng giá thấp, không resort nào khớp | Lúc chọn: cảnh báo kèm nút nới giá. Nếu vẫn lưu: danh sách ra resort trước, rẻ nhất lên đầu, có dòng giải thích. |
| Đà Lạt + giá thấp, Đà Lạt không có nơi nào khớp | Khách sạn ở Đà Lạt vẫn lên trước, không bị khách sạn rẻ ở thành phố khác chen lên. |
| Chọn phong cách và giá, chưa chọn điểm đến | Không lưu được, báo "Còn thiếu: Điểm đến". |
| Bấm "Bỏ qua" ở popup | Không lưu sở thích, gợi ý theo nhóm khách giống mình. |
| "Xoá hết sở thích" | Quay về trạng thái như bỏ qua. |
| Tài khoản cũ đang thiếu | Vẫn có gợi ý, có lời nhắc hoàn thiện. |
| Tick khách sạn ở popup | Xem và sửa được ở trang Sở thích. |
