import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { imageKey, importProducts, importFitments } from '../../src/lib/importer'
import { createDb } from '../helpers/d1'

describe('imageKey', () => {
  test('tên file ảnh thành key chữ thường không dấu đuôi .webp', () => {
    assert.equal(imageKey('Dàn Nóng 01.JPG'), 'dan-nong-01.webp')
    assert.equal(imageKey('abc.png'), 'abc.webp')
  })
  test('không có đuôi vẫn được; chỉ cắt đuôi cuối', () => {
    assert.equal(imageKey('abc'), 'abc.webp')
    assert.equal(imageKey('a.b.c.jpg'), 'a-b-c.webp')
  })
  test('khớp với cách trình duyệt đặt tên khi tải ảnh lên (admin-images.js toKey)', () => {
    // toKey ở trình duyệt: bỏ dấu, chữ thường, ký tự lạ thành "-", đuôi .webp
    assert.equal(imageKey('Lốc Denso (12V) #3.jpeg'), 'loc-denso-12v-3.webp')
  })
})

const P = (row: number, o: Record<string, unknown> = {}) => ({ row, sku: 'SKU' + row, name: 'Dàn nóng ' + row, category: 'Dàn nóng', ...o })

describe('importProducts', () => {
  test('thêm sản phẩm hợp lệ, mặc định Còn hàng, slug theo tên', async () => {
    const db = createDb()
    const r = await importProducts(db, [P(2, { price: '2.500.000', brand: ' Denso ', images: 'A b.jpg; c.png' })])
    assert.deepEqual(r, { imported: 1, errors: [] })
    const p = (await db.prepare('SELECT * FROM products').first<Record<string, unknown>>())!
    assert.equal(p.slug, 'dan-nong-2')
    assert.equal(p.price, 2500000)
    assert.equal(p.brand, 'Denso')
    assert.equal(p.status, 'Còn hàng')
    assert.equal(p.images, '["a-b.webp","c.webp"]')
    assert.equal(p.vehicle_group, null)
  })
  test('giá nhận nhiều kiểu: số, chuỗi có chấm, "đ", để trống = Liên hệ', async () => {
    const db = createDb()
    await importProducts(db, [P(2, { price: 1000000 }), P(3, { price: '1,500,000 đ' }), P(4, { price: '' }), P(5, {})])
    const rows = (await db.prepare('SELECT sku, price FROM products ORDER BY sku').all<{ sku: string; price: number | null }>()).results
    assert.deepEqual(rows.map((r) => r.price), [1000000, 1500000, null, null])
  })
  test('báo lỗi từng dòng và vẫn nhập các dòng tốt', async () => {
    const db = createDb()
    const r = await importProducts(db, [
      P(2),
      { row: 3, name: 'Thiếu mã', category: 'X' },
      { row: 4, sku: 'S4', category: 'X' },
      { row: 5, sku: 'S5', name: 'Thiếu danh mục' },
      P(6, { price: 'abc' }),
      P(7, { status: 'Lạ' }),
      P(2),
    ])
    assert.equal(r.imported, 1)
    assert.deepEqual(r.errors.map((e) => e.row).sort((a, b) => a - b), [2, 3, 4, 5, 6, 7])
    assert.ok(r.errors.find((e) => e.row === 6)!.message.includes('Giá'))
    assert.ok(r.errors.find((e) => e.row === 7)!.message.includes('Tình trạng'))
    assert.ok(r.errors.find((e) => e.row === 2)!.message.includes('Trùng mã'))
  })
  test('bỏ qua dòng trống hoàn toàn (không có mã lẫn tên)', async () => {
    const db = createDb()
    assert.deepEqual(await importProducts(db, [{ row: 2 }, { row: 3, sku: ' ', name: '' }]), { imported: 0, errors: [] })
  })
  test('nhập lại cùng mã thì cập nhật, không nhân đôi', async () => {
    const db = createDb()
    await importProducts(db, [P(2, { price: 100 })])
    await importProducts(db, [P(2, { price: 200, name: 'Tên mới' })])
    const rows = (await db.prepare('SELECT name, price, slug FROM products').all<{ name: string; price: number; slug: string }>()).results
    assert.equal(rows.length, 1)
    assert.equal(rows[0].price, 200)
    assert.equal(rows[0].slug, 'ten-moi')
  })
  test('nhập lại với ô ảnh trống thì giữ ảnh cũ', async () => {
    const db = createDb()
    await importProducts(db, [P(2, { images: 'a.jpg' })])
    await importProducts(db, [P(2, { images: '' })])
    assert.equal((await db.prepare('SELECT images FROM products').first('images')), '["a.webp"]')
    await importProducts(db, [P(2, { images: 'b.jpg' })])
    assert.equal((await db.prepare('SELECT images FROM products').first('images')), '["b.webp"]')
  })
  test('nhập 250 dòng (chia lô) đủ cả', async () => {
    const db = createDb()
    const r = await importProducts(db, Array.from({ length: 250 }, (_, i) => P(i + 2)))
    assert.equal(r.imported, 250)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM products').first('n'), 250)
  })
  test('ký tự SQL trong dữ liệu được lưu nguyên, không chạy', async () => {
    const db = createDb()
    await importProducts(db, [P(2, { name: "x'); DROP TABLE products;--" })])
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM products').first('n'), 1)
  })
})

describe('importFitments', () => {
  const setupDb = async () => {
    const db = createDb()
    await importProducts(db, [P(2, { sku: 'G1' }), P(3, { sku: 'G2', vehicle_group: 'GRP' })])
    return db
  }
  const F = (row: number, o: Record<string, unknown> = {}) => ({ row, group_key: 'G1', make: 'Toyota', model: 'Vios', year_from: 2014, ...o })

  test('nhập xe phù hợp theo mã sản phẩm hoặc mã nhóm', async () => {
    const db = await setupDb()
    const r = await importFitments(db, [F(2), F(3, { group_key: 'GRP', make: 'Honda', model: 'City' })])
    assert.deepEqual(r, { imported: 2, errors: [] })
  })
  test('ô "Vios; Yaris" tách thành 2 dòng xe', async () => {
    const db = await setupDb()
    const r = await importFitments(db, [F(2, { model: 'Vios; Yaris' })])
    assert.equal(r.imported, 2)
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM fitments').first('n'), 2)
  })
  test('nhiên liệu chuẩn hoá: "Xăng 1.4" -> Xăng, "Dầu diesel" -> Dầu', async () => {
    const db = await setupDb()
    await importFitments(db, [F(2, { fuel: 'Xăng 1.4' }), F(3, { fuel: 'Dầu diesel', model: 'Hilux' }), F(4, { fuel: 'Điện', model: 'Z' }), F(5, { model: 'Q' })])
    const fuels = (await db.prepare('SELECT fuel FROM fitments ORDER BY id').all<{ fuel: string | null }>()).results.map((r) => r.fuel)
    assert.deepEqual(fuels, ['Xăng', 'Dầu', 'Điện', null])
  })
  test('nhập lại thay toàn bộ xe của mã nhóm có trong file', async () => {
    const db = await setupDb()
    await importFitments(db, [F(2), F(3, { model: 'Yaris' })])
    await importFitments(db, [F(2, { model: 'Camry' })])
    const models = (await db.prepare("SELECT model FROM fitments WHERE group_key = 'G1'").all<{ model: string }>()).results.map((r) => r.model)
    assert.deepEqual(models, ['Camry'])
  })
  test('nhập mã nhóm này không đụng tới xe của mã nhóm khác', async () => {
    const db = await setupDb()
    await importFitments(db, [F(2), F(3, { group_key: 'GRP', model: 'City', make: 'Honda' })])
    await importFitments(db, [F(2, { model: 'Camry' })])
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM fitments WHERE group_key = 'GRP'").first('n'), 1)
  })
  test('mã nhóm chưa có ở sheet Sản phẩm: báo lỗi và bỏ qua', async () => {
    const db = await setupDb()
    const r = await importFitments(db, [F(2, { group_key: 'KHONGCO' }), F(3, { group_key: 'KHONGCO', model: 'B' })])
    assert.equal(r.imported, 0)
    assert.equal(r.errors.length, 1)
    assert.ok(r.errors[0].message.includes('KHONGCO'))
    assert.ok(r.errors[0].message.includes('2 dòng'))
  })
  test('kiểm tra từng trường', async () => {
    const db = await setupDb()
    const r = await importFitments(db, [
      F(2, { group_key: '' }),
      F(3, { make: '' }),
      F(4, { model: '' }),
      F(5, { year_from: '' }),
      F(6, { year_from: 'abc' }),
      F(7, { year_from: 1900 }),
      F(8, { year_from: 2050 }),
      F(9, { year_to: 2010 }),
      F(10, { year_to: 'xyz' }),
    ])
    assert.equal(r.imported, 0)
    assert.deepEqual(r.errors.map((e) => e.row), [2, 3, 4, 5, 6, 7, 8, 9, 10])
  })
  test('đời đến năm trống nghĩa là đến nay (lưu NULL)', async () => {
    const db = await setupDb()
    await importFitments(db, [F(2)])
    assert.equal(await db.prepare('SELECT year_to FROM fitments').first('year_to'), null)
  })
  test('bỏ qua dòng trống', async () => {
    const db = await setupDb()
    assert.deepEqual(await importFitments(db, [{ row: 2 }, { row: 3, group_key: ' ', make: '' }]), { imported: 0, errors: [] })
  })
})
