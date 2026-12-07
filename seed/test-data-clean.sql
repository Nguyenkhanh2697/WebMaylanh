-- Xoá sạch dữ liệu giả [TEST] (đơn hàng mã TEST.., báo giá tên bắt đầu [TEST]) và lịch sử đi kèm. Không đụng sản phẩm.
DELETE FROM activity_log WHERE (kind = 'order' AND ref_id IN (SELECT id FROM orders WHERE code LIKE 'TEST%'))
  OR (kind = 'quote' AND ref_id IN (SELECT id FROM quote_requests WHERE name LIKE '[TEST]%'));
DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE code LIKE 'TEST%');
DELETE FROM orders WHERE code LIKE 'TEST%';
DELETE FROM quote_requests WHERE name LIKE '[TEST]%';
