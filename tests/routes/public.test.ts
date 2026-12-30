import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../helpers/app'
import { addProduct, addFitment } from '../helpers/d1'
import { rebuildSearchIndex } from '../../src/lib/search'

const text = (r: Response) => r.text()
const seed = async (t: ReturnType<typeof setup>) => {
  await addProduct(t.db, { sku: 'A1', name: 'Dàn nóng Accent', slug: 'dan-nong-accent', category: 'Dàn nóng', price: 1_500_000, brand: 'Denso', origin: 'Nhật Bản', vehicle_group: 'ACC', images: '["acc.webp"]', oem_codes: '97606-1R000' })
  await addProduct(t.db, { sku: 'A2', name: 'Dàn nóng Accent', slug: 'dan-nong-accent', category: 'Dàn nóng', price: 2_500_000, brand: 'Valeo', origin: 'Pháp', vehicle_group: 'ACC' })
  await addProduct(t.db, { sku: 'L1', name: 'Lốc điều hoà Innova', slug: 'loc-innova', category: 'Lốc điều hoà', price: null })
  await addFitment(t.db, { group_key: 'ACC', make: 'Hyundai', model: 'Accent', year_from: 2011, year_to: 2017 })
  await addFitment(t.db, { group_key: 'L1', make: 'Toyota', model: 'Innova', year_from: 2005, year_to: 2015 })
  await rebuildSearchIndex(t.db)
}

describe('trang khách', () => {
  test('trang chủ', async () => {
    const t = setup(); await seed(t)
    const r = await t.call('/')
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type')!, /text\/html/)
    const h = await text(r)
    assert.ok(h.includes('<title>'))
    assert.ok(h.includes('Dàn nóng Accent'))
  })
  test('trang chủ chạy được khi database trống', async () => assert.equal((await setup().call('/')).status, 200))
  test('tìm kiếm theo từ khoá, theo xe, theo danh mục', async () => {
    const t = setup(); await seed(t)
    assert.ok((await text(await t.call('/tim-kiem?q=accent'))).includes('Dàn nóng Accent'))
    assert.ok((await text(await t.call('/tim-kiem?make=Toyota&model=Innova'))).includes('Lốc điều hoà Innova'))
    assert.ok(!(await text(await t.call('/tim-kiem?make=Toyota'))).includes('Dàn nóng Accent'))
    assert.ok((await text(await t.call('/tim-kiem?category=' + encodeURIComponent('Dàn nóng')))).includes('Dàn nóng Accent'))
  })
  test('tìm không có kết quả có gợi ý gửi báo giá', async () => {
    const t = setup(); await seed(t)
    const h = await text(await t.call('/tim-kiem?q=khongtontai'))
    assert.ok(h.includes('Chưa tìm thấy'))
    assert.ok(h.includes('/yeu-cau-bao-gia'))
  })
  test('trang tìm có điều kiện lọc được gắn noindex', async () => {
    const t = setup(); await seed(t)
    assert.ok((await text(await t.call('/tim-kiem?q=accent'))).includes('content="noindex"'))
  })
  test('tham số tìm kiếm độc hại được mã hoá trong trang (không XSS phản xạ)', async () => {
    const t = setup(); await seed(t)
    const h = await text(await t.call('/tim-kiem?q=' + encodeURIComponent('"><script>alert(1)</script>')))
    assert.ok(!h.includes('<script>alert(1)</script>'))
  })
  test('/danh-muc/:slug chuyển 301 sang trang tìm', async () => {
    const t = setup(); await seed(t)
    const r = await t.call('/danh-muc/dan-nong')
    assert.equal(r.status, 301)
    assert.equal(r.headers.get('location'), '/tim-kiem?category=' + encodeURIComponent('Dàn nóng'))
    assert.equal((await t.call('/danh-muc/khong-co')).status, 404)
  })
})

describe('trang sản phẩm', () => {
  test('hiện đủ các loại, giá, mã', async () => {
    const t = setup(); await seed(t)
    const r = await t.call('/san-pham/dan-nong-accent')
    assert.equal(r.status, 200)
    const h = await text(r)
    assert.ok(h.includes('Denso') && h.includes('Valeo'))
    assert.ok(h.includes('1.500.000'))
    assert.ok(h.includes('application/ld+json'))
  })
  test('sản phẩm không có giá hiện Liên hệ', async () => assert.ok((await text(await (async () => { const t = setup(); await seed(t); return t.call('/san-pham/loc-innova') })())).includes('Liên hệ')))
  test('không có thì 404', async () => assert.equal((await setup().call('/san-pham/khong-co')).status, 404))
  test('JSON-LD: tên sản phẩm có </script> không thoát được khỏi thẻ script', async () => {
    const t = setup()
    await addProduct(t.db, { sku: 'X1', name: 'Hack </script><script>alert(1)</script> & <b>', slug: 'hack', price: 1000 })
    const h = await text(await t.call('/san-pham/hack'))
    const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(h)![1]
    assert.ok(!ld.includes('<') && !ld.includes('>'), 'JSON-LD không còn ký tự < >')
    assert.ok(JSON.parse(ld).name.includes('</script>'), 'nhưng đọc lại vẫn đúng tên gốc')
    assert.ok(!h.includes('<script>alert(1)</script>'))
  })
  test('tên sản phẩm có HTML được mã hoá trong thân trang', async () => {
    const t = setup()
    await addProduct(t.db, { sku: 'X1', name: '<img src=x onerror=alert(1)>', slug: 'xss', price: 1000 })
    assert.ok(!(await text(await t.call('/san-pham/xss'))).includes('<img src=x onerror'))
  })
  test('ảnh hỏng/nhiều ảnh không làm lỗi trang', async () => {
    const t = setup()
    await addProduct(t.db, { sku: 'X1', name: 'Nhiều ảnh', slug: 'nhieu-anh', images: '["a.webp","b.webp"]' })
    assert.equal((await t.call('/san-pham/nhieu-anh')).status, 200)
  })
})

describe('bài viết và trang chính sách', () => {
  const post = (t: ReturnType<typeof setup>, o: Record<string, unknown> = {}) => {
    const p = { slug: 'dau-hieu-loc-hong', title: 'Dấu hiệu lốc hỏng', body: '## Mục 1\n\nNội dung **đậm**', published: 1, tag: 'Kỹ thuật', excerpt: 'Tóm tắt', cover: null, ...o }
    return t.db.prepare('INSERT INTO posts (slug,title,body,published,tag,excerpt,cover) VALUES (?,?,?,?,?,?,?)').bind(p.slug, p.title, p.body, p.published, p.tag, p.excerpt, p.cover).run()
  }
  test('bài đang hiện: dựng nội dung, có trong danh sách Kiến thức', async () => {
    const t = setup(); await post(t)
    const h = await text(await t.call('/bai-viet/dau-hieu-loc-hong'))
    assert.ok(h.includes('<h2>Mục 1</h2>') && h.includes('<strong>đậm</strong>'))
    assert.ok((await text(await t.call('/kien-thuc'))).includes('Dấu hiệu lốc hỏng'))
  })
  test('bài đang ẩn thì 404 và không nằm trong danh sách', async () => {
    const t = setup(); await post(t, { published: 0 })
    assert.equal((await t.call('/bai-viet/dau-hieu-loc-hong')).status, 404)
    assert.ok(!(await text(await t.call('/kien-thuc'))).includes('Dấu hiệu lốc hỏng'))
  })
  test('bài có mã độc trong nội dung không chạy được', async () => {
    const t = setup(); await post(t, { body: '<script>alert(1)</script>\n\n[x](javascript:alert(1))', title: 'T' })
    const h = await text(await t.call('/bai-viet/dau-hieu-loc-hong'))
    assert.ok(!h.includes('<script>alert(1)'))
    assert.ok(!/href="javascript:/i.test(h))
  })
  test('Tin tức tách khỏi Kiến thức', async () => {
    const t = setup(); await post(t, { slug: 'tin', title: 'Bản tin tháng', tag: 'Tin tức' })
    assert.ok((await text(await t.call('/tin-tuc'))).includes('Bản tin tháng'))
    assert.ok(!(await text(await t.call('/kien-thuc'))).includes('Bản tin tháng'))
  })
  test('trang chính sách: chưa có nội dung vẫn 200, có nội dung thì hiện', async () => {
    const t = setup()
    assert.equal((await t.call('/trang/chinh-sach-bao-hanh')).status, 200)
    await t.db.prepare("INSERT INTO posts (slug, title, body, published) VALUES ('trang-chinh-sach-bao-hanh', 'Bảo hành 12 tháng', 'Đoạn 1\n\nĐoạn 2', 1)").run()
    const h = await text(await t.call('/trang/chinh-sach-bao-hanh'))
    assert.ok(h.includes('Bảo hành 12 tháng') && h.includes('Đoạn 2'))
  })
  test('trang chính sách mã hoá HTML', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO posts (slug, title, body, published) VALUES ('trang-ho-tro', '<b>x</b>', '<script>alert(1)</script>', 1)").run()
    assert.ok(!(await text(await t.call('/trang/ho-tro'))).includes('<script>alert(1)</script>'))
  })
  test('trang không có trong danh sách thì 404; gioi-thieu chuyển 301', async () => {
    const t = setup()
    assert.equal((await t.call('/trang/bat-ky')).status, 404)
    for (const s of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) assert.equal((await t.call('/trang/' + s)).status, 404, s)
    const r = await t.call('/trang/gioi-thieu')
    assert.equal(r.status, 301)
    assert.equal(r.headers.get('location'), '/gioi-thieu')
    assert.equal((await t.call('/gioi-thieu')).status, 200)
  })
})

describe('tra số khung', () => {
  test('không nhập gì thì về khung tìm theo xe', async () => assert.equal((await setup().call('/tra-vin')).headers.get('location'), '/#tim-theo-xe'))
  test('số khung nhận ra đủ: hiện dòng xe', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO vin_wmi (code, make, country) VALUES ('KMH','Hyundai','Hàn Quốc')").run()
    await t.db.prepare(`INSERT INTO vin_vds (wmi, vds, model, engine, parts) VALUES ('KMH','CT41BA','Accent','1.4','{}')`).run()
    const r = await t.call('/tra-vin?vin=KMHCT41BAGU123456')
    assert.equal(r.status, 200)
    assert.ok((await text(r)).includes('Accent'))
  })
  test('file số khung ghi mã phụ tùng: chỉ hiện đúng các mã đó, 1 ô ghi được nhiều mã', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO vin_wmi (code, make, country) VALUES ('MP1','Isuzu','Thái Lan')").run()
    await t.db.prepare(`INSERT INTO vin_vds (wmi, vds, model, engine, parts) VALUES ('MP1','TFS86*','D-Max','2.5','{"Dàn lạnh":"DL-A; DL-B","Dàn nóng":"DN-G"}')`).run()
    await addProduct(t.db, { sku: 'DL-A', name: 'Dàn lạnh Dmax loại A' })
    await addProduct(t.db, { sku: 'DL-B', name: 'Dàn lạnh Dmax loại B' })
    await addProduct(t.db, { sku: 'DN-1', name: 'Dàn nóng Dmax nhóm', vehicle_group: 'DN-G' })
    await addProduct(t.db, { sku: 'DL-C', name: 'Dàn lạnh Dmax không ghi' })
    await addFitment(t.db, { group_key: 'DL-C', make: 'Isuzu', model: 'D-Max', year_from: 2012, year_to: 2017 })
    const h = await text(await t.call('/tra-vin?vin=MP1TFS861CA123456'))
    for (const n of ['loại A', 'loại B', 'Dàn nóng Dmax nhóm']) assert.ok(h.includes(n), n)
    assert.ok(!h.includes('không ghi'))
  })
  test('máy dầu không ra hàng máy xăng', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO vin_wmi (code, make, country) VALUES ('KL1','Chevrolet','Hàn Quốc')").run()
    await t.db.prepare("INSERT INTO vin_vds (wmi, vds, model, engine, parts) VALUES ('KL1','CJ266*','Captiva','2.0 Diesel','{}')").run()
    await addProduct(t.db, { sku: 'CAP-D', name: 'Dàn nóng Captiva máy dầu' })
    await addProduct(t.db, { sku: 'CAP-X', name: 'Dàn nóng Captiva máy xăng' })
    await addFitment(t.db, { group_key: 'CAP-D', make: 'Chevrolet', model: 'Captiva', year_from: 2006, year_to: 2015, fuel: 'Dầu' })
    await addFitment(t.db, { group_key: 'CAP-X', make: 'Chevrolet', model: 'Captiva', year_from: 2006, year_to: 2015, fuel: 'Xăng' })
    const h = await text(await t.call('/tra-vin?vin=KL1CJ2661CA123456'))
    assert.ok(h.includes('Captiva máy dầu'))
    assert.ok(!h.includes('Captiva máy xăng'))
  })
  test('nhận ra xe nhưng chưa có hàng: không báo "danh sách dưới đây", không lặp tên hãng', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO vin_wmi (code, make, country) VALUES ('MP1','Isuzu','Thái Lan')").run()
    await t.db.prepare("INSERT INTO vin_vds (wmi, vds, model, engine, parts) VALUES ('MP1','TFR86*','Isuzu D-Max',NULL,'{}')").run()
    const h = await text(await t.call('/tra-vin?vin=MP1TFR861CA123456'))
    assert.ok(h.includes('Web chưa có sẵn phụ tùng cho xe này'))
    assert.ok(!h.includes('Danh sách dưới đây'))
    assert.ok(!h.includes('Isuzu Isuzu'))
  })
  test('số khung sai định dạng báo rõ, vẫn 200', async () => {
    const r = await setup().call('/tra-vin?vin=' + encodeURIComponent('IIII<script>'))
    assert.equal(r.status, 200)
    assert.ok(!(await text(r)).includes('<script>'))
  })
  test('bị ẩn (HIDE=vin) thì trang đang hoàn thiện', async () => {
    const r = await setup({ HIDE: 'vin' }).call('/tra-vin?vin=KMHCT41BAGU123456')
    assert.equal(r.status, 404)
    assert.ok((await text(r)).includes('đang hoàn thiện'))
  })
})

describe('giỏ hàng, đơn hàng, báo giá', () => {
  test('/gio-hang và /yeu-cau-bao-gia mở được', async () => {
    const t = setup()
    assert.equal((await t.call('/gio-hang')).status, 200)
    assert.equal((await t.call('/yeu-cau-bao-gia')).status, 200)
  })
  test('trang báo giá hiện lời cảm ơn và cảnh báo gửi nhiều', async () => {
    const t = setup()
    assert.ok((await text(await t.call('/yeu-cau-bao-gia?ok=1'))).includes('Đã gửi yêu cầu'))
    assert.ok((await text(await t.call('/yeu-cau-bao-gia?loi=nhieu'))).includes('nhiều yêu cầu'))
  })
  test('tham số sku, vehicle trên trang báo giá được mã hoá', async () => {
    const h = await text(await setup().call('/yeu-cau-bao-gia?sku=' + encodeURIComponent('"><script>alert(1)</script>')))
    assert.ok(!h.includes('<script>alert(1)</script>'))
  })
  test('trang đơn: che bớt số điện thoại, hiện món đã đặt', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO orders (code, customer_name, phone, total) VALUES ('DHABCDEFGH', 'Lan', '0912345678', 3000000)").run()
    await t.db.prepare("INSERT INTO order_items (order_id, product_id, sku, name, variant, price, qty) VALUES (1, 1, 'A1', 'Dàn nóng Accent', 'Denso', 1500000, 2)").run()
    const h = await text(await t.call('/don-hang/DHABCDEFGH'))
    assert.ok(h.includes('091****678'))
    assert.ok(!h.includes('0912345678'))
    assert.ok(h.includes('Dàn nóng Accent') && h.includes('3.000.000'))
    assert.ok(h.includes('content="noindex"'))
  })
  test('mã đơn không tồn tại thì 404', async () => assert.equal((await setup().call('/don-hang/KHONGCO')).status, 404))
  test('chế độ pay hiện mã QR cho đơn chờ thanh toán, chế độ quote thì không', async () => {
    const mk = async (mode: string) => {
      const t = setup({ CHECKOUT_MODE: mode })
      await t.db.prepare("INSERT INTO orders (code, customer_name, phone, total) VALUES ('DHABCDEFGH', 'Lan', '0912345678', 3000000)").run()
      return text(await t.call('/don-hang/DHABCDEFGH'))
    }
    assert.ok((await mk('pay')).includes('img.vietqr.io'))
    assert.ok(!(await mk('quote')).includes('img.vietqr.io'))
  })
  test('xem quá 30 lần / 10 phút / IP thì 429 (chống dò mã đơn)', async () => {
    const t = setup()
    for (let i = 0; i < 30; i++) assert.equal((await t.call('/don-hang/KHONGCO')).status, 404)
    assert.equal((await t.call('/don-hang/KHONGCO')).status, 429)
  })
  test('giỏ hàng bị ẩn thì trang đang hoàn thiện, noindex', async () => {
    const r = await setup({ HIDE: 'cart' }).call('/gio-hang')
    assert.equal(r.status, 404)
    assert.match(r.headers.get('x-robots-tag')!, /noindex/)
  })
})

describe('robots, sitemap, ảnh, chuyển hướng', () => {
  test('robots.txt tên miền chính cho Google, chặn /admin', async () => {
    const h = await text(await setup().call('/robots.txt'))
    assert.ok(h.includes('Disallow: /admin') && h.includes('Sitemap: https://maylanhoto.vn/sitemap.xml'))
  })
  test('sitemap liệt kê sản phẩm và danh mục', async () => {
    const t = setup(); await seed(t)
    const r = await t.call('/sitemap.xml')
    assert.match(r.headers.get('content-type')!, /xml/)
    const h = await text(r)
    assert.ok(h.includes('/san-pham/dan-nong-accent') && h.includes('/danh-muc/dan-nong'))
  })
  test('/img: có ảnh thì trả ảnh cache lâu, thiếu thì chuyển về ảnh mặc định', async () => {
    const { fakeR2 } = await import('../helpers/app')
    const r2 = fakeR2()
    await r2.put('a.webp', new Uint8Array([1, 2, 3]).buffer, { httpMetadata: { contentType: 'image/webp' } })
    const t = setup({ IMAGES: r2 })
    const ok = await t.call('/img/a.webp')
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('content-type'), 'image/webp')
    assert.match(ok.headers.get('cache-control')!, /max-age=86400/)
    assert.ok(!/immutable/.test(ok.headers.get('cache-control')!), 'không immutable: thay ảnh cùng tên phải thấy ảnh mới')
    const miss = await t.call('/img/khong-co.webp')
    assert.equal(miss.status, 302)
    assert.equal(miss.headers.get('location'), '/no-image.svg')
  })
  test('/img khi chưa bật R2 không lỗi', async () => assert.equal((await setup().call('/img/a.webp')).status, 302))
  test('bảng redirects: link cũ chuyển 301/302 đúng đích', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO redirects (old_path, new_path, code) VALUES ('/cu', '/moi', 301), ('/tam', '/dich', 302)").run()
    const r = await t.call('/cu')
    assert.equal(r.status, 301)
    assert.equal(r.headers.get('location'), '/moi')
    assert.equal((await t.call('/tam')).status, 302)
    assert.equal((await t.call('/khong-co-trong-bang')).status, 404)
  })
  test('redirects không áp cho /admin và /api', async () => {
    const t = setup()
    await t.db.prepare("INSERT INTO redirects (old_path, new_path) VALUES ('/admin/dang-nhap', 'https://evil.com'), ('/api/models', 'https://evil.com')").run()
    assert.notEqual((await t.call('/admin/dang-nhap')).headers.get('location'), 'https://evil.com')
    assert.notEqual((await t.call('/api/models')).status, 301)
  })
  test('trang 404 dùng khung chung', async () => {
    const r = await setup().call('/khong-co-trang-nay')
    assert.equal(r.status, 404)
    assert.ok((await text(r)).includes('Không tìm thấy trang'))
  })
})

describe('header bảo mật và lập chỉ mục', () => {
  test('mọi trang có CSP, nosniff, HSTS, Permissions-Policy', async () => {
    const r = await setup().call('/')
    assert.match(r.headers.get('content-security-policy')!, /default-src 'self'/)
    assert.ok(!r.headers.get('content-security-policy')!.match(/script-src[^;]*'unsafe-inline'/))
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
    assert.ok(r.headers.get('strict-transport-security'))
    assert.match(r.headers.get('permissions-policy')!, /camera=\(\)/)
  })
  test('trang chủ không còn script nhúng thẳng trong HTML (vì CSP chặn)', async () => {
    const t = setup(); await seed(t)
    for (const p of ['/', '/tim-kiem', '/san-pham/dan-nong-accent', '/gio-hang', '/yeu-cau-bao-gia', '/admin/dang-nhap']) {
      const h = await text(await t.call(p))
      const inline = [...h.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/g)]
      assert.equal(inline.length, 0, `${p} còn script nhúng: ${inline[0]?.[0]}`)
      assert.ok(!/\son(click|change|submit|load|error)=/i.test(h), `${p} còn onclick/onchange nhúng`)
    }
  })
  test('tên miền chính: không noindex; tên miền khác (link thử): luôn noindex', async () => {
    const main = await setup().call('/')
    assert.equal(main.headers.get('x-robots-tag'), null)
    const { default: app } = await import('../../src/index')
    const t = setup()
    const other = await app.request('https://maylanhoto-web-test.x.workers.dev/', { headers: { 'cf-connecting-ip': '1.1.1.1' } }, t.env)
    assert.match(other.headers.get('x-robots-tag')!, /noindex/)
    const rb = await app.request('https://maylanhoto-web-test.x.workers.dev/robots.txt', {}, t.env)
    assert.ok((await rb.text()).includes('Disallow: /'))
  })
})

describe('bộ lọc trang Sản phẩm (28/12)', () => {
  test('hiện Danh mục, Hãng xe, Tên xe kèm số lượng; Danh mục đứng trước', async () => {
    const t = setup(); await seed(t)
    const html = await (await t.call('/tim-kiem')).text()
    assert.match(html, /id="shop-filter"/)
    assert.ok(html.indexOf('>Danh mục<') < html.indexOf('>Hãng xe<'), 'Danh mục phải ở trên Hãng xe')
    assert.match(html, /value="Hyundai"[^>]*\/?>\s*<span>Hyundai<\/span> <em>\(1\)<\/em>/)
    assert.match(html, /data-make="Toyota"/)
  })
  test('tích nhiều hãng cùng lúc, danh mục là 1 ô chọn', async () => {
    const t = setup(); await seed(t)
    const both = await (await t.call('/tim-kiem?make=Hyundai&make=Toyota')).text()
    assert.match(both, /dan-nong-accent/); assert.match(both, /loc-innova/)
    const one = await (await t.call('/tim-kiem?make=Hyundai&make=Toyota&category=' + encodeURIComponent('Lốc điều hoà'))).text()
    assert.doesNotMatch(one, /href="\/san-pham\/dan-nong-accent"/); assert.match(one, /loc-innova/)
    const cat = await (await t.call('/tim-kiem?category=' + encodeURIComponent('Lốc điều hoà'))).text()
    assert.match(cat, /<option value="Lốc điều hoà" selected="">Lốc điều hoà \(1\)<\/option>/)
  })
  test('giá trị lạ hoặc quá nhiều không gây lỗi', async () => {
    const t = setup(); await seed(t)
    const many = Array.from({ length: 80 }, (_, i) => 'make=x' + i).join('&')
    for (const u of ['/tim-kiem?make=__proto__&model=constructor', '/tim-kiem?' + many, '/tim-kiem?make=&model=&category=']) assert.equal((await t.call(u)).status, 200, u)
  })
})
