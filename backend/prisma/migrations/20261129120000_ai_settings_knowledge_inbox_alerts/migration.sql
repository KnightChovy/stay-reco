-- System AI settings (UC81), the embedding pipeline (3.4.5), staff taking over assistant chats (3.8.1) and hotel alerts (3.8.4-3.8.5).
-- CreateEnum
CREATE TYPE "alert_type" AS ENUM ('BOOKING_BURST', 'PAYMENT_FAILURES', 'LOW_RATING', 'NEGATIVE_BALANCE');

-- CreateEnum
CREATE TYPE "alert_severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "alert_status" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');

-- DropForeignKey
ALTER TABLE "content_embedding" DROP CONSTRAINT "content_embedding_knowledge_article_id_fkey";

-- AlterTable
ALTER TABLE "content_embedding" ADD COLUMN     "hotel_id" UUID,
ADD COLUMN     "room_type_id" UUID,
ADD COLUMN     "source_type" VARCHAR(20) NOT NULL DEFAULT 'ARTICLE',
ADD COLUMN     "source_updated_at" TIMESTAMPTZ(6),
ADD COLUMN     "title" VARCHAR(255);

-- AlterTable
ALTER TABLE "conversation" ADD COLUMN     "handled_by_id" UUID,
ADD COLUMN     "handoff_reason" VARCHAR(500),
ADD COLUMN     "handoff_requested_at" TIMESTAMPTZ(6),
ADD COLUMN     "taken_over_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "hotel" ADD COLUMN     "alert_rating_threshold" DECIMAL(2,1) NOT NULL DEFAULT 3.0;

-- CreateTable
CREATE TABLE "hotel_alert" (
    "alert_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "hotel_id" UUID NOT NULL,
    "type" "alert_type" NOT NULL,
    "severity" "alert_severity" NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "evidence" JSONB NOT NULL,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "status" "alert_status" NOT NULL DEFAULT 'OPEN',
    "taken_by_id" UUID,
    "taken_at" TIMESTAMPTZ(6),
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "resolution_note" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hotel_alert_pkey" PRIMARY KEY ("alert_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hotel_alert_dedupe_key_key" ON "hotel_alert"("dedupe_key");

-- CreateIndex
CREATE INDEX "hotel_alert_hotel_id_status_created_at_idx" ON "hotel_alert"("hotel_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "content_embedding_source_type_knowledge_article_id_idx" ON "content_embedding"("source_type", "knowledge_article_id");

-- CreateIndex
CREATE INDEX "content_embedding_hotel_id_idx" ON "content_embedding"("hotel_id");

-- CreateIndex
CREATE INDEX "content_embedding_room_type_id_idx" ON "content_embedding"("room_type_id");

-- CreateIndex
CREATE INDEX "conversation_hotel_id_updated_at_idx" ON "conversation"("hotel_id", "updated_at");

-- AddForeignKey
ALTER TABLE "content_embedding" ADD CONSTRAINT "content_embedding_knowledge_article_id_fkey" FOREIGN KEY ("knowledge_article_id") REFERENCES "knowledge_article"("knowledge_article_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_embedding" ADD CONSTRAINT "content_embedding_hotel_id_fkey" FOREIGN KEY ("hotel_id") REFERENCES "hotel"("hotel_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_embedding" ADD CONSTRAINT "content_embedding_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_type"("room_type_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_handled_by_id_fkey" FOREIGN KEY ("handled_by_id") REFERENCES "user_account"("user_account_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_alert" ADD CONSTRAINT "hotel_alert_hotel_id_fkey" FOREIGN KEY ("hotel_id") REFERENCES "hotel"("hotel_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_alert" ADD CONSTRAINT "hotel_alert_taken_by_id_fkey" FOREIGN KEY ("taken_by_id") REFERENCES "user_account"("user_account_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_alert" ADD CONSTRAINT "hotel_alert_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "user_account"("user_account_id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Nearest chunks by cosine distance (3.4.5); rows without a vector are skipped by the planner's filter.
CREATE INDEX "content_embedding_embedding_hnsw" ON "content_embedding" USING hnsw ("embedding" vector_cosine_ops);

-- One platform setting per key (UC81): the brand-voice rows of a partner keep their own keys.
CREATE UNIQUE INDEX "ai_config_platform_key" ON "ai_config"("config_key") WHERE "hotel_partner_id" IS NULL;

-- The knowledge the assistant answers policy questions from (3.4.5). Written from docs/money-rules.md; the admin edits
-- them on /admin/ai-settings and the index follows.
INSERT INTO "knowledge_category" ("knowledge_category_id", "name", "description", "sort_order") VALUES
  ('6b1f0c2e-1a00-4c00-9a00-000000000001', 'Đặt phòng & thanh toán', 'Giữ phòng, chuyển khoản, ví', 1),
  ('6b1f0c2e-1a00-4c00-9a00-000000000002', 'Huỷ phòng & hoàn tiền', 'Chính sách huỷ, phí, hoàn tiền', 2),
  ('6b1f0c2e-1a00-4c00-9a00-000000000003', 'StayMiles & ưu đãi', 'Điểm thưởng, hạng, voucher', 3),
  ('6b1f0c2e-1a00-4c00-9a00-000000000004', 'Lưu trú & hỗ trợ', 'Nhận, trả phòng, đánh giá, khiếu nại', 4);

INSERT INTO "knowledge_article" ("knowledge_category_id", "title", "content", "is_published", "updated_at") VALUES
  ('6b1f0c2e-1a00-4c00-9a00-000000000001', 'Giữ phòng và thanh toán bằng chuyển khoản',
   E'Khi bạn xác nhận đặt phòng, StayReco giữ phòng cho bạn trong 15 phút để thanh toán. Hết 15 phút mà chưa thanh toán thì phòng được trả lại và đơn hết hạn; bạn có thể đặt lại.\n\nThanh toán bằng chuyển khoản qua mã VietQR hiện trên trang thanh toán: chuyển đúng số tiền và ghi nội dung là mã đặt phòng dạng SR-YYMMDD-XXXX. Hệ thống tự xác nhận khi nhận được tiền khớp mã và số tiền, rồi gửi email xác nhận kèm voucher có mã QR để xuất trình ở quầy lễ tân.\n\nChuyển sai số tiền hoặc thiếu mã đặt phòng thì đơn không được xác nhận tự động; bộ phận hỗ trợ sẽ kiểm tra. Tiền đến sau khi đơn đã hết hạn sẽ được hoàn lại cho bạn.\n\nGiá hiển thị là giá cuối cùng, đã gồm VAT và phí dịch vụ, trả một lần khi đặt và không thay đổi sau đó.', true, now()),
  ('6b1f0c2e-1a00-4c00-9a00-000000000001', 'Ví StayReco',
   E'Ví StayReco giữ tiền được hoàn cho bạn (huỷ phòng, khiếu nại được chấp nhận). Bạn có thể dùng số dư ví để trả cả một đơn đặt phòng bằng nút "Thanh toán bằng ví" khi số dư đủ.\n\nRút tiền từ ví về tài khoản ngân hàng chưa được hỗ trợ. Lịch sử giao dịch của ví xem ở mục Ví trong tài khoản.', true, now()),
  ('6b1f0c2e-1a00-4c00-9a00-000000000002', 'Chính sách huỷ phòng',
   E'Mỗi khách sạn có chính sách huỷ riêng, được ghi cố định vào đơn lúc bạn đặt; khách sạn đổi chính sách sau đó cũng không ảnh hưởng đơn của bạn.\n\nTrong thời hạn huỷ miễn phí (ví dụ "Huỷ miễn phí trước 14:00 ngày 18/11") bạn được hoàn toàn bộ. Sau thời hạn đó, khách sạn thu phí huỷ là một tỉ lệ phần trăm số tiền đã trả; "Không hoàn tiền" nghĩa là phí huỷ 100%. Nếu khách sạn chưa đặt chính sách, mặc định là huỷ miễn phí tới giờ nhận phòng của ngày hôm trước ngày nhận phòng, sau đó phí 100%.\n\nChỉ huỷ được đơn đã xác nhận và trước khi nhận phòng; bạn cần nêu lý do. Muốn đổi ngày, loại phòng hay số khách thì huỷ theo chính sách rồi đặt lại. Đổi tên khách, số điện thoại, giờ đến hay yêu cầu đặc biệt thì gửi yêu cầu đổi thông tin, không cần huỷ.', true, now()),
  ('6b1f0c2e-1a00-4c00-9a00-000000000002', 'Hoàn tiền khi huỷ phòng',
   E'Số tiền hoàn = số tiền đã trả − phí huỷ − phần đã hoàn trước đó, không bao giờ lớn hơn số đã trả. Dịch vụ đi kèm đã trả trước được hoàn đủ.\n\nPhí và số tiền hoàn được chốt ngay lúc bạn bấm huỷ. Nếu số tiền hoàn bằng 0 thì đơn huỷ ngay. Nếu có tiền hoàn, yêu cầu được nhân viên khách sạn kiểm tra và chủ khách sạn duyệt; trong lúc chờ, phòng vẫn được giữ cho bạn. Yêu cầu gửi trước giờ nhận phòng mà tới giờ đó chưa được duyệt thì hệ thống tự duyệt.\n\nTiền hoàn về ví StayReco của bạn. Khách sạn chỉ được từ chối khi yêu cầu trùng lặp hoặc có dấu hiệu gian lận, và phải nêu lý do.', true, now()),
  ('6b1f0c2e-1a00-4c00-9a00-000000000003', 'Điểm StayMiles và hạng thành viên',
   E'Bạn được cộng 1 điểm StayMiles cho mỗi 1.000 đ thực trả của kỳ ở, khi trả phòng. Phần tiền được hoàn lại không được tính điểm; nếu đơn đã ở xong rồi mới được hoàn tiền, StayReco thu lại phần điểm tương ứng.\n\nKhi đặt phòng, 1 điểm có giá trị 100 đ. Một số khách sạn giới hạn tỉ lệ được trả bằng điểm hoặc không nhận điểm.\n\nHạng thành viên theo tổng điểm tích luỹ: Thành viên từ 0, Bạc từ 10.000, Vàng từ 30.000, Bạch kim từ 100.000 điểm. Tiêu điểm không làm giảm hạng.', true, now()),
  ('6b1f0c2e-1a00-4c00-9a00-000000000003', 'Mã giảm giá và khuyến mãi',
   E'Mỗi đơn chỉ áp dụng một giảm giá: một chương trình khuyến mãi của khách sạn hoặc một mã voucher, hệ thống chọn cách có lợi hơn cho bạn. Điểm StayMiles được trừ thêm sau giảm giá.\n\nKhách hàng mới hoàn thành phần chọn sở thích khi đăng ký nhận một voucher chào mừng 5%, giảm tối đa 200.000 đ cho đơn từ 500.000 đ, dùng trong 30 ngày.\n\nDịch vụ đi kèm (đưa đón, bữa sáng…) không được giảm giá.', true, now()),
  ('6b1f0c2e-1a00-4c00-9a00-000000000004', 'Nhận phòng, trả phòng và không đến',
   E'Mang voucher có mã QR (trong email xác nhận hoặc trang đơn đặt) tới quầy lễ tân để nhận phòng; nhân viên sẽ xếp phòng cụ thể khi bạn tới. Giờ nhận và trả phòng theo từng khách sạn.\n\nTrả phòng muộn có thể bị tính phí theo chính sách của khách sạn, trả tại quầy. Trả phòng sớm không được hoàn tiền các đêm còn lại.\n\nNếu bạn không tới, khách sạn được ghi đơn là "không đến" từ ngày hôm sau ngày nhận phòng và giữ tiền của đơn. Nếu bạn đã tới mà vẫn bị ghi không đến, hãy báo sự cố trong trang đơn đặt.', true, now()),
  ('6b1f0c2e-1a00-4c00-9a00-000000000004', 'Báo sự cố, khiếu nại và đánh giá',
   E'Gặp sự cố với khách sạn (tới nơi không có phòng, bị ghi không đến dù đã tới, bị từ chối hoàn tiền không đúng) thì mở đơn đặt và chọn "Báo sự cố", trong vòng 7 ngày sau ngày trả phòng. Hãy kèm ảnh hoặc tệp làm bằng chứng. Khách sạn có 48 giờ để giải trình; StayReco phân xử trong 5 ngày làm việc và tiền của đơn được giữ lại tới khi có kết quả. Nếu bạn đúng, tiền hoàn về ví StayReco.\n\nSau khi trả phòng, bạn có 30 ngày để viết đánh giá, chấm điểm theo từng tiêu chí và đăng tối đa 5 ảnh.', true, now());
