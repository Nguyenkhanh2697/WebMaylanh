-- Theo dõi xử lý đơn hàng và yêu cầu báo giá (trang quản trị > Đơn hàng, Yêu cầu báo giá)
-- - Đơn hàng thêm bước "Đang giao" (giá trị lưu: Chờ thanh toán / Đã thanh toán / Đang giao / Đã giao / Huỷ)
-- - Yêu cầu báo giá có nhiều bước thay cho cột handled 0/1 (handled vẫn giữ, tự cập nhật theo status)
-- - Ghi chú nội bộ của cửa hàng (khách không thấy) và lịch sử: ai đổi, lúc nào, từ trạng thái nào sang trạng thái nào

ALTER TABLE orders ADD COLUMN staff_note TEXT;
ALTER TABLE orders ADD COLUMN updated_at TEXT;

-- Mới / Đang tư vấn / Đã báo giá / Đã chốt / Không chốt
ALTER TABLE quote_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'Mới';
ALTER TABLE quote_requests ADD COLUMN staff_note TEXT;
ALTER TABLE quote_requests ADD COLUMN updated_at TEXT;
UPDATE quote_requests SET status = 'Đã báo giá' WHERE handled = 1;

CREATE TABLE IF NOT EXISTS activity_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL,              -- 'order' | 'quote'
  ref_id      INTEGER NOT NULL,           -- orders.id hoặc quote_requests.id
  from_status TEXT,
  to_status   TEXT,                       -- NULL = chỉ thêm ghi chú
  note        TEXT,
  actor       TEXT,                       -- tên đăng nhập quản trị
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_log_ref ON activity_log(kind, ref_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_quotes_status ON quote_requests(status);
