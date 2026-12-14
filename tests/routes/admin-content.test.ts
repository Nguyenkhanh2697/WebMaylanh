import { test, describe, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { loggedIn, fakeR2, setup } from '../helpers/app'
import { addProduct, addFitment } from '../helpers/d1'

type T = Awaited<ReturnType<typeof loggedIn>>
const loc = (r: Response) => r.headers.get('location')
const text = (r: Response) => r.text()

describe('nhập dữ liệu /admin/api/import', () => {
  test('nhập sản phẩm và xe phù hợp, trả số dòng và lỗi', async () => {
    const t = await loggedIn('staff')
    const r = await t.json('/admin/api/import/products', { rows: [{ row: 2, sku: 'A1', name: 'Dàn nóng', category: 'Dàn nóng', price: 1000 }, { row: 3, sku: 'A2' }] })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { imported: 1, errors: [{ row: 3, message: 'Thiếu tên sản phẩm' }] })
    const f = await t.json('/admin/api/import/fitments', { rows: [{ row: 2, group_key: 'A1', make: 'Toyota', model: 'Vios', year_from: 2014 }] })
    assert.deepEqual(await f.json(), { imported: 1, errors: [] })
  })
  test('thân sai dạng thì 400, không 500', async () => {
    const t = await loggedIn('staff')
    for (const body of [null, {}, { rows: 'x' }, { rows: [1, 2] }, { rows: [null] }, { rows: [[1]] }, 'abc', 5]) {
      assert.equal((await t.json('/admin/api/import/products', body)).status, 400, JSON.stringify(body))
      assert.equal((await t.json('/admin/api/import/fitments', body)).status, 400, JSON.stringify(body))
    }
    const raw = await t.call('/admin/api/import/products', { method: 'POST', body: '{hỏng', headers: { ...t.same, 'content-type': 'application/json' } })
    assert.equal(raw.status, 400)
  })
  test('chỉ nhận tối đa 1000 sản phẩm / 2000 xe mỗi lần', async () => {
    const t = await loggedIn('staff')
    const rows = Array.from({ length: 1100 }, (_, i) => ({ row: i + 2, sku: 'S' + i, name: 'SP ' + i, category: 'X' }))
    assert.equal(((await (await t.json('/admin/api/import/products', { rows })).json()) as { imported: number }).imported, 1000)
  })
  test('làm lại chỉ mục tìm kiếm', async () => {
    const t = await loggedIn('staff'); await addProduct(t.db, { sku: 'A', name: 'Lốc' })
    assert.deepEqual(await (await t.json('/admin/api/reindex', {})).json(), { ok: true })
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM products_fts').first('n'), 1)
  })
})

describe('tải Google Sheet /admin/api/sheet', () => {
  const real = globalThis.fetch
  afterEach(() => { globalThis.fetch = real })
  const fake = (calls: string[], type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ok = true) => {
    globalThis.fetch = (async (u: unknown) => { calls.push(String(u)); return new Response('xlsx-bytes', { status: ok ? 200 : 403, headers: { 'content-type': type } }) }) as typeof fetch
  }
  const ID = 'abcdefghij0123456789ABC'

  test('link đúng: máy chủ tải đúng địa chỉ export của Google', async () => {
    const t = await loggedIn('staff'); const calls: string[] = []; fake(calls)
    const r = await t.json('/admin/api/sheet', { url: `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0` })
    assert.equal(r.status, 200)
    assert.equal(await r.text(), 'xlsx-bytes')
    assert.deepEqual(calls, [`https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx`])
  })
  test('chống SSRF: link có tên miền lạ chứa chuỗi docs.google.com vẫn chỉ tải từ Google', async () => {
    const t = await loggedIn('staff'); const calls: string[] = []; fake(calls)
    await t.json('/admin/api/sheet', { url: `http://169.254.169.254/?x=docs.google.com/spreadsheets/d/${ID}` })
    await t.json('/admin/api/sheet', { url: `https://evil.com/docs.google.com/spreadsheets/d/${ID}` })
    for (const c of calls) assert.ok(c.startsWith('https://docs.google.com/spreadsheets/d/'), c)
  })
  test('link không phải Google Sheet thì 400 và không gọi mạng', async () => {
    const t = await loggedIn('staff'); const calls: string[] = []; fake(calls)
    for (const url of ['', 'http://169.254.169.254/latest/meta-data', 'https://evil.com/a', 'file:///etc/passwd', 'https://docs.google.com/document/d/' + ID, 'https://docs.google.com/spreadsheets/d/ngan', null, 123]) {
      assert.equal((await t.json('/admin/api/sheet', { url })).status, 400, String(url))
    }
    assert.equal((await t.json('/admin/api/sheet', {})).status, 400)
    assert.deepEqual(calls, [])
  })
  test('Google không cho đọc (không phải file bảng tính) thì báo hướng dẫn chia sẻ', async () => {
    const t = await loggedIn('staff'); fake([], 'text/html')
    const r = await t.json('/admin/api/sheet', { url: `https://docs.google.com/spreadsheets/d/${ID}/edit` })
    assert.equal(r.status, 400)
    assert.ok(((await r.json()) as { error: string }).error.includes('Chia sẻ'))
  })
  test('Google trả lỗi thì 400', async () => {
    const t = await loggedIn('staff'); fake([], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', false)
    assert.equal((await t.json('/admin/api/sheet', { url: `https://docs.google.com/spreadsheets/d/${ID}/edit` })).status, 400)
  })
})

describe('tải ảnh lên /admin/api/images/:key', () => {
  const put = (t: T, key: string, bytes: number[] | Uint8Array, headers: Record<string, string> = {}) =>
    t.call('/admin/api/images/' + key, { method: 'PUT', body: new Uint8Array(bytes), headers: { ...t.same, ...headers } })
  const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 9, 9]
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]
  const JPG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]

  test('nhận WebP, PNG, JPEG và lưu đúng loại nội dung theo byte thật', async () => {
    const r2 = fakeR2(); const t = await loggedIn('staff', { IMAGES: r2 })
    for (const [k, b, type] of [['a.webp', WEBP, 'image/webp'], ['b.webp', PNG, 'image/png'], ['c.webp', JPG, 'image/jpeg']] as const) {
      assert.equal((await put(t, k, b)).status, 200, k)
      assert.equal(r2.store.get(k)!.httpMetadata!.contentType, type)
    }
  })
  test('từ chối HTML, SVG, văn bản, file rỗng giả đuôi .webp', async () => {
    const r2 = fakeR2(); const t = await loggedIn('staff', { IMAGES: r2 })
    const enc = (s: string) => [...new TextEncoder().encode(s)]
    for (const b of [enc('<html><script>alert(1)</script>'), enc('<svg onload=alert(1)>'), enc('GIF89a'), enc('hello world!!'), [], [1, 2, 3]]) {
      assert.equal((await put(t, 'x.webp', b)).status, 400, JSON.stringify(b).slice(0, 30))
    }
    assert.equal(r2.store.size, 0)
  })
  test('từ chối tên file không an toàn (đường dẫn, đuôi lạ, chữ hoa)', async () => {
    const r2 = fakeR2(); const t = await loggedIn('staff', { IMAGES: r2 })
    for (const k of ['A.webp', 'a.png', 'a.html', 'a b.webp', '..%2Fa.webp', 'a%2Fb.webp', '.webp', 'a.webp.html']) {
      assert.notEqual((await put(t, k, WEBP)).status, 200, k)
    }
    assert.equal(r2.store.size, 0)
  })
  test('ảnh trên 5MB bị từ chối', async () => {
    const r2 = fakeR2(); const t = await loggedIn('staff', { IMAGES: r2 })
    const big = new Uint8Array(5 * 1024 * 1024 + 1); big.set(WEBP)
    assert.equal((await put(t, 'big.webp', big)).status, 400)
  })
  test('chưa bật R2 thì 503', async () => {
    const t = await loggedIn('staff')
    assert.equal((await put(t, 'a.webp', WEBP)).status, 503)
  })
  test('gửi từ web khác bị chặn', async () => {
    const r2 = fakeR2(); const t = await loggedIn('staff', { IMAGES: r2 })
    const r = await t.call('/admin/api/images/a.webp', { method: 'PUT', body: new Uint8Array(WEBP), headers: { origin: 'https://evil.com' } })
    assert.equal(r.status, 403)
  })
  test('ảnh tải lên xem được qua /img/ và gắn nosniff', async () => {
    const r2 = fakeR2(); const t = await loggedIn('staff', { IMAGES: r2 })
    await put(t, 'a.webp', WEBP)
    const r = await t.call('/img/a.webp')
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
  })
})

describe('bài viết', () => {
  const save = (t: T, f: Record<string, string>) => t.post('/admin/bai-viet/luu', f)
  test('viết bài mới: slug tự theo tiêu đề, xem được công khai khi hiện', async () => {
    const t = await loggedIn('staff')
    const r = await save(t, { title: 'Dấu hiệu lốc lạnh hỏng', body: '## Một\n\nHai', published: '1', tag: 'Kỹ thuật' })
    assert.equal(loc(r), '/admin/bai-viet/1?m=luu')
    const p = (await t.db.prepare('SELECT * FROM posts').first<Record<string, unknown>>())!
    assert.equal(p.slug, 'dau-hieu-loc-lanh-hong')
    assert.equal(p.published, 1)
    assert.equal((await t.call('/bai-viet/dau-hieu-loc-lanh-hong')).status, 200)
  })
  test('thiếu tiêu đề hoặc nội dung thì không lưu', async () => {
    const t = await loggedIn('staff')
    assert.equal(loc(await save(t, { title: '', body: 'x' })), '/admin/bai-viet/moi?m=thieu')
    assert.equal(loc(await save(t, { title: 'x', body: '  ' })), '/admin/bai-viet/moi?m=thieu')
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM posts').first('n'), 0)
  })
  test('không tick "Hiện trên web" thì bài ẩn, khách không xem được', async () => {
    const t = await loggedIn('staff')
    await save(t, { title: 'Bài nháp', body: 'x' })
    assert.equal(await t.db.prepare('SELECT published FROM posts').first('published'), 0)
    assert.equal((await t.call('/bai-viet/bai-nhap')).status, 404)
  })
  test('trùng đường dẫn thì thêm -2, -3', async () => {
    const t = await loggedIn('staff')
    for (let i = 0; i < 3; i++) await save(t, { title: 'Cùng tiêu đề', body: 'x' })
    const slugs = (await t.db.prepare('SELECT slug FROM posts ORDER BY id').all<{ slug: string }>()).results.map((r) => r.slug)
    assert.deepEqual(slugs, ['cung-tieu-de', 'cung-tieu-de-2', 'cung-tieu-de-3'])
  })
  test('sửa bài giữ nguyên đường dẫn của chính nó, không đổi thành -2', async () => {
    const t = await loggedIn('staff')
    await save(t, { title: 'Bài một', body: 'x', slug: 'bai-mot' })
    await save(t, { id: '1', title: 'Bài một sửa', body: 'y', slug: 'bai-mot', published: '1' })
    const p = (await t.db.prepare('SELECT * FROM posts').first<Record<string, unknown>>())!
    assert.equal(p.slug, 'bai-mot')
    assert.equal(p.title, 'Bài một sửa')
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM posts').first('n'), 1)
  })
  test('không dùng được tiền tố "trang-" (dành cho trang chính sách)', async () => {
    const t = await loggedIn('staff')
    await save(t, { title: 'x', body: 'y', slug: 'trang-ho-tro' })
    assert.ok(!(await t.db.prepare('SELECT slug FROM posts').first<string>('slug') as string).startsWith('trang-'))
  })
  test('không sửa hoặc xoá được trang chính sách qua quản trị bài viết', async () => {
    const t = await loggedIn('staff')
    await t.db.prepare("INSERT INTO posts (slug, title, body, published) VALUES ('trang-ho-tro', 'Hỗ trợ', 'nội dung gốc', 1)").run()
    await save(t, { id: '1', title: 'Bị đổi', body: 'bị đổi', slug: 'bat-ky' })
    await t.post('/admin/bai-viet/1/xoa', {})
    const p = (await t.db.prepare('SELECT * FROM posts').first<Record<string, string>>())!
    assert.equal(p.title, 'Hỗ trợ')
    assert.equal(p.slug, 'trang-ho-tro')
    assert.equal(loc(await t.call('/admin/bai-viet/1')), '/admin/bai-viet')
    assert.ok(!(await text(await t.call('/admin/bai-viet'))).includes('Hỗ trợ'))
  })
  test('xoá bài', async () => {
    const t = await loggedIn('staff')
    await save(t, { title: 'Bài', body: 'x' })
    assert.equal(loc(await t.post('/admin/bai-viet/1/xoa', {})), '/admin/bai-viet?m=xoa')
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM posts').first('n'), 0)
  })
  test('tiêu đề, tóm tắt bị cắt độ dài', async () => {
    const t = await loggedIn('staff')
    await save(t, { title: 'T'.repeat(500), body: 'x', excerpt: 'E'.repeat(900) })
    const p = (await t.db.prepare('SELECT title, excerpt FROM posts').first<{ title: string; excerpt: string }>())!
    assert.equal(p.title.length, 200)
    assert.equal(p.excerpt.length, 300)
  })
  test('trang danh sách và soạn bài mở được; id lạ về danh sách', async () => {
    const t = await loggedIn('staff')
    await save(t, { title: 'Bài', body: 'x' })
    for (const p of ['/admin/bai-viet', '/admin/bai-viet/moi', '/admin/bai-viet/1']) assert.equal((await t.call(p)).status, 200, p)
    assert.equal(loc(await t.call('/admin/bai-viet/999')), '/admin/bai-viet')
  })
  test('tiêu đề có HTML được mã hoá trong trang quản trị', async () => {
    const t = await loggedIn('staff')
    await save(t, { title: '<img src=x onerror=alert(1)>', body: 'x' })
    for (const p of ['/admin/bai-viet', '/admin/bai-viet/1']) assert.ok(!(await text(await t.call(p))).includes('<img src=x onerror'), p)
  })
  test('xem trước dựng đúng và mã hoá HTML', async () => {
    const t = await loggedIn('staff')
    const r = await t.json('/admin/api/post-preview', { body: '## Tiêu đề\n\n<script>alert(1)</script>' })
    const h = await text(r)
    assert.ok(h.includes('<h2>Tiêu đề</h2>'))
    assert.ok(!h.includes('<script>'))
    assert.ok((await text(await t.json('/admin/api/post-preview', {}))).includes('Chưa có nội dung'))
    assert.equal((await t.call('/admin/api/post-preview', { method: 'POST', body: 'hỏng', headers: { ...t.same, 'content-type': 'application/json' } })).status, 200)
  })
})

describe('thông tin cửa hàng', () => {
  const all = { PHONE: '0911 222 333', ZALO: '0911222333', EMAIL: 'Moi@Shop.vn', ADDRESS: 'Số 1 phố Mới', FACEBOOK_URL: 'facebook.com/shop', YOUTUBE_URL: '', TIKTOK_URL: '' }
  test('lưu hợp lệ: web đổi theo ngay trong chân trang', async () => {
    const t = await loggedIn('staff')
    assert.equal(loc(await t.post('/admin/thong-tin', all)), '/admin/thong-tin?m=ok')
    const h = await text(await t.call('/'))
    assert.ok(h.includes('0911222333') || h.includes('0911 222 333') || h.includes('091 122 2333'), 'hiện hotline mới')
    assert.ok(h.includes('moi@shop.vn') && h.includes('Số 1 phố Mới') && h.includes('https://facebook.com/shop'))
  })
  test('sai dữ liệu thì 400, báo từng ô, không lưu', async () => {
    const t = await loggedIn('staff')
    const r = await t.post('/admin/thong-tin', { ...all, PHONE: '123', EMAIL: 'sai', FACEBOOK_URL: 'https://evil.com' })
    assert.equal(r.status, 400)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM settings').first('n'), 0)
  })
  test('ô nhập có HTML bị mã hoá khi hiện lại', async () => {
    const t = await loggedIn('staff')
    const r = await t.post('/admin/thong-tin', { ...all, ADDRESS: '"><script>alert(1)</script>', PHONE: 'x' })
    assert.ok(!(await text(r)).includes('<script>alert(1)</script>'))
  })
  test('địa chỉ có HTML được lưu nhưng không chạy trên trang khách', async () => {
    const t = await loggedIn('staff')
    await t.post('/admin/thong-tin', { ...all, ADDRESS: '<script>alert(1)</script>' })
    assert.ok(!(await text(await t.call('/'))).includes('<script>alert(1)</script>'))
  })
  test('chỉ lưu các khoá cho phép, không đè được khoá bí mật', async () => {
    const t = await loggedIn('staff')
    await t.post('/admin/thong-tin', { ...all, SESSION_SECRET: 'hack', BANK_ACCOUNT: '1' })
    const keys = (await t.db.prepare('SELECT k FROM settings').all<{ k: string }>()).results.map((r) => r.k)
    assert.ok(!keys.includes('SESSION_SECRET') && !keys.includes('BANK_ACCOUNT'))
  })
  test('lưu lại giá trị cũ không làm đổi người sửa/ngày sửa', async () => {
    const t = await loggedIn('staff')
    await t.post('/admin/thong-tin', all)
    const before = await t.db.prepare('SELECT updated_by FROM settings WHERE k = ?').bind('PHONE').first('updated_by')
    await t.post('/admin/thong-tin', all)
    assert.equal(await t.db.prepare('SELECT updated_by FROM settings WHERE k = ?').bind('PHONE').first('updated_by'), before)
  })
  test('trang mở được và hiện giá trị đang dùng', async () => {
    const t = await loggedIn('staff')
    assert.ok((await text(await t.call('/admin/thong-tin'))).includes('0963916379'))
  })
})

describe('sản phẩm, sắp xếp, nhập dữ liệu (giao diện)', () => {
  test('danh sách sản phẩm: tìm, lọc nhanh, mã hoá HTML', async () => {
    const t = await loggedIn('staff')
    await addProduct(t.db, { sku: 'A1', name: 'Alpha', category: 'Nhóm', price: 1000, images: '["a.webp"]' })
    await addProduct(t.db, { sku: 'B1', name: 'Beta <b>x</b>', category: 'Nhóm', price: null, status: 'Hết hàng' })
    let h = await text(await t.call('/admin/san-pham'))
    assert.ok(h.includes('Alpha') && h.includes('Beta &lt;b&gt;x&lt;/b&gt;'))
    h = await text(await t.call('/admin/san-pham?q=A1'))
    assert.ok(h.includes('Alpha') && !h.includes('Beta'))
    h = await text(await t.call('/admin/san-pham?loc=het-hang'))
    assert.ok(h.includes('Beta') && !h.includes('Alpha'))
    h = await text(await t.call('/admin/san-pham?loc=lien-he'))
    assert.ok(h.includes('Beta') && !h.includes('Alpha'))
    h = await text(await t.call('/admin/san-pham?loc=chua-anh'))
    assert.ok(h.includes('Beta') && !h.includes('Alpha'))
    h = await text(await t.call('/admin/san-pham?loc=chua-xe'))
    assert.ok(h.includes('Beta') && h.includes('Alpha'))
    await addFitment(t.db, { group_key: 'A1', make: 'Toyota', model: 'Vios', year_from: 2014 })
    h = await text(await t.call('/admin/san-pham?loc=chua-xe'))
    assert.ok(!h.includes('Alpha') && h.includes('Beta'))
  })
  test('tham số lọc lạ / ký tự SQL không lỗi', async () => {
    const t = await loggedIn('staff')
    for (const qs of ["q=' OR 1=1 --", 'loc=__proto__', 'loc=x', 'q=%25']) assert.equal((await t.call('/admin/san-pham?' + qs)).status, 200, qs)
  })
  test('sắp xếp trang chủ: lưu thứ tự, bỏ số không hợp lệ', async () => {
    const t = await loggedIn('staff')
    await addProduct(t.db, { sku: 'A', name: 'Một', slug: 'mot' })
    await addProduct(t.db, { sku: 'B', name: 'Hai', slug: 'hai' })
    await addProduct(t.db, { sku: 'C', name: 'Ba', slug: 'ba' })
    await addProduct(t.db, { sku: 'D', name: 'Bốn', slug: 'bon' })
    const r = await t.post('/admin/sap-xep', { 'ord:mot': '3', 'ord:hai': '99999', 'ord:ba': 'abc', 'ord:bon': '-2', khac: '5' })
    assert.equal(loc(r), '/admin/sap-xep?ok=1')
    const o = Object.fromEntries((await t.db.prepare('SELECT slug, home_order FROM products').all<{ slug: string; home_order: number | null }>()).results.map((r) => [r.slug, r.home_order]))
    assert.deepEqual(o, { mot: 3, hai: 9999, ba: null, bon: null })
    assert.equal((await t.call('/admin/sap-xep?ok=1')).status, 200)
  })
  test('sắp xếp: để trống xoá thứ tự đã đặt', async () => {
    const t = await loggedIn('staff')
    await addProduct(t.db, { sku: 'A', name: 'Một', slug: 'mot', home_order: 5 })
    await t.post('/admin/sap-xep', { 'ord:mot': '' })
    assert.equal(await t.db.prepare('SELECT home_order FROM products').first('home_order'), null)
  })
  test('trang Nhập dữ liệu có nút nhập Google Sheet; link cũ chuyển 301', async () => {
    const t = await loggedIn('staff')
    const h = await text(await t.call('/admin/nhap-du-lieu'))
    assert.ok(h.includes('sheet-import') && h.includes('/admin-import.js'))
    const a = await t.call('/admin/nhap-excel')
    assert.equal(a.status, 301)
    assert.equal(loc(a), '/admin/nhap-du-lieu')
    assert.equal(loc(await t.call('/admin/anh')), '/admin/nhap-du-lieu#anh')
  })
  test('trang Nhập dữ liệu báo chưa bật kho ảnh khi thiếu R2', async () => {
    const t = await loggedIn('staff')
    assert.ok((await text(await t.call('/admin/nhap-du-lieu'))).includes('chưa bật'))
    const t2 = await loggedIn('staff', { IMAGES: fakeR2() })
    assert.ok(!(await text(await t2.call('/admin/nhap-du-lieu'))).includes('Kho ảnh trên Cloudflare chưa bật'))
  })
})

describe('tài nguyên tĩnh dùng bởi CSP', () => {
  test('trang quản trị và trang khách nạp script từ file, không nhúng', async () => {
    const t = await loggedIn('staff')
    for (const p of ['/admin', '/admin/san-pham', '/admin/tai-khoan', '/admin/bai-viet/moi', '/admin/nhap-du-lieu', '/admin/thong-tin', '/admin/don-hang']) {
      const h = await text(await t.call(p))
      assert.equal([...h.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].length, 0, p + ' còn script nhúng')
      assert.ok(!/\son(click|change|submit)=/i.test(h), p + ' còn onclick/onchange/onsubmit')
    }
  })
  test('form xoá dùng data-confirm, ô chọn quyền dùng data-autosubmit', async () => {
    const t = await loggedIn('manager')
    await t.db.prepare("INSERT INTO admins (username, pass_hash, salt, role) VALUES ('b@t.vn', 'x', 'y', 'staff')").run()
    const h = await text(await t.call('/admin/tai-khoan'))
    assert.ok(h.includes('data-confirm=') && h.includes('data-autosubmit'))
    void setup
  })
})
