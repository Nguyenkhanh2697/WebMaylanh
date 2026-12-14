import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { orderStatuses, QUOTE_STATUSES, QUOTE_HANDLED, findStatus, vnTime, ago, ageMinutes, RANGES, zaloLink, isQuoteMode } from '../../src/lib/workflow'

const env = (CHECKOUT_MODE?: string) => ({ CHECKOUT_MODE }) as never

describe('trạng thái đơn hàng', () => {
  test('mặc định là chế độ báo giá', () => {
    assert.equal(isQuoteMode(env()), true)
    assert.equal(isQuoteMode(env('quote')), true)
    assert.equal(isQuoteMode(env('pay')), false)
  })
  test('giá trị lưu DB giữ nguyên ở cả hai chế độ, chỉ đổi nhãn', () => {
    const q = orderStatuses(env('quote')), p = orderStatuses(env('pay'))
    assert.deepEqual(q.map((s) => s.value), p.map((s) => s.value))
    assert.equal(q[0].label, 'Chờ gọi lại')
    assert.equal(p[0].label, 'Chờ thanh toán')
    assert.equal(q[1].label, 'Đã chốt đơn')
    assert.equal(p[1].label, 'Đã thanh toán')
  })
  test('các bước theo thứ tự, Huỷ nằm ngoài luồng', () => {
    const list = orderStatuses(env())
    assert.deepEqual(list.map((s) => s.step), [0, 1, 2, 3, -1])
    assert.equal(list.at(-1)!.value, 'Huỷ')
  })
  test('báo giá 5 bước, handled từ Đã báo giá trở đi', () => {
    assert.deepEqual(QUOTE_STATUSES.map((s) => s.value), ['Mới', 'Đang tư vấn', 'Đã báo giá', 'Đã chốt', 'Không chốt'])
    assert.deepEqual(QUOTE_HANDLED, ['Đã báo giá', 'Đã chốt', 'Không chốt'])
  })
})

describe('findStatus', () => {
  test('tìm đúng', () => assert.equal(findStatus(QUOTE_STATUSES, 'Đã chốt').tone, 'good'))
  test('giá trị lạ trả về nhãn mờ, không lỗi', () => {
    const s = findStatus(QUOTE_STATUSES, 'Lạ')
    assert.equal(s.label, 'Lạ')
    assert.equal(s.tone, 'mute')
  })
})

describe('vnTime', () => {
  test('đổi UTC sang giờ Việt Nam (+7)', () => {
    assert.equal(vnTime('2026-12-07 17:30:00'), '00:30 08/12/2026')
    assert.equal(vnTime('2026-12-07 03:05:00', false), '10:05 07/12')
  })
  test('chấp nhận hậu tố Z', () => assert.equal(vnTime('2026-12-07T17:30:00Z'), '00:30 08/12/2026'))
  test('rỗng hoặc sai định dạng', () => {
    assert.equal(vnTime(null), '')
    assert.equal(vnTime(''), '')
    assert.equal(vnTime('không phải ngày'), 'không phải ngày')
  })
})

describe('ago / ageMinutes', () => {
  const sql = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 19).replace('T', ' ')
  test('vừa xong, phút, giờ, ngày', () => {
    assert.equal(ago(sql(5_000)), 'vừa xong')
    assert.equal(ago(sql(10 * 60_000)), '10 phút trước')
    assert.equal(ago(sql(3 * 3600_000)), '3 giờ trước')
    assert.equal(ago(sql(5 * 86400_000)), '5 ngày trước')
  })
  test('quá 31 ngày hiện ngày giờ cụ thể', () => assert.match(ago(sql(60 * 86400_000)), /^\d\d:\d\d \d\d\/\d\d\/\d{4}$/))
  test('rỗng', () => assert.equal(ago(null), ''))
  test('ageMinutes', () => assert.ok(Math.abs(ageMinutes(sql(30 * 60_000)) - 30) < 1.5))
})

describe('RANGES / zaloLink', () => {
  test('3 khoảng ngày có nhãn và SQL', () => {
    assert.deepEqual(Object.keys(RANGES), ['hom-nay', '7-ngay', '30-ngay'])
    for (const r of Object.values(RANGES)) assert.ok(r.label && r.sql.includes('created_at'))
  })
  test('zaloLink chuẩn hoá số điện thoại', () => {
    assert.equal(zaloLink('0963 916 379'), 'https://zalo.me/0963916379')
    assert.equal(zaloLink('84963916379'), 'https://zalo.me/0963916379')
    assert.equal(zaloLink('+84-963-916-379'), 'https://zalo.me/0963916379')
  })
})
