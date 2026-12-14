import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../helpers/app'
import { addProduct, addFitment } from '../helpers/d1'
import { rebuildSearchIndex } from '../../src/lib/search'

const seed = async (t: ReturnType<typeof setup>) => {
  const a = await addProduct(t.db, { sku: 'A1', name: 'Dàn nóng Accent', slug: 'dan-nong-accent', price: 1_500_000, brand: 'Denso', origin: 'Nhật', vehicle_group: 'ACC' })
  const b = await addProduct(t.db, { sku: 'B1', name: 'Lốc Innova', slug: 'loc-innova', price: null })
  const c = await addProduct(t.db, { sku: 'C1', name: 'Quạt hết hàng', slug: 'quat-het', price: 500_000, status: 'Hết hàng' })
  await addFitment(t.db, { group_key: 'ACC', make: 'Hyundai', model: 'Accent', year_from: 2011, year_to: 2017, engine: '1.4; 1.6' })
  await addFitment(t.db, { group_key: 'ACC', make: 'Hyundai', model: 'Elantra', year_from: 2015, engine: 'Tất cả' })
  await rebuildSearchIndex(t.db)
  return { a, b, c }
}
const order = (over: Record<string, unknown> = {}) => ({ customer_name: 'Lan', phone: '0912 345 678', items: [{ id: 1, qty: 2 }], ...over })

describe('GET /api/models, /api/engines', () => {
  test('dòng xe theo hãng, có cache', async () => {
    const t = setup(); await seed(t)
    const r = await t.call('/api/models?make=Hyundai')
    assert.deepEqual(await r.json(), ['Accent', 'Elantra'])
    assert.match(r.headers.get('cache-control')!, /max-age=300/)
  })
  test('thiếu hãng ra mảng rỗng', async () => {
    const t = setup(); await seed(t)
    assert.deepEqual(await (await t.call('/api/models')).json(), [])
    assert.deepEqual(await (await t.call('/api/engines')).json(), [])
  })
  test('động cơ tách ô "1.4; 1.6", bỏ "Tất cả", không trùng', async () => {
    const t = setup(); await seed(t)
    assert.deepEqual(await (await t.call('/api/engines?make=Hyundai')).json(), ['1.4', '1.6'])
    assert.deepEqual(await (await t.call('/api/engines?make=Hyundai&model=Elantra')).json(), [])
  })
  test('ký tự SQL trong tham số không gây lỗi', async () => {
    const t = setup(); await seed(t)
    const r = await t.call("/api/models?make=' OR 1=1 --")
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), [])
  })
})

describe('GET /api/search', () => {
  test('tìm theo từ khoá', async () => {
    const t = setup(); await seed(t)
    const j = await (await t.call('/api/search?q=accent')).json() as { hits: { slug: string }[]; total: number }
    assert.deepEqual(j.hits.map((h) => h.slug), ['dan-nong-accent'])
    assert.equal(j.total, 1)
  })
  test('tham số rác không gây lỗi 500', async () => {
    const t = setup(); await seed(t)
    for (const qs of ['year=abc', 'page=-5', 'page=abc', 'q=%00', 'make=' + 'a'.repeat(5000)]) assert.equal((await t.call('/api/search?' + qs)).status, 200, qs)
  })
})

describe('GET /api/vin', () => {
  test('giải mã số khung', async () => {
    const t = setup()
    const j = await (await t.call('/api/vin?v=KMHCT41BAGU123456')).json() as { kind: string; vin: string }
    assert.equal(j.kind, 'vin17')
  })
  test('quá 60 lần / 10 phút / IP thì 429, IP khác vẫn dùng được', async () => {
    const t = setup()
    for (let i = 0; i < 60; i++) assert.equal((await t.call('/api/vin?v=abcd')).status, 200)
    assert.equal((await t.call('/api/vin?v=abcd')).status, 429)
    assert.equal((await t.call('/api/vin?v=abcd', { headers: { 'cf-connecting-ip': '8.8.8.8' } })).status, 200)
  })
  test('bị ẩn (HIDE=vin) thì 404', async () => assert.equal((await setup({ HIDE: 'vin' }).call('/api/vin?v=abcd')).status, 404))
})

describe('POST /api/orders', () => {
  test('tạo đơn: giá lấy từ DB, bỏ qua giá client gửi', async () => {
    const t = setup(); const { a } = await seed(t)
    const r = await t.json('/api/orders', order({ items: [{ id: a, qty: 2, price: 1 }] }))
    assert.equal(r.status, 200)
    const { code } = await r.json() as { code: string }
    assert.match(code, /^DH[2-9A-HJ-NP-Z]{8}$/, 'mã đơn ngẫu nhiên, không có 0 O 1 I')
    const o = (await t.db.prepare('SELECT * FROM orders').first<Record<string, unknown>>())!
    assert.equal(o.total, 3_000_000)
    assert.equal(o.phone, '0912345678', 'số điện thoại bỏ khoảng trắng')
    assert.equal(o.status, 'Chờ thanh toán')
    const it = (await t.db.prepare('SELECT * FROM order_items').first<Record<string, unknown>>())!
    assert.equal(it.price, 1_500_000)
    assert.equal(it.qty, 2)
    assert.equal(it.variant, 'Denso – Nhật')
    assert.equal(it.sku, 'A1')
  })
  test('chế độ báo giá: món chưa có giá vẫn đặt được, lưu giá 0', async () => {
    const t = setup(); const { b } = await seed(t)
    const r = await t.json('/api/orders', order({ items: [{ id: b, qty: 1 }] }))
    assert.equal(r.status, 200)
    assert.equal(await t.db.prepare('SELECT total FROM orders').first('total'), 0)
    assert.equal(await t.db.prepare('SELECT price FROM order_items').first('price'), 0)
  })
  test('chế độ pay: món chưa có giá bị từ chối', async () => {
    const t = setup({ CHECKOUT_MODE: 'pay' }); const { b } = await seed(t)
    const r = await t.json('/api/orders', order({ items: [{ id: b, qty: 1 }] }))
    assert.equal(r.status, 400)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM orders').first('n'), 0)
  })
  test('món hết hàng bị từ chối, không tạo đơn dở', async () => {
    const t = setup(); const { a, c } = await seed(t)
    const r = await t.json('/api/orders', order({ items: [{ id: a, qty: 1 }, { id: c, qty: 1 }] }))
    assert.equal(r.status, 400)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM orders').first('n'), 0)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM order_items').first('n'), 0)
  })
  test('sản phẩm không tồn tại bị từ chối', async () => {
    const t = setup(); await seed(t)
    assert.equal((await t.json('/api/orders', order({ items: [{ id: 99999, qty: 1 }] }))).status, 400)
  })
  test('thiếu tên hoặc số điện thoại ngắn', async () => {
    const t = setup(); const { a } = await seed(t)
    assert.equal((await t.json('/api/orders', order({ customer_name: '  ', items: [{ id: a, qty: 1 }] }))).status, 400)
    assert.equal((await t.json('/api/orders', order({ phone: '123', items: [{ id: a, qty: 1 }] }))).status, 400)
    assert.equal((await t.json('/api/orders', order({ phone: null, items: [{ id: a, qty: 1 }] }))).status, 400)
  })
  test('giỏ trống hoặc sai dạng không gây 500', async () => {
    const t = setup(); await seed(t)
    const bad = [[], null, 'abc', 5, {}, [null], [1], [{}], [{ id: 'x', qty: 1 }], [{ id: 1, qty: 0 }], [{ id: 1, qty: -1 }], [{ id: 1, qty: 100 }], [{ id: 1, qty: 1.5 }], [{ id: 1.5, qty: 1 }]]
    for (const [i, items] of bad.entries()) {
      // mỗi lần một IP khác để không dính giới hạn 10 đơn / 10 phút
      const r = await t.json('/api/orders', order({ items }), 'POST', { 'cf-connecting-ip': `9.9.9.${i}` })
      assert.equal(r.status, 400, JSON.stringify(items))
    }
  })
  test('thân yêu cầu không phải JSON thì 400', async () => {
    const t = setup()
    const r = await t.call('/api/orders', { method: 'POST', body: 'không phải json', headers: { ...t.same, 'content-type': 'application/json' } })
    assert.equal(r.status, 400)
  })
  test('cắt độ dài các ô nhập', async () => {
    const t = setup(); const { a } = await seed(t)
    await t.json('/api/orders', order({ customer_name: 'x'.repeat(500), address: 'y'.repeat(900), note: 'z'.repeat(9000), items: [{ id: a, qty: 1 }] }))
    const o = (await t.db.prepare('SELECT * FROM orders').first<{ customer_name: string; address: string; note: string }>())!
    assert.equal(o.customer_name.length, 100)
    assert.ok(o.address.length <= 300)
    assert.ok(o.note.length <= 2000)
  })
  test('tối đa 50 dòng hàng', async () => {
    const t = setup(); const { a } = await seed(t)
    await t.json('/api/orders', order({ items: Array.from({ length: 80 }, () => ({ id: a, qty: 1 })) }))
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM order_items').first('n'), 50)
  })
  test('ô bẫy website có chữ thì từ chối, không tạo đơn', async () => {
    const t = setup(); const { a } = await seed(t)
    const r = await t.json('/api/orders', order({ website: 'http://spam', items: [{ id: a, qty: 1 }] }))
    assert.equal(r.status, 400)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM orders').first('n'), 0)
  })
  test('quá 10 đơn / 10 phút / IP thì 429', async () => {
    const t = setup(); const { a } = await seed(t)
    for (let i = 0; i < 10; i++) assert.equal((await t.json('/api/orders', order({ items: [{ id: a, qty: 1 }] }))).status, 200)
    assert.equal((await t.json('/api/orders', order({ items: [{ id: a, qty: 1 }] }))).status, 429)
    assert.equal((await t.json('/api/orders', order({ items: [{ id: a, qty: 1 }] }), 'POST', { 'cf-connecting-ip': '5.5.5.5' })).status, 200)
  })
  test('gửi từ web khác bị chặn 403', async () => {
    const t = setup(); const { a } = await seed(t)
    const r = await t.call('/api/orders', { method: 'POST', body: JSON.stringify(order({ items: [{ id: a, qty: 1 }] })), headers: { origin: 'https://evil.com', 'content-type': 'application/json' } })
    assert.equal(r.status, 403)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM orders').first('n'), 0)
  })
  test('giỏ hàng bị ẩn (HIDE=cart) thì 404', async () => {
    const t = setup({ HIDE: 'cart' }); const { a } = await seed(t)
    assert.equal((await t.json('/api/orders', order({ items: [{ id: a, qty: 1 }] }))).status, 404)
  })
  test('hai đơn liên tiếp có mã khác nhau', async () => {
    const t = setup(); const { a } = await seed(t)
    const c1 = ((await (await t.json('/api/orders', order({ items: [{ id: a, qty: 1 }] }))).json()) as { code: string }).code
    const c2 = ((await (await t.json('/api/orders', order({ items: [{ id: a, qty: 1 }] }))).json()) as { code: string }).code
    assert.notEqual(c1, c2)
  })
})

describe('POST /api/quote', () => {
  const form = (o: Record<string, string> = {}) => ({ name: 'Lan', phone: '0912345678', vehicle: 'Vios 2018', message: 'Cần dàn nóng', ...o })

  test('lưu yêu cầu rồi chuyển về trang cảm ơn', async () => {
    const t = setup()
    const r = await t.post('/api/quote', form({ product_sku: 'A1', vin: 'kmhct41bagu123456' }))
    assert.equal(r.status, 303)
    assert.equal(r.headers.get('location'), '/yeu-cau-bao-gia?ok=1')
    const q = (await t.db.prepare('SELECT * FROM quote_requests').first<Record<string, string>>())!
    assert.equal(q.name, 'Lan')
    assert.equal(q.vehicle, 'Vios 2018 · Số khung: KMHCT41BAGU123456')
    assert.equal(q.product_sku, 'A1')
    assert.equal(q.status, 'Mới')
  })
  test('thiếu tên hoặc số điện thoại (dưới 9 chữ số) thì 400', async () => {
    const t = setup()
    assert.equal((await t.post('/api/quote', form({ name: '' }))).status, 400)
    assert.equal((await t.post('/api/quote', form({ phone: '' }))).status, 400)
    assert.equal((await t.post('/api/quote', form({ phone: 'abc' }))).status, 400)
    assert.equal((await t.post('/api/quote', form({ phone: '12345' }))).status, 400)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM quote_requests').first('n'), 0)
  })
  test('cho phép số điện thoại có dấu cách, chấm, +84', async () => {
    const t = setup()
    assert.equal((await t.post('/api/quote', form({ phone: '+84 912.345.678' }))).status, 303)
  })
  test('ô bẫy: giả vờ thành công nhưng không lưu', async () => {
    const t = setup()
    const r = await t.post('/api/quote', form({ website: 'spam' }))
    assert.equal(r.status, 303)
    assert.equal(r.headers.get('location'), '/yeu-cau-bao-gia?ok=1')
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM quote_requests').first('n'), 0)
  })
  test('quá 8 yêu cầu / 10 phút / IP thì báo thử lại, không lưu thêm', async () => {
    const t = setup()
    for (let i = 0; i < 8; i++) assert.equal((await t.post('/api/quote', form())).headers.get('location'), '/yeu-cau-bao-gia?ok=1')
    const r = await t.post('/api/quote', form())
    assert.equal(r.headers.get('location'), '/yeu-cau-bao-gia?loi=nhieu')
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM quote_requests').first('n'), 8)
  })
  test('cắt độ dài tin nhắn', async () => {
    const t = setup()
    await t.post('/api/quote', form({ message: 'm'.repeat(5000), vehicle: 'v'.repeat(900) }))
    const q = (await t.db.prepare('SELECT * FROM quote_requests').first<{ message: string; vehicle: string }>())!
    assert.equal(q.message.length, 2000)
    assert.equal(q.vehicle.length, 200)
  })
  test('gửi từ web khác bị chặn', async () => {
    const t = setup()
    const r = await t.call('/api/quote', { method: 'POST', body: new URLSearchParams(form()), headers: { origin: 'https://evil.com' } })
    assert.equal(r.status, 403)
  })
  test('đưa mã HTML vào được lưu nguyên, trang quản trị mã hoá khi hiển thị', async () => {
    const t = setup()
    await t.post('/api/quote', form({ name: '<script>alert(1)</script>' }))
    assert.equal(await t.db.prepare('SELECT name FROM quote_requests').first('name'), '<script>alert(1)</script>')
  })
})

describe('đường dẫn /api không tồn tại', () => {
  test('trả JSON 404', async () => {
    const r = await setup().call('/api/khong-co')
    assert.equal(r.status, 404)
    assert.deepEqual(await r.json(), { error: 'Không tìm thấy' })
  })
})
