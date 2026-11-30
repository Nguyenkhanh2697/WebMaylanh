// Các bước xử lý đơn hàng và yêu cầu báo giá.
// Giá trị lưu trong cơ sở dữ liệu giữ nguyên (đơn cũ vẫn đúng); tên hiện ra đổi theo CHECKOUT_MODE.
import type { Env } from './types'

export type Tone = 'warn' | 'info' | 'blue' | 'good' | 'mute' | 'bad'
export type StatusDef = { value: string; label: string; tone: Tone; hint: string; step: number }

export const isQuoteMode = (env: Env) => (env.CHECKOUT_MODE || 'quote') !== 'pay'

// step: vị trí trên thanh tiến trình (−1 = nằm ngoài luồng, ví dụ Huỷ)
export function orderStatuses(env: Env): StatusDef[] {
  const q = isQuoteMode(env)
  return [
    { value: 'Chờ thanh toán', label: q ? 'Chờ gọi lại' : 'Chờ thanh toán', tone: 'warn', step: 0,
      hint: q ? 'Khách vừa gửi, cần gọi xác nhận và báo phí giao' : 'Chờ khách chuyển khoản hoặc xác nhận COD' },
    { value: 'Đã thanh toán', label: q ? 'Đã chốt đơn' : 'Đã thanh toán', tone: 'info', step: 1,
      hint: q ? 'Khách đồng ý mua, chuẩn bị hàng' : 'Đã nhận tiền, chuẩn bị hàng' },
    { value: 'Đang giao', label: 'Đang giao', tone: 'blue', step: 2, hint: 'Đã gửi cho đơn vị vận chuyển / thợ giao' },
    { value: 'Đã giao', label: 'Hoàn thành', tone: 'good', step: 3, hint: 'Khách đã nhận hàng' },
    { value: 'Huỷ', label: 'Đã huỷ', tone: 'bad', step: -1, hint: 'Khách không mua nữa hoặc không liên lạc được' },
  ]
}

export const QUOTE_STATUSES: StatusDef[] = [
  { value: 'Mới', label: 'Chờ gọi lại', tone: 'warn', step: 0, hint: 'Khách vừa gửi, chưa ai liên hệ' },
  { value: 'Đang tư vấn', label: 'Đang tư vấn', tone: 'info', step: 1, hint: 'Đã gọi, đang tra mã / chờ khách gửi ảnh' },
  { value: 'Đã báo giá', label: 'Đã báo giá', tone: 'blue', step: 2, hint: 'Đã báo giá, chờ khách quyết định' },
  { value: 'Đã chốt', label: 'Đã chốt', tone: 'good', step: 3, hint: 'Khách đồng ý mua' },
  { value: 'Không chốt', label: 'Không chốt', tone: 'bad', step: -1, hint: 'Khách không mua / không liên lạc được' },
]
// Báo giá coi là "đã xử lý" (cột handled = 1) khi đã báo giá xong trở đi
export const QUOTE_HANDLED = ['Đã báo giá', 'Đã chốt', 'Không chốt']

export const findStatus = (list: StatusDef[], v: string) =>
  list.find((s) => s.value === v) || { value: v, label: v, tone: 'mute' as Tone, hint: '', step: -1 }

// Giờ lưu UTC (datetime('now')), hiện giờ Việt Nam
export function vnTime(t: string | null | undefined, withYear = true) {
  if (!t) return ''
  const d = new Date(t.replace(' ', 'T') + (t.endsWith('Z') ? '' : 'Z'))
  if (isNaN(+d)) return t
  const v = new Date(+d + 7 * 3600e3).toISOString()
  return `${v.slice(11, 16)} ${v.slice(8, 10)}/${v.slice(5, 7)}${withYear ? '/' + v.slice(0, 4) : ''}`
}

export function ago(t: string | null | undefined) {
  if (!t) return ''
  const ms = Date.now() - +new Date(t.replace(' ', 'T') + 'Z')
  if (isNaN(ms)) return ''
  const m = Math.round(ms / 60000)
  if (m < 1) return 'vừa xong'
  if (m < 60) return `${m} phút trước`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} giờ trước`
  const d = Math.round(h / 24)
  return d < 31 ? `${d} ngày trước` : vnTime(t)
}

// Số phút từ lúc tạo (để cảnh báo yêu cầu chờ quá lâu)
export const ageMinutes = (t: string) => (Date.now() - +new Date(t.replace(' ', 'T') + 'Z')) / 60000

// Khoảng thời gian lọc (theo ngày Việt Nam)
export const RANGES: Record<string, { label: string; sql: string }> = {
  'hom-nay': { label: 'Hôm nay', sql: "date(created_at, '+7 hours') = date('now', '+7 hours')" },
  '7-ngay': { label: '7 ngày', sql: "date(created_at, '+7 hours') >= date('now', '+7 hours', '-6 days')" },
  '30-ngay': { label: '30 ngày', sql: "date(created_at, '+7 hours') >= date('now', '+7 hours', '-29 days')" },
}

// Số điện thoại → link Zalo (zalo.me nhận số dạng 0xxxxxxxxx)
export const zaloLink = (phone: string) => `https://zalo.me/${phone.replace(/[^\d]/g, '').replace(/^84/, '0')}`

// Ô CSV: bọc ngoặc kép, chặn công thức Excel (=, +, -, @ ở đầu)
export function csvCell(v: unknown) {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}
