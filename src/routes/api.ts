import { Hono } from 'hono'
import type { AppEnv } from '../lib/types'
import { searchProducts } from '../lib/search'
import { variantLabel } from '../lib/text'
import { decodeVin } from '../lib/vin'
import { clientIp, rateHit } from '../lib/security'

export const api = new Hono<AppEnv>()

// Dòng xe theo hãng, cho bộ chọn xe
api.get('/models', async (c) => {
  const make = c.req.query('make')
  if (!make) return c.json([])
  const { results } = await c.env.DB.prepare('SELECT DISTINCT model FROM fitments WHERE make = ? ORDER BY model')
    .bind(make)
    .all<{ model: string }>()
  return c.json(results.map((r) => r.model), 200, { 'Cache-Control': 'public, max-age=300' })
})

// Động cơ theo hãng + dòng xe, cho bộ lọc (ô "2.4; 2.8" tách thành 2 lựa chọn)
api.get('/engines', async (c) => {
  const make = c.req.query('make')
  const model = c.req.query('model')
  if (!make) return c.json([])
  const stmt = model
    ? c.env.DB.prepare("SELECT DISTINCT engine FROM fitments WHERE make = ? AND model = ? AND engine IS NOT NULL AND engine != ''").bind(make, model)
    : c.env.DB.prepare("SELECT DISTINCT engine FROM fitments WHERE make = ? AND engine IS NOT NULL AND engine != ''").bind(make)
  const { results } = await stmt.all<{ engine: string }>()
  const set = new Set<string>()
  results.forEach((r) => r.engine.split(';').map((x) => x.trim()).filter((x) => x && x !== 'Tất cả').forEach((x) => set.add(x)))
  return c.json([...set].sort(), 200, { 'Cache-Control': 'public, max-age=300' })
})

// Giới hạn 60 lần / 10 phút / IP để không bị spam làm tốn lượt đọc database
api.get('/vin', async (c) => {
  if ((await rateHit(c.env.DB, 'vin:' + clientIp(c), 600)) > 60) return c.json({ error: 'Bạn tra quá nhiều lần. Vui lòng thử lại sau ít phút.' }, 429)
  return c.json(await decodeVin(c.env.DB, c.req.query('v') || ''))
})

api.get('/search', async (c) => {
  const q = c.req.query()
  const result = await searchProducts(c.env.DB, {
    q: q.q,
    make: q.make,
    model: q.model,
    year: q.year ? Number(q.year) : undefined,
    fuel: q.fuel,
    engine: q.engine,
    category: q.category,
    page: q.page ? Number(q.page) : 1,
  })
  return c.json(result)
})

// Tạo đơn hàng: giá luôn lấy lại từ cơ sở dữ liệu, không tin giá trình duyệt gửi lên
api.post('/orders', async (c) => {
  type OrderBody = {
    customer_name?: string
    phone?: string
    address?: string
    province?: string
    email?: string
    note?: string
    items?: { id: number; qty: number }[]
    website?: string
  }
  const body: OrderBody = await c.req.json<OrderBody>().catch(() => ({}))
  // Chống spam: tối đa 10 đơn / 10 phút / IP; ô bẫy "website" có chữ = bot
  if ((await rateHit(c.env.DB, 'order:' + clientIp(c), 600)) > 10) return c.json({ error: 'Bạn gửi quá nhiều lần. Vui lòng thử lại sau ít phút hoặc gọi cửa hàng.' }, 429)
  if (body.website) return c.json({ error: 'Không gửi được, vui lòng gọi cửa hàng.' }, 400)
  const cut = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n)
  const name = cut(body.customer_name, 100)
  const phone = String(body.phone ?? '').replace(/[^\d+]/g, '').slice(0, 15)
  // Dữ liệu từ trình duyệt không đáng tin: sai dạng (không phải mảng, qty lẻ…) thì bỏ dòng đó
  const items = (Array.isArray(body.items) ? body.items : [])
    .filter((i) => i && Number.isInteger(i.id) && Number.isInteger(i.qty) && i.qty > 0 && i.qty <= 99)
    .slice(0, 50)
  if (!name || phone.length < 9) return c.json({ error: 'Vui lòng nhập họ tên và số điện thoại' }, 400)
  if (!items.length) return c.json({ error: 'Giỏ hàng trống' }, 400)

  const ph = items.map(() => '?').join(',')
  const { results: products } = await c.env.DB.prepare(
    `SELECT id, sku, name, brand, origin, voltage, style, price, status FROM products WHERE id IN (${ph})`,
  )
    .bind(...items.map((i) => i.id))
    .all<{ id: number; sku: string; name: string; brand: string | null; origin: string | null; voltage: string | null; style: string | null; price: number | null; status: string }>()

  const lines = items.map((i) => ({ i, p: products.find((p) => p.id === i.id) }))
  const quote = (c.env.CHECKOUT_MODE || 'quote') !== 'pay'
  // Chế độ báo giá: món chưa có giá vẫn gửi được, cửa hàng gọi lại báo giá
  const bad = lines.find((l) => !l.p || (l.p.price == null && !quote) || l.p.status === 'Hết hàng')
  if (bad) return c.json({ error: `Sản phẩm ${bad.p?.name || ''} hiện không đặt online được, vui lòng gọi cửa hàng` }, 400)

  const total = lines.reduce((s, l) => s + (l.p!.price ?? 0) * l.i.qty, 0)
  // Mã đơn ngẫu nhiên (không đoán được từ thời gian), bỏ chữ dễ nhầm 0/O, 1/I
  const ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  const code = 'DH' + [...crypto.getRandomValues(new Uint8Array(8))].map((x) => ABC[x % 32]).join('')

  // Đơn + các dòng hàng ghi trong MỘT lần batch (D1 chạy cả lần như một giao dịch): lỗi giữa chừng thì không còn đơn "mồ côi" không có hàng
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO orders (code, customer_name, phone, address, note, total) VALUES (?,?,?,?,?,?)').bind(
      code, name, phone,
      [cut(body.address, 300), cut(body.province, 60)].filter(Boolean).join(', ') || null,
      [body.email ? `Email: ${cut(body.email, 120)}` : '', cut(body.note, 2000)].filter(Boolean).join(' · ') || null,
      total,
    ),
    ...lines.map((l) =>
      c.env.DB.prepare('INSERT INTO order_items (order_id, product_id, sku, name, variant, price, qty) VALUES ((SELECT id FROM orders WHERE code = ?),?,?,?,?,?,?)').bind(
        code, l.p!.id, l.p!.sku, l.p!.name, variantLabel(l.p!), l.p!.price ?? 0, l.i.qty,
      ),
    ),
  ])
  return c.json({ code })
})

api.post('/quote', async (c) => {
  // Chống spam: tối đa 8 yêu cầu / 10 phút / IP; ô bẫy "website" có chữ = bot (giả vờ thành công)
  if ((await rateHit(c.env.DB, 'quote:' + clientIp(c), 600)) > 8) return c.redirect('/yeu-cau-bao-gia?loi=nhieu', 303)
  const f = await c.req.parseBody()
  if (f.website) return c.redirect('/yeu-cau-bao-gia?ok=1', 303)
  const cut = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n)
  const name = cut(f.name, 100)
  const phone = cut(f.phone, 20)
  if (!name || phone.replace(/\D/g, '').length < 9) return c.text('Vui lòng nhập họ tên và số điện thoại (ít nhất 9 chữ số)', 400)
  await c.env.DB.prepare('INSERT INTO quote_requests (name, phone, vehicle, message, product_sku) VALUES (?,?,?,?,?)')
    .bind(name, phone, [cut(f.vehicle, 200), f.vin ? `Số khung: ${cut(f.vin, 30).toUpperCase()}` : ''].filter(Boolean).join(' · '), cut(f.message, 2000), cut(f.product_sku, 100) || null)
    .run()
  return c.redirect('/yeu-cau-bao-gia?ok=1', 303)
})
