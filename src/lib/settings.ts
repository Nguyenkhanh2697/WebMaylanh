// Thông tin cửa hàng sửa được trong quản trị (13/12, trang /admin/thong-tin, bảng settings, migration 0008).
// Mỗi yêu cầu: giá trị trong bảng settings đè lên giá trị mặc định ở wrangler.jsonc (c.env.PHONE, c.env.ZALO…),
// nên mọi chỗ đang dùng c.env.* tự hiện thông tin mới. Lưu tạm trong bộ nhớ 30 giây để đỡ đọc database.
import type { Env } from './types'

export type SettingKey = 'PHONE' | 'ZALO' | 'EMAIL' | 'ADDRESS' | 'FACEBOOK_URL' | 'YOUTUBE_URL' | 'TIKTOK_URL'
export const SETTING_KEYS: SettingKey[] = ['PHONE', 'ZALO', 'EMAIL', 'ADDRESS', 'FACEBOOK_URL', 'YOUTUBE_URL', 'TIKTOK_URL']

const TTL = 30_000
let cache: { at: number; v: Partial<Record<SettingKey, string>> } | null = null

export async function loadSettings(db: D1Database) {
  if (cache && Date.now() - cache.at < TTL) return cache.v
  const v: Partial<Record<SettingKey, string>> = {}
  try {
    const { results } = await db.prepare('SELECT k, v FROM settings').all<{ k: string; v: string }>()
    for (const r of results) if ((SETTING_KEYS as string[]).includes(r.k)) v[r.k as SettingKey] = r.v
  } catch {
    // Chưa chạy migration 0008: dùng giá trị mặc định
  }
  cache = { at: Date.now(), v }
  return v
}
export const clearSettingsCache = () => { cache = null }

export const withSettings = (env: Env, s: Partial<Record<SettingKey, string>>): Env => ({ ...env, ...s })

// Chuẩn hoá + kiểm tra ô nhập. Trả về [giá trị đã chuẩn hoá, lỗi]
const SOCIAL: Record<string, { name: string; hosts: RegExp; eg: string }> = {
  FACEBOOK_URL: { name: 'Facebook', hosts: /(^|\.)(facebook\.com|fb\.com|fb\.me)$/i, eg: 'https://facebook.com/maylanhoto' },
  YOUTUBE_URL: { name: 'YouTube', hosts: /(^|\.)(youtube\.com|youtu\.be)$/i, eg: 'https://youtube.com/@maylanhoto' },
  TIKTOK_URL: { name: 'TikTok', hosts: /(^|\.)tiktok\.com$/i, eg: 'https://tiktok.com/@maylanhoto' },
}

export function cleanSetting(k: SettingKey, raw: string): [string, string] {
  const v = raw.trim().slice(0, 300)
  if (k === 'PHONE') {
    const d = v.replace(/[\s.\-()]/g, '').replace(/^\+?84/, '0')
    if (!d) return ['', 'Vui lòng nhập số hotline.']
    if (!/^0\d{9,10}$/.test(d)) return [v, 'Số hotline gồm 10–11 chữ số, bắt đầu bằng 0. Ví dụ: 0963916379.']
    return [d, '']
  }
  if (k === 'ZALO') {
    // Nhận số điện thoại, mã Zalo OA hoặc cả link zalo.me/... ; lưu phần sau zalo.me/
    let s = v.replace(/^https?:\/\//i, '').replace(/^(www\.)?zalo\.me\//i, '').replace(/[/?#].*$/, '')
    const d = s.replace(/[\s.\-()]/g, '').replace(/^\+?84/, '0')
    if (/^0\d{9,10}$/.test(d)) s = d
    if (!s) return ['', 'Vui lòng nhập số Zalo hoặc link zalo.me.']
    if (!/^[A-Za-z0-9_.-]{3,60}$/.test(s)) return [v, 'Nhập số điện thoại Zalo (vd. 0963916379) hoặc link zalo.me/... của Zalo OA.']
    return [s, '']
  }
  if (k === 'EMAIL') {
    if (!v) return ['', 'Vui lòng nhập email.']
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return [v, 'Email chưa đúng. Ví dụ: ten@gmail.com.']
    return [v.toLowerCase(), '']
  }
  if (k === 'ADDRESS') {
    if (!v) return ['', 'Vui lòng nhập địa chỉ cửa hàng.']
    return [v.replace(/\s+/g, ' '), '']
  }
  // Link mạng xã hội: để trống được (biểu tượng vẫn hiện, bấm không đi đâu)
  if (!v) return ['', '']
  const s = SOCIAL[k]
  const url = /^https?:\/\//i.test(v) ? v : 'https://' + v
  let host = ''
  try { host = new URL(url).hostname } catch { /* sai link */ }
  if (!host || !s.hosts.test(host)) return [v, `Link ${s.name} chưa đúng. Mở trang ${s.name} của cửa hàng, chép link trên thanh địa chỉ. Ví dụ: ${s.eg}`]
  return [url.replace(/^http:\/\//i, 'https://'), '']
}
