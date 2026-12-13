-- 13/12: thông tin cửa hàng sửa trong quản trị (/admin/thong-tin): hotline, Zalo, email, địa chỉ, link mạng xã hội.
-- Có dòng ở đây thì dùng giá trị này, chưa có thì dùng giá trị mặc định trong wrangler.jsonc.
CREATE TABLE IF NOT EXISTS settings (
  k          TEXT PRIMARY KEY,
  v          TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
