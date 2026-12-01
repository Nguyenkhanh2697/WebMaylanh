-- Làm lại chỉ mục tìm kiếm (giống nút trong trang quản trị, xem rebuildSearchIndex trong src/lib/search.ts). Chạy sau khi nạp dữ liệu.
-- Đổi "đ" thành "d" khi lưu vì FTS5 không tự đổi; cột brand có thêm danh mục.
DELETE FROM products_fts;
INSERT INTO products_fts (rowid, sku, name, codes, brand, vehicles)
SELECT p.id, replace(replace(p.sku, 'đ', 'd'), 'Đ', 'D'), replace(replace(p.name, 'đ', 'd'), 'Đ', 'D'),
       COALESCE(p.oem_codes, '') || ' ' || COALESCE(p.equiv_codes, '') || ' ' ||
         upper(replace(replace(replace(COALESCE(p.sku,'') || ' ' || COALESCE(p.oem_codes, '') || ' ' || COALESCE(p.equiv_codes, ''), '-', ''), '.', ''), '/', '')),
       replace(replace(COALESCE(p.brand, '') || ' ' || COALESCE(p.origin, '') || ' ' || p.category, 'đ', 'd'), 'Đ', 'D'),
       replace(replace(COALESCE((SELECT group_concat(DISTINCT f.make || ' ' || f.model || ' ' || replace(replace(replace(f.model, '-', ''), ' ', ''), '.', '')) FROM fitments f
                 WHERE f.group_key = COALESCE(p.vehicle_group, p.sku)), ''), 'đ', 'd'), 'Đ', 'D')
FROM products p;
