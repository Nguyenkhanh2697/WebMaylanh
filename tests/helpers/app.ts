// Gọi thẳng app Hono trong test (không cần chạy máy chủ): app.request(url, init, env).
import app from '../../src/index'
import { clearSettingsCache } from '../../src/lib/settings'
import { hashPassword, randomSalt } from '../../src/lib/auth'
import { createDb, type TestDb } from './d1'

export const HOST = 'https://maylanhoto.vn'
export const SECRET = 'test-secret-0123456789abcdef0123456789abcdef'

// Kho ảnh R2 giả: lưu trong bộ nhớ
export function fakeR2() {
  const m = new Map<string, { body: ArrayBuffer; httpMetadata?: { contentType?: string } }>()
  return {
    store: m,
    async put(key: string, body: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }) { m.set(key, { body, httpMetadata: opts?.httpMetadata }) },
    async get(key: string) {
      const o = m.get(key)
      return o ? { body: new Response(o.body).body, httpMetadata: o.httpMetadata } : null
    },
  }
}

export function makeEnv(db: TestDb, over: Record<string, unknown> = {}) {
  return {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset') },
    SITE_NAME: 'maylanhoto.vn',
    SITE_URL: HOST,
    PHONE: '0963916379',
    ZALO: '0963916379',
    EMAIL: 'shop@example.com',
    ADDRESS: 'Số 37 phố Đồng Nhân, Hà Nội',
    FACEBOOK_URL: '',
    YOUTUBE_URL: '',
    TIKTOK_URL: '',
    BANK_ID: 'VPB',
    BANK_ACCOUNT: '000000000',
    BANK_ACCOUNT_NAME: 'TEST',
    SESSION_SECRET: SECRET,
    HIDE: '',
    CHECKOUT_MODE: 'quote',
    SHEET_URL: '',
    ...over,
  }
}

export type Ctx = ReturnType<typeof setup>

// Mỗi test gọi setup() để có cơ sở dữ liệu trống mới
export function setup(over: Record<string, unknown> = {}) {
  clearSettingsCache()
  const db = createDb()
  const env = makeEnv(db, over) as Record<string, unknown>
  const cookies = new Map<string, string>()
  const call = async (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { 'cf-connecting-ip': '1.2.3.4', ...(init.headers || {}) }
    if (cookies.size && !headers.cookie) headers.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    const res = await app.request(HOST + path, { ...init, headers }, env)
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = sc.split(';')
      const [k, ...v] = pair.split('=')
      const val = v.join('=')
      if (!val || /max-age=0/i.test(attrs.join(';')) || /expires=Thu, 01 Jan 1970/i.test(attrs.join(';'))) cookies.delete(k)
      else cookies.set(k, val)
    }
    return res
  }
  // Gửi từ chính trang này (qua được kiểm tra chống CSRF)
  const same = { origin: HOST, 'sec-fetch-site': 'same-origin' }
  const post = (path: string, form: Record<string, string>, headers: Record<string, string> = {}) =>
    call(path, { method: 'POST', body: new URLSearchParams(form), headers: { ...same, ...headers } })
  const json = (path: string, body: unknown, method = 'POST', headers: Record<string, string> = {}) =>
    call(path, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...same, ...headers } })
  return { db, env, call, post, json, cookies, same }
}

export async function addAdmin(db: TestDb, username: string, password: string, role = 'manager') {
  const salt = randomSalt()
  await db.prepare('INSERT INTO admins (username, pass_hash, salt, role) VALUES (?,?,?,?)').bind(username, await hashPassword(password, salt), salt, role).run()
}

// Tạo tài khoản rồi đăng nhập, trả về ctx đã giữ cookie phiên
export async function loggedIn(role = 'manager', over: Record<string, unknown> = {}) {
  const t = setup(over)
  await addAdmin(t.db, `${role}@test.vn`, 'matkhau-dai-123', role)
  const res = await t.post('/admin/dang-nhap', { username: `${role}@test.vn`, password: 'matkhau-dai-123' })
  if (res.status !== 302) throw new Error('Đăng nhập thử thất bại: ' + res.status)
  return t
}
