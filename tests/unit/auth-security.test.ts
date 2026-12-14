import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import { hashPassword, verifyPassword, randomSalt } from '../../src/lib/auth'
import { rateHit, lockedFor, rateClear, sameOrigin, clientIp, CSP } from '../../src/lib/security'
import { createDb } from '../helpers/d1'

describe('mật khẩu PBKDF2', () => {
  test('salt ngẫu nhiên 32 ký tự hex, mỗi lần một khác', () => {
    const a = randomSalt(), b = randomSalt()
    assert.match(a, /^[0-9a-f]{32}$/)
    assert.notEqual(a, b)
  })
  test('hash ổn định theo (mật khẩu, salt), dài 64 hex', async () => {
    const s = randomSalt()
    const h = await hashPassword('abc12345678', s)
    assert.match(h, /^[0-9a-f]{64}$/)
    assert.equal(h, await hashPassword('abc12345678', s))
  })
  test('khác salt hoặc khác mật khẩu ra hash khác', async () => {
    assert.notEqual(await hashPassword('x', randomSalt()), await hashPassword('x', randomSalt()))
    const s = randomSalt()
    assert.notEqual(await hashPassword('x', s), await hashPassword('y', s))
  })
  test('verifyPassword đúng và sai', async () => {
    const s = randomSalt(), h = await hashPassword('Mat-khau-dung', s)
    assert.equal(await verifyPassword('Mat-khau-dung', s, h), true)
    assert.equal(await verifyPassword('mat-khau-dung', s, h), false)
    assert.equal(await verifyPassword('', s, h), false)
  })
  test('verifyPassword với hash sai độ dài không lỗi', async () => assert.equal(await verifyPassword('x', randomSalt(), 'abc'), false))
  test('hỗ trợ mật khẩu tiếng Việt có dấu', async () => {
    const s = randomSalt(), h = await hashPassword('Mật khẩu đẹp 123', s)
    assert.equal(await verifyPassword('Mật khẩu đẹp 123', s, h), true)
  })
})

describe('giới hạn số lần thử (rate limit)', () => {
  test('rateHit đếm tăng dần', async () => {
    const db = createDb()
    assert.equal(await rateHit(db, 'k', 60), 1)
    assert.equal(await rateHit(db, 'k', 60), 2)
    assert.equal(await rateHit(db, 'k', 60), 3)
    assert.equal(await rateHit(db, 'khac', 60), 1, 'khoá khác đếm riêng')
  })
  test('hết cửa sổ thời gian thì đếm lại từ 1', async () => {
    const db = createDb()
    await rateHit(db, 'k', 60)
    await rateHit(db, 'k', 60)
    await db.prepare('UPDATE rate_limits SET reset_at = 1 WHERE k = ?').bind('k').run()
    assert.equal(await rateHit(db, 'k', 60), 1)
  })
  test('lockedFor: chưa đủ giới hạn thì 0, đủ thì trả số phút còn khoá', async () => {
    const db = createDb()
    for (let i = 0; i < 4; i++) await rateHit(db, 'l', 15 * 60)
    assert.equal(await lockedFor(db, 'l', 5), 0)
    await rateHit(db, 'l', 15 * 60)
    const m = await lockedFor(db, 'l', 5)
    assert.ok(m >= 14 && m <= 15, 'còn ' + m)
  })
  test('lockedFor không cộng thêm lần thử', async () => {
    const db = createDb()
    await lockedFor(db, 'z', 5)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM rate_limits').first('n'), 0)
  })
  test('hết hạn khoá thì lockedFor về 0', async () => {
    const db = createDb()
    for (let i = 0; i < 5; i++) await rateHit(db, 'l', 60)
    await db.prepare('UPDATE rate_limits SET reset_at = 1').run()
    assert.equal(await lockedFor(db, 'l', 5), 0)
  })
  test('rateClear xoá khoá chỉ định và dọn bản ghi cũ trên 1 ngày', async () => {
    const db = createDb()
    await rateHit(db, 'a', 60)
    await rateHit(db, 'b', 60)
    await db.prepare("INSERT INTO rate_limits (k, n, reset_at) VALUES ('old', 1, 1)").run()
    await rateClear(db, 'a')
    const keys = (await db.prepare('SELECT k FROM rate_limits').all<{ k: string }>()).results.map((r) => r.k)
    assert.deepEqual(keys, ['b'])
  })
  test('clientIp lấy từ cf-connecting-ip, thiếu thì "local"', () => {
    assert.equal(clientIp({ req: { header: (k: string) => (k === 'cf-connecting-ip' ? '9.9.9.9' : undefined) } }), '9.9.9.9')
    assert.equal(clientIp({ req: { header: () => undefined } }), 'local')
  })
})

describe('sameOrigin (chống CSRF)', () => {
  const app = new Hono()
  app.use('*', sameOrigin as never)
  app.all('/x', (c) => c.text('ok'))
  const req = (method: string, headers: Record<string, string> = {}) => app.request('https://maylanhoto.vn/x', { method, headers })

  test('GET luôn qua', async () => assert.equal((await req('GET', { origin: 'https://evil.com', 'sec-fetch-site': 'cross-site' })).status, 200))
  test('POST từ chính web qua', async () => {
    assert.equal((await req('POST', { origin: 'https://maylanhoto.vn' })).status, 200)
    assert.equal((await req('POST', { referer: 'https://maylanhoto.vn/admin/x' })).status, 200)
    assert.equal((await req('POST', { 'sec-fetch-site': 'same-origin' })).status, 200)
  })
  test('POST từ web khác bị chặn 403', async () => {
    assert.equal((await req('POST', { origin: 'https://evil.com' })).status, 403)
    assert.equal((await req('POST', { referer: 'https://evil.com/a' })).status, 403)
    assert.equal((await req('POST', { 'sec-fetch-site': 'cross-site' })).status, 403)
  })
  test('tên miền giả mạo bị chặn', async () => {
    assert.equal((await req('POST', { origin: 'https://maylanhoto.vn.evil.com' })).status, 403)
    assert.equal((await req('POST', { origin: 'https://evilmaylanhoto.vn' })).status, 403)
  })
  test('Origin: null (trang sandbox) bị chặn khi có sec-fetch-site cross-site', async () =>
    assert.equal((await req('POST', { origin: 'null', 'sec-fetch-site': 'cross-site' })).status, 403))
  test('Origin hỏng bị chặn', async () => assert.equal((await req('POST', { origin: 'not a url' })).status, 403))
  test('PUT và DELETE cũng được kiểm tra', async () => {
    assert.equal((await req('PUT', { origin: 'https://evil.com' })).status, 403)
    assert.equal((await req('DELETE', { origin: 'https://evil.com' })).status, 403)
  })
})

describe('CSP', () => {
  const dir = (n: string) => CSP.split('; ').find((d) => d.startsWith(n + ' '))!
  test('script không cho phép mã nhúng trong HTML', () => {
    assert.ok(!dir('script-src').includes("'unsafe-inline'"))
    assert.ok(!dir('script-src').includes("'unsafe-eval'"))
  })
  test('chặn object, giới hạn base, form và khung nhúng', () => {
    assert.equal(dir('object-src'), "object-src 'none'")
    assert.equal(dir('base-uri'), "base-uri 'self'")
    assert.equal(dir('form-action'), "form-action 'self'")
    assert.equal(dir('frame-ancestors'), "frame-ancestors 'self'")
    assert.equal(dir('default-src'), "default-src 'self'")
  })
})
