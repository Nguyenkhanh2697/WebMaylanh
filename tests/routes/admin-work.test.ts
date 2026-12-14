import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { loggedIn } from '../helpers/app'

type T = Awaited<ReturnType<typeof loggedIn>>
const loc = (r: Response) => r.headers.get('location')
const order = (t: T, code: string, o: Record<string, unknown> = {}) => {
  const r = { name: 'Lan', phone: '0912345678', total: 1_000_000, status: 'Chờ thanh toán', created: "datetime('now')", ...o }
  return t.db.prepare(`INSERT INTO orders (code, customer_name, phone, total, status, created_at) VALUES (?,?,?,?,?, ${r.created})`).bind(code, r.name, r.phone, r.total, r.status).run()
}
const quote = (t: T, name: string, o: Record<string, unknown> = {}) => {
  const r = { phone: '0987654321', status: 'Mới', vehicle: 'Vios', message: 'Cần dàn nóng', created: "datetime('now')", ...o }
  return t.db.prepare(`INSERT INTO quote_requests (name, phone, vehicle, message, status, created_at) VALUES (?,?,?,?,?, ${r.created})`).bind(name, r.phone, r.vehicle, r.message, r.status).run()
}
const status = (t: T, table: string, id = 1) => t.db.prepare(`SELECT status FROM ${table} WHERE id = ?`).bind(id).first('status')
const api = (t: T, body: unknown) => t.json('/admin/api/trang-thai', body)

describe('danh sách đơn hàng', () => {
  test('hiện đơn, đếm theo trạng thái', async () => {
    const t = await loggedIn('manager')
    await order(t, 'DHAAAAAAAA'); await order(t, 'DHBBBBBBBB', { status: 'Đã giao', name: 'Hoa' })
    const h = await (await t.call('/admin/don-hang')).text()
    assert.ok(h.includes('DHAAAAAAAA') && h.includes('DHBBBBBBBB'))
  })
  test('lọc theo trạng thái, từ khoá (tên, SĐT, mã), khoảng ngày', async () => {
    const t = await loggedIn('manager')
    await order(t, 'DHAAAAAAAA', { name: 'Lan Anh' })
    await order(t, 'DHBBBBBBBB', { status: 'Đã giao', name: 'Hoa', phone: '0999888777' })
    await order(t, 'DHCCCCCCCC', { name: 'Cũ', created: "datetime('now', '-40 days')" })
    const get = async (qs: string) => (await (await t.call('/admin/don-hang?' + qs)).text())
    const has = (h: string, code: string) => h.includes(`>${code}</a>`)
    let h = await get('tt=' + encodeURIComponent('Đã giao'))
    assert.ok(has(h, 'DHBBBBBBBB') && !has(h, 'DHAAAAAAAA'))
    h = await get('q=0999888')
    assert.ok(has(h, 'DHBBBBBBBB') && !has(h, 'DHAAAAAAAA'))
    h = await get('q=' + encodeURIComponent('Lan Anh'))
    assert.ok(has(h, 'DHAAAAAAAA') && !has(h, 'DHBBBBBBBB'))
    h = await get('q=DHCCC')
    assert.ok(has(h, 'DHCCCCCCCC'))
    h = await get('tg=30-ngay')
    assert.ok(has(h, 'DHAAAAAAAA') && !has(h, 'DHCCCCCCCC'))
    h = await get('tg=hom-nay')
    assert.ok(has(h, 'DHAAAAAAAA') && !has(h, 'DHCCCCCCCC'))
  })
  test('bộ lọc "chờ quá lâu" chỉ lấy đơn mới chờ trên 2 giờ', async () => {
    const t = await loggedIn('manager')
    await order(t, 'DHNEWNEWNE'); await order(t, 'DHOLDOLDOL', { created: "datetime('now', '-3 hours')" })
    const h = await (await t.call('/admin/don-hang?tt=tre')).text()
    assert.ok(h.includes('>DHOLDOLDOL</a>') && !h.includes('>DHNEWNEWNE</a>'))
  })
  test('tham số lọc độc hại: không lỗi, không chèn SQL, không XSS', async () => {
    const t = await loggedIn('manager')
    await order(t, 'DHAAAAAAAA')
    for (const qs of ["q=' OR 1=1 --", 'q=%25', 'q=_', "tt=' OR '1'='1", 'tg=__proto__', 'tg=constructor', 'p=abc', 'p=-9', 'p=999999']) {
      assert.equal((await t.call('/admin/don-hang?' + qs)).status, 200, qs)
    }
    const h = await (await t.call('/admin/don-hang?q=' + encodeURIComponent('"><script>alert(1)</script>'))).text()
    assert.ok(!h.includes('<script>alert(1)</script>'))
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM orders').first('n'), 1)
  })
  test('tên khách chứa HTML được mã hoá', async () => {
    const t = await loggedIn('manager')
    await order(t, 'DHAAAAAAAA', { name: '<img src=x onerror=alert(1)>' })
    assert.ok(!(await (await t.call('/admin/don-hang')).text()).includes('<img src=x onerror'))
  })
  test('phân trang 50 đơn một trang', async () => {
    const t = await loggedIn('manager')
    for (let i = 0; i < 55; i++) await order(t, 'DH' + String(i).padStart(8, '0'))
    const p1 = await (await t.call('/admin/don-hang')).text()
    const p2 = await (await t.call('/admin/don-hang?p=2')).text()
    assert.equal((p1.match(/class="ad-code wk-code"/g) || []).length, 50)
    assert.equal((p2.match(/class="ad-code wk-code"/g) || []).length, 5)
  })
})

describe('chi tiết đơn và đổi trạng thái', () => {
  test('mở chi tiết; id không có thì về danh sách', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    assert.equal((await t.call('/admin/don-hang/1')).status, 200)
    assert.equal(loc(await t.call('/admin/don-hang/99')), '/admin/don-hang')
  })
  test('lưu trạng thái + ghi chú, ghi vào lịch sử với tên người đổi', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    const r = await t.post('/admin/don-hang/1', { status: 'Đã thanh toán', note: 'Khách hẹn 3h' })
    assert.equal(r.status, 303)
    assert.equal(loc(r), '/admin/don-hang/1?ok=saved')
    assert.equal(await status(t, 'orders'), 'Đã thanh toán')
    assert.equal(await t.db.prepare('SELECT staff_note FROM orders').first('staff_note'), 'Khách hẹn 3h')
    const log = (await t.db.prepare('SELECT * FROM activity_log').first<Record<string, unknown>>())!
    assert.deepEqual([log.kind, log.ref_id, log.from_status, log.to_status, log.actor], ['order', 1, 'Chờ thanh toán', 'Đã thanh toán', 'manager@test.vn'])
  })
  test('không đổi gì thì báo "same", không ghi lịch sử', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    assert.equal(loc(await t.post('/admin/don-hang/1', { status: 'Chờ thanh toán', note: '' })), '/admin/don-hang/1?ok=same')
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM activity_log').first('n'), 0)
  })
  test('chỉ ghi chú thì lưu ghi chú, giữ nguyên trạng thái', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    await t.post('/admin/don-hang/1', { status: '', note: 'Gọi lại sau' })
    assert.equal(await status(t, 'orders'), 'Chờ thanh toán')
    assert.equal(await t.db.prepare('SELECT to_status FROM activity_log').first('to_status'), null)
  })
  test('trạng thái không hợp lệ bị từ chối', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    assert.equal(loc(await t.post('/admin/don-hang/1', { status: 'Hack', note: '' })), '/admin/don-hang/1?ok=same')
    assert.equal(await status(t, 'orders'), 'Chờ thanh toán')
  })
  test('ghi chú dài quá 1000 ký tự bị cắt', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    await t.post('/admin/don-hang/1', { note: 'n'.repeat(3000) })
    assert.equal(((await t.db.prepare('SELECT staff_note FROM orders').first<string>('staff_note')) as string).length, 1000)
  })
  test('Bán hàng cũng xử lý được đơn', async () => {
    const t = await loggedIn('sales'); await order(t, 'DHAAAAAAAA')
    await t.post('/admin/don-hang/1', { status: 'Đang giao' })
    assert.equal(await status(t, 'orders'), 'Đang giao')
  })
  test('ghi chú có HTML được mã hoá khi hiện lại', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    await t.post('/admin/don-hang/1', { note: '<script>alert(1)</script>' })
    assert.ok(!(await (await t.call('/admin/don-hang/1')).text()).includes('<script>alert(1)</script>'))
  })
  test('gửi từ web khác bị chặn', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    const r = await t.call('/admin/don-hang/1', { method: 'POST', body: new URLSearchParams({ status: 'Huỷ' }), headers: { origin: 'https://evil.com' } })
    assert.equal(r.status, 403)
    assert.equal(await status(t, 'orders'), 'Chờ thanh toán')
  })
})

describe('POST /admin/api/trang-thai (đổi nhanh nhiều dòng)', () => {
  test('đổi nhiều đơn một lúc, trả nhãn và màu', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA'); await order(t, 'DHBBBBBBBB'); await order(t, 'DHCCCCCCCC')
    const r = await api(t, { kind: 'order', ids: [1, 2], status: 'Đã thanh toán' })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { ok: true, changed: 2, label: 'Đã chốt đơn', tone: 'info' })
    assert.deepEqual([await status(t, 'orders', 1), await status(t, 'orders', 2), await status(t, 'orders', 3)], ['Đã thanh toán', 'Đã thanh toán', 'Chờ thanh toán'])
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM activity_log').first('n'), 2)
  })
  test('đơn đã ở đúng trạng thái thì không tính là đổi', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    assert.equal(((await (await api(t, { kind: 'order', ids: [1], status: 'Chờ thanh toán' })).json()) as { changed: number }).changed, 0)
  })
  test('báo giá: cột handled tự cập nhật theo bước', async () => {
    const t = await loggedIn('manager'); await quote(t, 'A')
    const h = () => t.db.prepare('SELECT handled FROM quote_requests').first('handled')
    await api(t, { kind: 'quote', ids: [1], status: 'Đang tư vấn' })
    assert.equal(await h(), 0)
    await api(t, { kind: 'quote', ids: [1], status: 'Đã báo giá' })
    assert.equal(await h(), 1)
    await api(t, { kind: 'quote', ids: [1], status: 'Mới' })
    assert.equal(await h(), 0)
  })
  test('dữ liệu sai: thiếu loại, thiếu id, trạng thái lạ → 400', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    for (const b of [{}, { kind: 'x', ids: [1], status: 'Đã giao' }, { kind: 'order', ids: [], status: 'Đã giao' }, { kind: 'order', ids: [1] }, { kind: 'order', ids: [1], status: 'Hack' }, { kind: 'order', ids: 'abc', status: 'Đã giao' }, { kind: 'order', ids: [-1, 0, 'a', null, 1.5], status: 'Đã giao' }]) {
      assert.equal((await api(t, b)).status, 400, JSON.stringify(b))
    }
    assert.equal(await status(t, 'orders'), 'Chờ thanh toán')
  })
  test('id không tồn tại bị bỏ qua, không lỗi', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    const r = await api(t, { kind: 'order', ids: [1, 777], status: 'Huỷ' })
    assert.equal(((await r.json()) as { changed: number }).changed, 1)
  })
  test('thân yêu cầu không phải JSON thì 400, không 500', async () => {
    const t = await loggedIn('manager')
    const r = await t.call('/admin/api/trang-thai', { method: 'POST', body: '{hỏng', headers: { ...t.same, 'content-type': 'application/json' } })
    assert.equal(r.status, 400)
  })
  test('tối đa 200 id mỗi lần', async () => {
    const t = await loggedIn('manager')
    for (let i = 0; i < 205; i++) await order(t, 'DH' + String(i).padStart(8, '0'))
    const r = await api(t, { kind: 'order', ids: Array.from({ length: 205 }, (_, i) => i + 1), status: 'Huỷ' })
    assert.equal(((await r.json()) as { changed: number }).changed, 200)
  })
  test('nhãn đổi theo chế độ pay', async () => {
    const t = await loggedIn('manager', { CHECKOUT_MODE: 'pay' }); await order(t, 'DHAAAAAAAA')
    assert.equal(((await (await api(t, { kind: 'order', ids: [1], status: 'Đã thanh toán' })).json()) as { label: string }).label, 'Đã thanh toán')
  })
})

describe('yêu cầu báo giá', () => {
  test('danh sách, lọc, chi tiết, đổi trạng thái', async () => {
    const t = await loggedIn('manager')
    await quote(t, 'Khách A'); await quote(t, 'Khách B', { status: 'Đã chốt', vehicle: 'Camry' })
    const h = await (await t.call('/admin/bao-gia')).text()
    assert.ok(h.includes('Khách A') && h.includes('Khách B'))
    const f = await (await t.call('/admin/bao-gia?q=Camry')).text()
    assert.ok(f.includes('Khách B') && !f.includes('Khách A'))
    assert.equal((await t.call('/admin/bao-gia/1')).status, 200)
    assert.equal(loc(await t.call('/admin/bao-gia/99')), '/admin/bao-gia')
    await t.post('/admin/bao-gia/1', { status: 'Đã báo giá', note: 'Báo 1tr2' })
    assert.equal(await status(t, 'quote_requests'), 'Đã báo giá')
  })
  test('nội dung khách gửi có HTML được mã hoá', async () => {
    const t = await loggedIn('manager')
    await quote(t, '<b>x</b>', { message: '<script>alert(1)</script>' })
    for (const p of ['/admin/bao-gia', '/admin/bao-gia/1', '/admin']) assert.ok(!(await (await t.call(p)).text()).includes('<script>alert(1)</script>'), p)
  })
})

describe('xuất Excel', () => {
  test('đơn hàng ra file .xlsx theo bộ lọc', async () => {
    const t = await loggedIn('manager'); await order(t, 'DHAAAAAAAA')
    const r = await t.call('/admin/don-hang/xuat')
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type')!, /spreadsheetml\.sheet/)
    assert.match(r.headers.get('content-disposition')!, /don-hang-.*\.xlsx/)
    const b = new Uint8Array(await r.arrayBuffer())
    assert.equal(String.fromCharCode(b[0], b[1]), 'PK')
  })
  test('báo giá ra file .xlsx', async () => {
    const t = await loggedIn('manager'); await quote(t, 'A')
    const r = await t.call('/admin/bao-gia/xuat')
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-disposition')!, /\.xlsx/)
  })
  test('không đăng nhập không tải được', async () => {
    const t = await loggedIn('manager'); t.cookies.clear()
    assert.equal((await t.call('/admin/don-hang/xuat')).status, 302)
  })
})

describe('Tổng quan', () => {
  test('mở được khi trống và khi có dữ liệu', async () => {
    const t = await loggedIn('manager')
    assert.equal((await t.call('/admin')).status, 200)
    await order(t, 'DHAAAAAAAA'); await quote(t, 'A')
    const h = await (await t.call('/admin')).text()
    assert.ok(h.includes('DHAAAAAAAA'))
  })
  test('thông báo không có quyền hiện khi bị chặn', async () => {
    const t = await loggedIn('sales')
    const h = await (await t.call('/admin?khong-quyen=1')).text()
    assert.ok(h.includes('không có quyền'))
  })
})
