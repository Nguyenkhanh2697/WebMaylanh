// Các lỗi tìm ra khi rà soát lần 2 (08/12): mỗi test khoá lại một lỗi đã sửa.
import { test, describe, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setup, addAdmin, loggedIn } from '../helpers/app'
import { addProduct } from '../helpers/d1'
import { rateHit } from '../../src/lib/security'
import { importProducts } from '../../src/lib/importer'

const PW = 'matkhau-dai-123'
const loc = (r: Response) => r.headers.get('location')

describe('đăng nhập: gửi nhiều yêu cầu cùng lúc không vượt được giới hạn', () => {
  test('12 yêu cầu sai mật khẩu đồng thời: tối đa 5 yêu cầu được xử lý, còn lại bị khoá', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const rs = await Promise.all(Array.from({ length: 12 }, () => t.post('/admin/dang-nhap', { username: 'a@t.vn', password: 'sai' })))
    const codes = rs.map((r) => r.status)
    assert.equal(codes.filter((s) => s === 401).length, 5, codes.join())
    assert.equal(codes.filter((s) => s === 429).length, 7, codes.join())
  })
  test('đang bị khoá thì mật khẩu đúng cũng không vào được', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    await Promise.all(Array.from({ length: 8 }, () => t.post('/admin/dang-nhap', { username: 'a@t.vn', password: 'sai' })))
    assert.equal((await t.post('/admin/dang-nhap', { username: 'a@t.vn', password: PW })).status, 429)
  })
  test('thông báo khoá hiện số phút còn lại (không phải 0)', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (let i = 0; i < 6; i++) await t.post('/admin/dang-nhap', { username: 'a@t.vn', password: 'sai' })
    const h = await (await t.post('/admin/dang-nhap', { username: 'a@t.vn', password: PW })).text()
    assert.match(h, /sau (1[0-5]|[1-9]) phút/)
  })
})

describe('khoá ký phiên SESSION_SECRET', () => {
  test('thiếu hoặc quá ngắn thì cả khu quản trị từ chối (không ký bằng khoá yếu)', async () => {
    for (const s of [undefined, '', 'ngan', 'a'.repeat(31)]) {
      const t = setup({ SESSION_SECRET: s })
      assert.equal((await t.call('/admin/dang-nhap')).status, 500, String(s))
      assert.equal((await t.post('/admin/cai-dat', { username: 'a@t.vn', password: PW })).status, 500)
    }
  })
  test('đủ 32 ký tự thì chạy bình thường', async () => assert.equal((await setup({ SESSION_SECRET: 'a'.repeat(32) }).call('/admin/dang-nhap')).status, 200))
  test('trang khách không bị ảnh hưởng khi thiếu khoá', async () => assert.equal((await setup({ SESSION_SECRET: '' }).call('/')).status, 200))
})

describe('chống CSRF chặt hơn', () => {
  test('Sec-Fetch-Site: same-site (tên miền anh em) bị chặn', async () => {
    const t = await loggedIn('manager')
    const r = await t.call('/admin/dang-xuat', { method: 'POST', headers: { 'sec-fetch-site': 'same-site' } })
    assert.equal(r.status, 403)
  })
  test('same-origin và none vẫn qua', async () => {
    const t = setup()
    for (const v of ['same-origin', 'none']) assert.notEqual((await t.call('/api/quote', { method: 'POST', body: new URLSearchParams({ name: 'a', phone: '0912345678' }), headers: { 'sec-fetch-site': v } })).status, 403, v)
  })
})

describe('giới hạn dung lượng yêu cầu', () => {
  test('API công khai: trên 100KB bị từ chối 413', async () => {
    const t = setup()
    const r = await t.call('/api/quote', { method: 'POST', body: new URLSearchParams({ name: 'a', phone: '0912345678', message: 'x'.repeat(200_000) }), headers: t.same })
    assert.equal(r.status, 413)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM quote_requests').first('n'), 0)
    const o = await t.json('/api/orders', { customer_name: 'a', phone: '0912345678', note: 'x'.repeat(200_000), items: [] })
    assert.equal(o.status, 413)
  })
  test('đăng nhập: trên 10KB bị từ chối', async () => {
    const r = await setup().post('/admin/dang-nhap', { username: 'a', password: 'x'.repeat(20_000) })
    assert.equal(r.status, 413)
  })
  test('yêu cầu bình thường không bị chặn nhầm; import 500 dòng qua được', async () => {
    const t = await loggedIn('staff')
    const rows = Array.from({ length: 500 }, (_, i) => ({ row: i + 2, sku: 'S' + i, name: 'Sản phẩm ' + i, category: 'X', description: 'm'.repeat(200) }))
    assert.equal((await t.json('/admin/api/import/products', { rows })).status, 200)
  })
  test('bài viết 500KB lưu được (dưới 1MB)', async () => {
    const t = await loggedIn('staff')
    assert.equal((await t.post('/admin/bai-viet/luu', { title: 'Dài', body: 'a'.repeat(500_000) })).status, 302)
  })
})

describe('Referrer-Policy cho phân tích truy cập', () => {
  test('không còn "no-referrer" (làm GA / Pixel mất nguồn khách)', async () => {
    const r = await setup().call('/')
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  })
  test('kiểm tra nguồn gửi form vẫn chạy (cùng tên miền gửi đủ Origin)', async () => {
    const t = setup()
    assert.equal((await t.post('/api/quote', { name: 'a', phone: '0912345678' })).status, 303)
  })
})

describe('ảnh và chuyển hướng', () => {
  test('/img không tốn truy vấn bảng redirects (mỗi trang có hàng chục ảnh)', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO redirects (old_path, new_path) VALUES ('/img/a.webp', '/dich')").run()
    const r = await t.call('/img/a.webp')
    assert.equal(r.headers.get('location'), '/no-image.svg', 'không bị chuyển hướng theo bảng redirects')
  })
  test('robots.txt và sitemap.xml cũng bỏ qua redirects', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO redirects (old_path, new_path) VALUES ('/robots.txt', '/x'), ('/sitemap.xml', '/y')").run()
    assert.equal((await t.call('/robots.txt')).status, 200)
    assert.equal((await t.call('/sitemap.xml')).status, 200)
  })
  test('trang thường vẫn chuyển hướng theo bảng', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO redirects (old_path, new_path) VALUES ('/trang-cu', '/moi')").run()
    assert.equal((await t.call('/trang-cu')).status, 301)
  })
})

describe('đơn hàng ghi nguyên khối', () => {
  test('lỗi khi ghi dòng hàng thì không còn đơn "mồ côi"', async () => {
    const t = setup()
    const id = await addProduct(t.db, { sku: 'A', name: 'Hàng', price: 1000 })
    t.db.sqlite.exec('DROP TABLE order_items')
    const r = await t.json('/api/orders', { customer_name: 'Lan', phone: '0912345678', items: [{ id, qty: 1 }] })
    assert.equal(r.status, 500)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM orders').first('n'), 0, 'đơn đã được huỷ cùng giao dịch')
  })
  test('đơn nhiều dòng: mọi dòng gắn đúng đơn vừa tạo', async () => {
    const t = setup()
    const a = await addProduct(t.db, { sku: 'A', name: 'Một', price: 1000 })
    const b = await addProduct(t.db, { sku: 'B', name: 'Hai', price: 2000 })
    await t.json('/api/orders', { customer_name: 'Lan', phone: '0912345678', items: [{ id: a, qty: 1 }, { id: b, qty: 3 }] }, 'POST', { 'cf-connecting-ip': '1.1.1.1' })
    await t.json('/api/orders', { customer_name: 'Hoa', phone: '0987654321', items: [{ id: b, qty: 1 }] }, 'POST', { 'cf-connecting-ip': '2.2.2.2' })
    const rows = (await t.db.prepare('SELECT o.customer_name AS n, COUNT(i.id) AS c, SUM(i.price * i.qty) AS s FROM orders o JOIN order_items i ON i.order_id = o.id GROUP BY o.id ORDER BY o.id').all<{ n: string; c: number; s: number }>()).results
    assert.deepEqual(rows, [{ n: 'Lan', c: 2, s: 7000 }, { n: 'Hoa', c: 1, s: 2000 }])
  })
})

describe('dữ liệu bẩn trong database không làm hỏng trang', () => {
  test('cột images rỗng hoặc hỏng: trang sản phẩm vẫn 200', async () => {
    const t = setup()
    for (const [i, img] of ['', 'không phải json', '{"a":1}', 'null', '[1,2,null]'].entries()) {
      await addProduct(t.db, { sku: 'X' + i, name: 'SP ' + i, slug: 'sp-' + i, images: img })
      assert.equal((await t.call('/san-pham/sp-' + i)).status, 200, JSON.stringify(img))
    }
  })
})

describe('nhập giá', () => {
  test('giá âm hoặc quá lớn bị báo lỗi, không lưu', async () => {
    const t = setup()
    const r = await importProducts(t.db, [
      { row: 2, sku: 'A', name: 'A', category: 'X', price: -5 },
      { row: 3, sku: 'B', name: 'B', category: 'X', price: '99999999999' },
      { row: 4, sku: 'C', name: 'C', category: 'X', price: 0 },
    ])
    assert.equal(r.imported, 1)
    assert.deepEqual(r.errors.map((e) => e.row), [2, 3])
  })
})

describe('tải Google Sheet: lỗi mạng và file quá lớn', () => {
  const real = globalThis.fetch
  afterEach(() => { globalThis.fetch = real })
  const ID = 'abcdefghij0123456789ABC'
  const url = `https://docs.google.com/spreadsheets/d/${ID}/edit`
  test('Google không trả lời / lỗi mạng thì 502, không 500', async () => {
    const t = await loggedIn('staff')
    globalThis.fetch = (async () => { throw new TypeError('network') }) as typeof fetch
    assert.equal((await t.json('/admin/api/sheet', { url })).status, 502)
  })
  test('file trên 15MB bị từ chối', async () => {
    const t = await loggedIn('staff')
    globalThis.fetch = (async () => new Response(new Uint8Array(16 * 1024 * 1024), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })) as typeof fetch
    assert.equal((await t.json('/admin/api/sheet', { url })).status, 400)
  })
  test('có đặt hạn chờ 20 giây (AbortSignal) khi gọi Google', async () => {
    const t = await loggedIn('staff')
    let sig: AbortSignal | undefined
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => { sig = init?.signal as AbortSignal; return new Response('x', { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } }) }) as typeof fetch
    await t.json('/admin/api/sheet', { url })
    assert.ok(sig, 'có signal')
  })
})

describe('dọn bảng rate_limits', () => {
  test('bản ghi hết hạn trên 1 giờ được dọn dần khi có lượt gọi mới', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO rate_limits (k, n, reset_at) VALUES ('cu', 1, 1), ('moi', 1, ?)").bind(Math.floor(Date.now() / 1000) + 600).run()
    const real = Math.random
    Math.random = () => 0
    try { await rateHit(t.db, 'kich-hoat', 60) } finally { Math.random = real }
    const keys = (await t.db.prepare('SELECT k FROM rate_limits ORDER BY k').all<{ k: string }>()).results.map((r) => r.k)
    assert.deepEqual(keys, ['kich-hoat', 'moi'])
  })
  test('không dọn khi chưa tới lượt (không tốn thêm truy vấn)', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO rate_limits (k, n, reset_at) VALUES ('cu', 1, 1)").run()
    const real = Math.random
    Math.random = () => 0.5
    try { await rateHit(t.db, 'x', 60) } finally { Math.random = real }
    assert.equal(await t.db.prepare("SELECT COUNT(*) AS n FROM rate_limits WHERE k = 'cu'").first('n'), 1)
  })
})

describe('trang đơn hàng của khách', () => {
  test('không cho bộ nhớ đệm giữ lại (có tên khách)', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO orders (code, customer_name, phone, total) VALUES ('DHABCDEFGH', 'Lan', '0912345678', 1)").run()
    assert.equal((await t.call('/don-hang/DHABCDEFGH')).headers.get('cache-control'), 'private, no-store')
  })
})

describe('chuyển hướng /admin chưa đăng nhập vẫn đúng với giới hạn dung lượng', () => {
  test('/admin (không dấu gạch cuối) vẫn yêu cầu đăng nhập', async () => assert.equal(loc(await setup().call('/admin')), '/admin/dang-nhap'))
})
