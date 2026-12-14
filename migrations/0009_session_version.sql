-- 08/12: đăng xuất thật sự. Mỗi tài khoản có số phiên bản; đăng xuất tăng số này lên 1 nên mọi cookie cũ của tài khoản đó hết hiệu lực.
ALTER TABLE admins ADD COLUMN token_ver INTEGER NOT NULL DEFAULT 0;
