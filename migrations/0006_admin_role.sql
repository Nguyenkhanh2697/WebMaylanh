-- Quyền tài khoản quản trị (07/12): manager = Quản lý (toàn quyền, thêm/xoá tài khoản), staff = Nhân viên (trừ tài khoản),
-- sales = Bán hàng (chỉ Tổng quan, Đơn hàng, Yêu cầu báo giá). Tài khoản admin@ là Quản lý.
ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'staff';
UPDATE admins SET role = 'manager' WHERE lower(username) = 'admin@maylanhoto.com.vn';
