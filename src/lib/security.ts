// Bảo mật (07/12): giới hạn số lần thử, kiểm tra nguồn gửi form, chính sách nội dung (CSP).
import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from './types'

const now = () => Math.floor(Date.now() / 1000)

export const clientIp = (c: { req: { header: (k: string) => string | undefined } }) => c.req.header('cf-connecting-ip') || 'local'

// Cộng 1 lần thử cho khoá k trong cửa sổ `windowSec` giây, trả về số lần đã thử trong cửa sổ hiện tại
export async function rateHit(db: D1Database, k: string, windowSec: number): Promise<number> {
  const t = now()
  // Thỉnh thoảng (2% lần gọi) dọn các bản ghi đã hết hạn trên 1 giờ, để bảng không phình mãi vì mỗi IP một dòng
  if (Math.random() < 0.02) await db.prepare('DELETE FROM rate_limits WHERE reset_at < ?').bind(t - 3600).run().catch(() => {})
  const r = await db.prepare(
    `INSERT INTO rate_limits (k, n, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(k) DO UPDATE SET n = CASE WHEN reset_at <= ?3 THEN 1 ELSE n + 1 END,
                                  reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
     RETURNING n`,
  ).bind(k, t + windowSec, t).first<{ n: number }>()
  return r?.n ?? 1
}

// Đã vượt giới hạn chưa (không cộng thêm). Trả về số phút còn bị khoá, 0 = chưa khoá
export async function lockedFor(db: D1Database, k: string, limit: number): Promise<number> {
  const r = await db.prepare('SELECT n, reset_at FROM rate_limits WHERE k = ? AND reset_at > ?').bind(k, now()).first<{ n: number; reset_at: number }>()
  return r && r.n >= limit ? Math.max(1, Math.ceil((r.reset_at - now()) / 60)) : 0
}

export async function rateClear(db: D1Database, ...keys: string[]) {
  await db.batch([
    ...keys.map((k) => db.prepare('DELETE FROM rate_limits WHERE k = ?').bind(k)),
    db.prepare('DELETE FROM rate_limits WHERE reset_at < ?').bind(now() - 86400),
  ])
}

// Chặn gửi form/lệnh từ trang web khác (CSRF): yêu cầu thay đổi dữ liệu phải đến từ chính tên miền này
export const sameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const host = new URL(c.req.url).host
    const src = c.req.header('origin') || c.req.header('referer')
    // Trình duyệt mới luôn gửi Sec-Fetch-Site: chỉ nhận "same-origin" (cùng tên miền) hoặc "none" (người dùng tự gõ).
    // "same-site" (tên miền anh em) và "cross-site" đều bị chặn. Trình duyệt cũ không gửi thì dựa vào Origin / Referer bên dưới.
    const sfs = c.req.header('sec-fetch-site')
    let ok = !sfs || sfs === 'same-origin' || sfs === 'none'
    if (src && src !== 'null') { try { ok = ok && new URL(src).host === host } catch { ok = false } }
    if (!ok) return c.text('Yêu cầu không hợp lệ (gửi từ trang khác).', 403)
  }
  await next()
}

// Chính sách nội dung: chỉ tải mã từ chính web + các dịch vụ đang dùng (Google Fonts, SheetJS tự phục vụ ở public/vendor)
// và đã chừa sẵn Google Analytics / Meta Pixel sẽ gắn sau. Thêm dịch vụ mới thì thêm tên miền vào đây.
// Script KHÔNG còn cho 'unsafe-inline': mọi mã JS nằm trong file ở public/. Gắn GA4 / Meta Pixel thì tải file .js,
// đừng dán đoạn <script> trực tiếp vào HTML (sẽ bị chặn), hoặc thêm nonce.
export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.googletagmanager.com https://connect.facebook.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.facebook.com",
  "frame-src 'self' https://www.google.com https://www.youtube.com https://www.facebook.com",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')
