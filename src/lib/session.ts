// Phiên đăng nhập quản trị (07/12): cookie ký bằng SESSION_SECRET, giá trị = tên đăng nhập | thời điểm đăng nhập | 16 ký tự đầu mã băm mật khẩu | số phiên bản.
// Máy chủ kiểm tra hạn 7 ngày, dấu vân tay mật khẩu và số phiên bản (admins.token_ver, migration 0009) ở middleware trong src/routes/admin.tsx.
// Đăng xuất tăng token_ver nên cookie cũ (kể cả bị lấy trộm) hết hiệu lực ngay.
import type { Context } from 'hono'
import { setSignedCookie } from 'hono/cookie'
import type { AppEnv } from './types'

export const COOKIE = 'mlot_admin'
export const SESSION_DAYS = 7

export async function startSession(c: Context<AppEnv>, username: string, passHash: string, ver = 0) {
  await setSignedCookie(c, COOKIE, `${username}|${Math.floor(Date.now() / 1000)}|${passHash.slice(0, 16)}|${ver}`, c.env.SESSION_SECRET, {
    httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/admin', maxAge: 60 * 60 * 24 * SESSION_DAYS,
  })
}

// Đọc thông tin tài khoản. Chưa chạy migration 0009 thì coi như số phiên bản 0 để web vẫn chạy
export async function loadAdmin(db: D1Database, username: string) {
  type Row = { id: number; username: string; role: string; pass_hash: string; salt: string; token_ver: number }
  try {
    return await db.prepare('SELECT id, username, role, pass_hash, salt, token_ver FROM admins WHERE lower(username) = lower(?)').bind(username).first<Row>()
  } catch {
    const r = await db.prepare('SELECT id, username, role, pass_hash, salt FROM admins WHERE lower(username) = lower(?)').bind(username).first<Omit<Row, 'token_ver'>>()
    return r ? { ...r, token_ver: 0 } : null
  }
}

export async function revokeSessions(db: D1Database, username: string) {
  try { await db.prepare('UPDATE admins SET token_ver = token_ver + 1 WHERE lower(username) = lower(?)').bind(username).run() } catch { /* chưa chạy migration 0009 */ }
}
