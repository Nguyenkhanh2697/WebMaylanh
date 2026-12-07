// Phiên đăng nhập quản trị (07/12): cookie ký bằng SESSION_SECRET, giá trị = tên đăng nhập | thời điểm đăng nhập | 16 ký tự đầu mã băm mật khẩu.
// Máy chủ kiểm tra hạn 7 ngày và dấu vân tay mật khẩu ở middleware trong src/routes/admin.tsx.
import type { Context } from 'hono'
import { setSignedCookie } from 'hono/cookie'
import type { AppEnv } from './types'

export const COOKIE = 'mlot_admin'
export const SESSION_DAYS = 7

export async function startSession(c: Context<AppEnv>, username: string, passHash: string) {
  await setSignedCookie(c, COOKIE, `${username}|${Math.floor(Date.now() / 1000)}|${passHash.slice(0, 16)}`, c.env.SESSION_SECRET, {
    httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/admin', maxAge: 60 * 60 * 24 * SESSION_DAYS,
  })
}
