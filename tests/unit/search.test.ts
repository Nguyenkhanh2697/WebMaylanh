import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import { searchProducts, rebuildSearchIndex } from '../../src/lib/search'
import { createDb, addProduct, addFitment, type TestDb } from '../helpers/d1'

let db: TestDb
const slugs = (r: { hits: { slug: string }[] }) => r.hits.map((h) => h.slug).sort()

before(async () => {
  db = createDb()
  await addProduct(db, { sku: 'DN-ACC-1', name: 'Dàn nóng Accent', slug: 'dan-nong-accent', category: 'Dàn nóng', brand: 'Denso', origin: 'Nhật Bản', price: 1_500_000, oem_codes: '97606-1R000; 97606-1R001', vehicle_group: 'ACC' })
  await addProduct(db, { sku: 'DN-ACC-2', name: 'Dàn nóng Accent', slug: 'dan-nong-accent', category: 'Dàn nóng', brand: 'Valeo', origin: 'Pháp', price: 2_500_000, vehicle_group: 'ACC', images: '["acc.webp"]' })
  await addProduct(db, { sku: 'LOC-INN', name: 'Lốc điều hoà Innova', slug: 'loc-dieu-hoa-innova', category: 'Lốc điều hoà', price: 4_000_000, status: 'Hết hàng', oem_codes: 'ABC-123.45' })
  await addProduct(db, { sku: 'QUAT-VIOS', name: 'Quạt dàn lạnh Vios', slug: 'quat-dan-lanh-vios', category: 'Quạt dàn lạnh', price: null, home_order: 1 } as never)
  await addProduct(db, { sku: 'DC-DMAX', name: 'Đầu cốt Isuzu', slug: 'dau-cot-isuzu', category: 'Phụ kiện khác', price: 100_000 })
  await addFitment(db, { group_key: 'ACC', make: 'Hyundai', model: 'Accent', year_from: 2011, year_to: 2017, fuel: 'Xăng', engine: '1.4; 1.6' })
  await addFitment(db, { group_key: 'ACC', make: 'Hyundai', model: 'Elantra', year_from: 2015, year_to: null, fuel: 'Tất cả' })
  await addFitment(db, { group_key: 'LOC-INN', make: 'Toyota', model: 'Innova', year_from: 2005, year_to: 2015, fuel: 'Dầu', engine: '2.4' })
  await addFitment(db, { group_key: 'QUAT-VIOS', make: 'Toyota', model: 'Vios', year_from: 2014 })
  await rebuildSearchIndex(db)
})

describe('tìm theo từ khoá', () => {
  test('không dấu vẫn ra có dấu', async () => assert.deepEqual(slugs(await searchProducts(db, { q: 'dan nong' })), ['dan-nong-accent']))
  test('có dấu, hoa thường', async () => assert.deepEqual(slugs(await searchProducts(db, { q: 'DÀN NÓNG' })), ['dan-nong-accent']))
  test('gõ dở từ vẫn ra (tiền tố)', async () => assert.deepEqual(slugs(await searchProducts(db, { q: 'acc' })), ['dan-nong-accent']))
  test('nhiều từ phải khớp hết (AND)', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { q: 'dan nong vios' })), [])
    assert.deepEqual(slugs(await searchProducts(db, { q: 'quat vios' })), ['quat-dan-lanh-vios'])
  })
  test('chữ đ không dấu: "dau cot" ra "Đầu cốt"', async () => assert.deepEqual(slugs(await searchProducts(db, { q: 'dau cot' })), ['dau-cot-isuzu']))
  test('tìm theo tên xe phù hợp', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { q: 'elantra' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { q: 'innova' })), ['loc-dieu-hoa-innova'])
  })
  test('tìm theo thương hiệu, xuất xứ, danh mục', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { q: 'valeo' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { q: 'phap' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { q: 'loc dieu hoa' })), ['loc-dieu-hoa-innova'])
  })
  test('tìm theo mã OEM có gạch và gõ liền đều ra', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { q: '97606-1R000' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { q: '976061R000' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { q: '976061r000' })), ['dan-nong-accent'])
  })
  test('tìm theo mã sản phẩm', async () => assert.deepEqual(slugs(await searchProducts(db, { q: 'LOC-INN' })), ['loc-dieu-hoa-innova']))
  test('không có kết quả', async () => {
    const r = await searchProducts(db, { q: 'khongtontai' })
    assert.equal(r.hits.length, 0)
    assert.equal(r.total, 0)
  })
  test('chuỗi toàn ký tự đặc biệt không lỗi, bỏ qua điều kiện', async () => {
    assert.equal((await searchProducts(db, { q: '"*()-- ' })).total, 4)
  })
  test('cố chèn cú pháp FTS không gây lỗi', async () => {
    for (const q of ['" OR 1=1 --', 'a" NOT b', 'codes:abc', 'NEAR(a b)', "'; DROP TABLE products;--", '*']) {
      await searchProducts(db, { q })
    }
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM products').first<{ n: number }>())!.n, 5)
  })
})

describe('gộp theo trang sản phẩm (slug)', () => {
  test('2 dòng cùng tên thành 1 hit, có số loại và giá thấp nhất', async () => {
    const r = await searchProducts(db, { q: 'accent' })
    assert.equal(r.hits.length, 1)
    assert.equal(r.hits[0].variants, 2)
    assert.equal(r.hits[0].min_price, 1_500_000)
    assert.equal(r.total, 1)
  })
  test('ảnh lấy từ dòng có ảnh, mã OEM đầu tiên', async () => {
    const h = (await searchProducts(db, { q: 'accent' })).hits[0]
    assert.equal(h.image, 'acc.webp')
    assert.equal(h.oem, '97606-1R000')
  })
  test('in_stock: có ít nhất một loại còn hàng', async () => {
    assert.equal((await searchProducts(db, { q: 'accent' })).hits[0].in_stock, 1)
    assert.equal((await searchProducts(db, { q: 'innova' })).hits[0].in_stock, 0)
  })
})

describe('lọc theo xe', () => {
  test('hãng', async () => assert.deepEqual(slugs(await searchProducts(db, { make: 'Toyota' })), ['loc-dieu-hoa-innova', 'quat-dan-lanh-vios']))
  test('hãng + dòng', async () => assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Elantra' })), ['dan-nong-accent']))
  test('đời xe theo khoảng: 2014 nằm trong 2011–2017', async () => assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', year: 2014 })), ['dan-nong-accent']))
  test('đời xe ngoài khoảng bị loại', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', year: 2010 })), [])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', year: 2018 })), [])
  })
  test('year_to trống nghĩa là đến nay', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Elantra', year: 2026 })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Toyota', model: 'Vios', year: 2030 })), ['quat-dan-lanh-vios'])
  })
  test('nhiên liệu: "Tất cả" và trống khớp mọi loại', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Elantra', fuel: 'Dầu' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Toyota', model: 'Vios', fuel: 'Xăng' })), ['quat-dan-lanh-vios'])
  })
  test('nhiên liệu cụ thể chỉ khớp đúng loại', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', fuel: 'Xăng' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', fuel: 'Dầu' })), [])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Toyota', model: 'Innova', fuel: 'Xăng' })), [])
  })
  test('động cơ: ô "1.4; 1.6" tách thành từng lựa chọn', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', engine: '1.6' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', engine: '1.4' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', engine: '2.0' })), [])
    assert.deepEqual(slugs(await searchProducts(db, { make: 'Hyundai', model: 'Accent', engine: '1' })), [], 'không khớp nửa chừng')
  })
  test('thẻ hiện dòng xe đang lọc, không phải xe nhập đầu tiên', async () => {
    const h = (await searchProducts(db, { make: 'Hyundai', model: 'Elantra' })).hits[0]
    assert.equal(h.fit_model, 'Elantra')
    const h2 = (await searchProducts(db, { q: 'accent' })).hits[0]
    assert.equal(h2.fit_model, 'Accent', 'không lọc thì lấy xe nhập đầu tiên')
  })
})

describe('lọc khác', () => {
  test('danh mục', async () => assert.deepEqual(slugs(await searchProducts(db, { category: 'Dàn nóng' })), ['dan-nong-accent']))
  test('thương hiệu, xuất xứ', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { brand: 'Denso' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { origin: 'Pháp' })), ['dan-nong-accent'])
  })
  test('khoảng giá: min bao gồm, max không bao gồm', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { priceMin: 4_000_000 })), ['loc-dieu-hoa-innova'])
    assert.deepEqual(slugs(await searchProducts(db, { priceMax: 4_000_000, priceMin: 100_000 })), ['dan-nong-accent', 'dau-cot-isuzu'])
  })
  test('sản phẩm chưa có giá không lọt vào khoảng giá', async () => {
    const r = await searchProducts(db, { priceMin: 0, priceMax: 999_999_999 })
    assert.ok(!slugs(r).includes('quat-dan-lanh-vios'))
  })
  test('theo mã nhóm xe (từ tra số khung)', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { groups: ['ACC'] })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { groups: ['QUAT-VIOS', 'LOC-INN'] })), ['loc-dieu-hoa-innova', 'quat-dan-lanh-vios'])
  })
  test('kết hợp nhiều điều kiện', async () => {
    assert.deepEqual(slugs(await searchProducts(db, { q: 'dan', category: 'Dàn nóng', make: 'Hyundai' })), ['dan-nong-accent'])
    assert.deepEqual(slugs(await searchProducts(db, { q: 'dan', category: 'Lốc điều hoà' })), [])
  })
})

describe('sắp xếp và phân trang', () => {
  test('sản phẩm có home_order lên đầu, còn hàng trước hết hàng', async () => {
    const names = (await searchProducts(db, {})).hits.map((h) => h.slug)
    assert.equal(names[0], 'quat-dan-lanh-vios')
    assert.equal(names.at(-1), 'loc-dieu-hoa-innova', 'hết hàng xuống cuối')
  })
  test('24 sản phẩm một trang, có trang tiếp', async () => {
    const d = createDb()
    for (let i = 0; i < 30; i++) await addProduct(d, { sku: 'P' + i, name: 'Sản phẩm ' + String(i).padStart(2, '0'), slug: 'sp-' + String(i).padStart(2, '0') })
    const p1 = await searchProducts(d, {})
    assert.equal(p1.hits.length, 24)
    assert.equal(p1.hasMore, true)
    assert.equal(p1.total, 30)
    const p2 = await searchProducts(d, { page: 2 })
    assert.equal(p2.hits.length, 6)
    assert.equal(p2.hasMore, false)
    assert.equal(new Set([...p1.hits, ...p2.hits].map((h) => h.slug)).size, 30, 'hai trang không trùng nhau')
  })
  test('trang <= 0 hoặc NaN về trang 1', async () => {
    assert.equal((await searchProducts(db, { page: 0 })).page, 1)
    assert.equal((await searchProducts(db, { page: -3 })).page, 1)
    assert.equal((await searchProducts(db, { page: NaN })).page, 1)
  })
})

describe('rebuildSearchIndex', () => {
  test('làm lại chỉ mục sau khi đổi dữ liệu', async () => {
    const d = createDb()
    await addProduct(d, { sku: 'A', name: 'Lốc cũ', slug: 'loc-cu' })
    await rebuildSearchIndex(d)
    assert.equal((await searchProducts(d, { q: 'loc' })).total, 1)
    await d.prepare("UPDATE products SET name = 'Quạt mới' WHERE sku = 'A'").run()
    assert.equal((await searchProducts(d, { q: 'quat' })).total, 0, 'chưa làm lại chỉ mục thì chưa thấy')
    await rebuildSearchIndex(d)
    assert.equal((await searchProducts(d, { q: 'quat' })).total, 1)
    assert.equal((await searchProducts(d, { q: 'loc' })).total, 0)
  })
})

describe('ảnh đại diện ở thẻ sản phẩm', () => {
  test('lấy ảnh loại đầu tiên theo thứ tự trang sản phẩm (còn hàng, giá thấp), bỏ qua loại chưa có ảnh', async () => {
    const d = createDb()
    await addProduct(d, { sku: 'LG-1', name: 'Lốc Gentra', slug: 'loc-gentra', category: 'Lốc điều hoà', brand: 'Denso', price: 5_000_000, images: '["denso.webp"]' })
    await addProduct(d, { sku: 'LG-2', name: 'Lốc Gentra', slug: 'loc-gentra', category: 'Lốc điều hoà', brand: 'Sanden', price: 3_000_000, images: '["sanden.webp"]' })
    await addProduct(d, { sku: 'LG-3', name: 'Lốc Gentra', slug: 'loc-gentra', category: 'Lốc điều hoà', brand: 'Paco', price: 2_000_000 })
    await addProduct(d, { sku: 'LG-4', name: 'Lốc Gentra', slug: 'loc-gentra', category: 'Lốc điều hoà', brand: 'Valeo', price: 1_000_000, status: 'Hết hàng', images: '["valeo.webp"]' })
    await rebuildSearchIndex(d)
    const r = await searchProducts(d, {})
    assert.equal(r.hits[0].image, 'sanden.webp')
  })
})
