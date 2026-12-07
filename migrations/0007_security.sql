-- 07/12: bảo mật. Đếm số lần thử (đăng nhập sai, gửi form) theo IP / tài khoản để chặn dò mật khẩu và spam.
CREATE TABLE IF NOT EXISTS rate_limits (
  k        TEXT PRIMARY KEY,
  n        INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
