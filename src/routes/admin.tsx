import { Hono } from 'hono'
import { deleteCookie, getSignedCookie } from 'hono/cookie'
import type { FC } from 'hono/jsx'
import type { AppEnv } from '../lib/types'
import { hashPassword, randomSalt, verifyPassword } from '../lib/auth'
import { importFitments, importProducts, type FitmentRow, type ProductRow } from '../lib/importer'
import { rebuildSearchIndex } from '../lib/search'
import { formatVnd } from '../lib/text'
import { AdminLayout } from '../views/admin-layout'
import { IconImage, IconUpload } from '../views/icons'
import { Dashboard, loadDashboard } from '../views/admin-dashboard'
import { work } from './admin-work'
import { accounts } from './admin-accounts'
import { posts } from './admin-posts'
import { settings } from './admin-settings'
import { canOpen, roleOf } from '../lib/roles'
import { clientIp, lockedFor, rateClear, rateHit } from '../lib/security'
import { COOKIE, SESSION_DAYS, loadAdmin, revokeSessions, startSession } from '../lib/session'

export const admin = new Hono<AppEnv>()


// Tạo tài khoản quản trị đầu tiên (chỉ mở khi chưa có tài khoản nào)
admin.get('/cai-dat', async (c) => {
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first<{ n: number }>()
  if (n!.n > 0) return c.redirect('/admin/dang-nhap')
  return c.html(
    <AdminLayout title="Tạo tài khoản quản trị" sub="Tài khoản đầu tiên để cửa hàng quản lý sản phẩm, đơn hàng." bare>
      <form method="post" class="form" data-loader="Đang tạo tài khoản…">
        <label class="f-row"><span>Tên đăng nhập <i>*</i></span><input name="username" placeholder="Ví dụ: dqt" required autocomplete="username" /></label>
        <label class="f-row"><span>Mật khẩu <i>*</i></span><input name="password" type="password" placeholder="Tối thiểu 10 ký tự" minlength={10} required autocomplete="new-password" /></label>
        <button class="btn btn-primary">Tạo tài khoản</button>
      </form>
    </AdminLayout>,
  )
})
admin.post('/cai-dat', async (c) => {
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first<{ n: number }>()
  if (n!.n > 0) return c.redirect('/admin/dang-nhap')
  const f = await c.req.parseBody()
  const username = String(f.username || '').trim()
  const password = String(f.password || '')
  if (!username || password.length < 10) return c.redirect('/admin/cai-dat')
  const salt = randomSalt()
  await c.env.DB.prepare("INSERT INTO admins (username, pass_hash, salt, role) VALUES (?,?,?,'manager')")
    .bind(username, await hashPassword(password, salt), salt)
    .run()
  return c.redirect('/admin/dang-nhap')
})

// Sai mật khẩu: hiện lại form, báo đỏ dưới ô mật khẩu, giữ tên đăng nhập đã gõ
const LoginPage: FC<{ username?: string; wrong?: boolean; locked?: number }> = ({ username = '', wrong, locked }) => (
  <AdminLayout title="Đăng nhập quản trị" sub="Quản lý sản phẩm, đơn hàng và yêu cầu báo giá của cửa hàng." bare>
    <form method="post" action="/admin/dang-nhap" class="form" data-loader="Đang đăng nhập…">
      {locked ? <div class="notice-err">Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau {locked} phút.</div> : null}
      <label class="f-row"><span>Tên đăng nhập <i>*</i></span><input name="username" value={username} required autocomplete="username" /></label>
      <label class="f-row"><span>Mật khẩu <i>*</i></span>
        <input name="password" type="password" required autocomplete="current-password" class={wrong ? 'is-invalid' : undefined} aria-invalid={wrong ? 'true' : undefined} autofocus={wrong} />
        {wrong && <small class="f-err" role="alert">Sai tên đăng nhập hoặc mật khẩu. Bạn kiểm tra lại (chú ý chữ hoa, chữ thường).</small>}
      </label>
      <button class="btn btn-primary">Đăng nhập</button>
    </form>
  </AdminLayout>
)
admin.get('/dang-nhap', (c) => c.html(<LoginPage />))
// Chặn dò mật khẩu trong cửa sổ 15 phút, mỗi mức khoá 15 phút:
//   - 5 lần sai cho mỗi cặp (tài khoản + IP): người gõ nhầm bị khoá, nhưng kẻ lạ ở IP khác không khoá được chủ tài khoản
//   - 30 lần sai cho mỗi tài khoản (mọi IP cộng lại): chặn dò mật khẩu từ nhiều IP
//   - 20 lần sai cho mỗi IP
const LOGIN_WINDOW = 15 * 60
// Mã băm giả để tên đăng nhập không tồn tại cũng tốn thời gian như tên có thật (khó dò ra tên nào có tài khoản)
const DUMMY_SALT = '0'.repeat(32)
admin.post('/dang-nhap', async (c) => {
  const f = await c.req.parseBody()
  // Tên đăng nhập là email: không phân biệt hoa thường, bỏ khoảng trắng thừa
  const username = String(f.username || '').trim().slice(0, 200)
  const password = String(f.password || '').slice(0, 200)
  const ip = clientIp(c), uname = username.toLowerCase()
  const kPair = `login:p:${uname}:${ip}`, kUser = 'login:u:' + uname, kIp = 'login:ip:' + ip
  // Đếm lần thử TRƯỚC khi kiểm tra mật khẩu (câu lệnh đếm của D1 chạy nguyên khối): gửi hàng chục yêu cầu cùng lúc
  // cũng chỉ lọt tối đa số lần cho phép. Nếu đếm sau thì cả loạt yêu cầu đều qua được bước kiểm tra "đã bị khoá chưa".
  const [nPair, nUser, nIp] = [await rateHit(c.env.DB, kPair, LOGIN_WINDOW), await rateHit(c.env.DB, kUser, LOGIN_WINDOW), await rateHit(c.env.DB, kIp, LOGIN_WINDOW)]
  if (nPair > 5 || nUser > 30 || nIp > 20) {
    const locked = Math.max(await lockedFor(c.env.DB, kPair, 6), await lockedFor(c.env.DB, kUser, 31), await lockedFor(c.env.DB, kIp, 21), 1)
    return c.html(<LoginPage username={username} locked={locked} />, 429)
  }
  const user = await loadAdmin(c.env.DB, username)
  const ok = user ? await verifyPassword(password, user.salt, user.pass_hash) : (await hashPassword(password, DUMMY_SALT), false)
  if (!user || !ok) return c.html(<LoginPage username={username} wrong />, 401)
  await rateClear(c.env.DB, kPair, kUser)
  await startSession(c, user.username, user.pass_hash, user.token_ver)
  return c.redirect('/admin')
})
// Đăng xuất bằng POST (có kiểm tra nguồn gửi) để trang khác không ép đăng xuất được; tăng số phiên bản nên cookie cũ cũng hết hiệu lực.
admin.post('/dang-xuat', async (c) => {
  const [user] = String((await getSignedCookie(c, c.env.SESSION_SECRET, COOKIE)) || '').split('|')
  if (user) await revokeSessions(c.env.DB, user)
  deleteCookie(c, COOKIE, { path: '/admin' })
  return c.redirect('/admin/dang-nhap', 303)
})
admin.get('/dang-xuat', (c) => c.redirect('/admin'))

// Các trang còn lại bắt buộc đăng nhập
admin.use('*', async (c, next) => {
  // Phiên = tên đăng nhập | thời điểm đăng nhập | dấu vân tay mật khẩu (ký bằng SESSION_SECRET).
  // Hết hạn sau 7 ngày, tài khoản bị xoá hoặc đã đổi mật khẩu thì phiên cũ hết hiệu lực.
  const [user, iat, fp, ver] = String((await getSignedCookie(c, c.env.SESSION_SECRET, COOKIE)) || '').split('|')
  const fresh = Number(iat) > 0 && Date.now() / 1000 - Number(iat) < SESSION_DAYS * 86400
  const acc = user && fresh ? await loadAdmin(c.env.DB, user) : null
  if (!acc || acc.pass_hash.slice(0, 16) !== fp || Number(ver || 0) !== acc.token_ver) return c.req.path.includes('/api/') ? c.json({ error: 'Chưa đăng nhập' }, 401) : c.redirect('/admin/dang-nhap')
  c.set('admin', user as string)
  c.set('role', roleOf(acc.role))
  // Quyền Bán hàng: chặn các trang hàng hoá
  if (!canOpen(roleOf(acc.role), c.req.path)) {
    return c.req.path.includes('/api/') ? c.json({ error: 'Tài khoản không có quyền này' }, 403) : c.redirect('/admin?khong-quyen=1')
  }
  if (!c.req.path.includes('/api/')) {
    const r = await c.env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM orders WHERE status = 'Chờ thanh toán') AS o, (SELECT COUNT(*) FROM quote_requests WHERE status = 'Mới') AS q",
    ).first<{ o: number; q: number }>()
    c.set('badges', { orders: r?.o ?? 0, quotes: r?.q ?? 0 })
  }
  await next()
})

admin.get('/', async (c) => {
  const d = await loadDashboard(c.env)
  const hour = Number(new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 13))
  const hello = hour < 11 ? 'Chào buổi sáng' : hour < 14 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
  return c.html(
    <AdminLayout title="Tổng quan" sub={`${hello}, ${c.get('admin')}. Đây là tình hình cửa hàng hôm nay.`} active="home" v={c.var}>
      {c.req.query('khong-quyen') && <div class="notice-err">Tài khoản đang đăng nhập không có quyền vào trang đó. Cần thì nhờ tài khoản Quản lý đổi quyền.</div>}
      <Dashboard d={d} quoteMode={(c.env.CHECKOUT_MODE || 'quote') !== 'pay'} />
    </AdminLayout>,
  )
})

// Đơn hàng, yêu cầu báo giá: xem src/routes/admin-work.tsx
admin.route('/', work)
// Tài khoản quản trị: xem src/routes/admin-accounts.tsx
admin.route('/', accounts)
// Bài viết Kiến thức: xem src/routes/admin-posts.tsx
admin.route('/', posts)
// Thông tin cửa hàng (hotline, Zalo, mạng xã hội): xem src/routes/admin-settings.tsx
admin.route('/', settings)

// Bộ lọc nhanh danh sách sản phẩm (bấm từ ô số liệu ở trang Tổng quan)
const PRODUCT_FILTERS: Record<string, { label: string; where: string }> = {
  'het-hang': { label: 'Hết hàng', where: "status = 'Hết hàng'" },
  'lien-he': { label: 'Giá "Liên hệ"', where: 'price IS NULL' },
  'chua-anh': { label: 'Chưa có ảnh', where: "(images = '[]' OR images = '')" },
  'chua-xe': { label: 'Chưa gắn xe phù hợp', where: 'NOT EXISTS (SELECT 1 FROM fitments f WHERE f.group_key = COALESCE(products.vehicle_group, products.sku))' },
}

admin.get('/san-pham', async (c) => {
  const q = (c.req.query('q') || '').trim()
  const loc = c.req.query('loc') || ''
  // hasOwn: loc=__proto__ hay constructor không được coi là bộ lọc hợp lệ
  const filter = Object.hasOwn(PRODUCT_FILTERS, loc) ? PRODUCT_FILTERS[loc] : undefined
  const where: string[] = []
  const binds: string[] = []
  if (q) { where.push('(sku LIKE ?1 OR name LIKE ?1 OR oem_codes LIKE ?1)'); binds.push(`%${q}%`) }
  if (filter) where.push(filter.where)
  const sql = `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${q ? 'name' : 'updated_at DESC'} LIMIT 200`
  const { results } = await c.env.DB.prepare(sql).bind(...binds).all<{ id: number; sku: string; name: string; category: string; brand: string; origin: string; voltage: string; style: string; price: number | null; status: string; slug: string; images: string }>()
  const qs = (k: string) => `/admin/san-pham?${new URLSearchParams({ ...(q ? { q } : {}), ...(k ? { loc: k } : {}) })}`
  return c.html(
    <AdminLayout title="Sản phẩm" sub="Thêm, sửa hàng loạt bằng Nhập Excel theo file mẫu. Bấm tên để xem trên web." active="products" v={c.var}
      actions={<a href="/admin/nhap-du-lieu" class="ad-btn ad-btn-primary"><span>+ Nhập dữ liệu</span></a>}>
      <div class="ad-toolbar">
        <form class="ad-search" data-loader="Đang tìm…">
          <input name="q" value={q} placeholder="Tìm theo mã, tên, mã OEM…" aria-label="Tìm sản phẩm" />
          {loc && <input type="hidden" name="loc" value={loc} />}
          <button class="ad-btn">Tìm</button>
        </form>
        <div class="ad-chips">
          <a href={qs('')} class={!filter ? 'on' : undefined}>Tất cả</a>
          {Object.entries(PRODUCT_FILTERS).map(([k, f]) => <a href={qs(k)} class={loc === k ? 'on' : undefined}>{f.label}</a>)}
        </div>
      </div>
      <div class="ad-card ad-table-card">
        <div class="ad-card-head"><span>{results.length >= 200 ? 'Hiện 200 sản phẩm đầu' : `${results.length} sản phẩm`}{filter ? ` · ${filter.label}` : ''}{q ? ` · tìm "${q}"` : ''}</span></div>
        {!results.length ? (
          <div class="ad-empty"><b>Không có sản phẩm nào khớp.</b><span>Thử bỏ bộ lọc hoặc tìm bằng mã khác.</span></div>
        ) : (
          <table class="ad-table">
            <thead><tr><th>Mã</th><th>Tên sản phẩm</th><th>Loại</th><th class="ad-num">Giá</th><th>Tình trạng</th></tr></thead>
            <tbody>
              {results.map((p) => (
                <tr>
                  <td data-label="Mã" class="ad-code">{p.sku}</td>
                  <td data-label="Tên"><a href={`/san-pham/${p.slug}`} target="_blank">{p.name}</a><small class="ad-muted">{p.category}{p.images === '[]' ? ' · chưa có ảnh' : ''}</small></td>
                  <td data-label="Loại">{[p.style, p.brand, p.origin, p.voltage].filter(Boolean).join(' · ') || '—'}</td>
                  <td data-label="Giá" class="ad-num">{p.price == null ? <span class="ad-muted">Liên hệ</span> : formatVnd(p.price)}</td>
                  <td data-label="Tình trạng"><span class={'ad-pill ' + (p.status === 'Hết hàng' ? 'mute' : 'good')}>{p.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </AdminLayout>,
  )
})

// Sắp xếp dải sản phẩm trang chủ: cửa hàng đánh số thứ tự, mỗi trang 4 sản phẩm (trang 1 = số 1–4, trang 2 = 5–8...)
admin.get('/sap-xep', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT slug, MIN(name) AS name, MIN(category) AS category, MIN(home_order) AS ord, COUNT(*) AS n
     FROM products GROUP BY slug ORDER BY (ord IS NULL), ord, name LIMIT 500`,
  ).all<{ slug: string; name: string; category: string; ord: number | null; n: number }>()
  const saved = c.req.query('ok') === '1'
  return c.html(
    <AdminLayout title="Sắp xếp trang chủ" sub="Đánh số thứ tự: số nhỏ hiện trước. Mỗi trang dải sản phẩm có 4 sản phẩm (1–4 là trang 1, 5–8 là trang 2…). Để trống thì xếp sau, theo tên." active="sort" v={c.var}>
      {saved && <div class="ad-alert good">Đã lưu thứ tự. Trang chủ đã cập nhật.</div>}
      <form method="post" data-loader="Đang lưu thứ tự…">
        <div class="ad-card ad-table-card">
          <table class="ad-table">
            <thead><tr><th>Thứ tự</th><th>Trang</th><th>Sản phẩm</th><th>Danh mục</th></tr></thead>
            <tbody>
              {results.map((p) => (
                <tr>
                  <td data-label="Thứ tự"><input type="number" min="1" max="9999" name={`ord:${p.slug}`} value={p.ord ?? ''} class="ad-ord" aria-label={`Thứ tự ${p.name}`} /></td>
                  <td data-label="Trang">{p.ord ? <span class="ad-pill good">Trang {Math.ceil(p.ord / 4)}</span> : <span class="ad-muted">—</span>}</td>
                  <td data-label="Sản phẩm"><a href={`/san-pham/${p.slug}`} target="_blank">{p.name}</a>{p.n > 1 && <small class="ad-muted">{p.n} loại</small>}</td>
                  <td data-label="Danh mục">{p.category}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div class="ad-sticky-save"><button class="ad-btn ad-btn-primary">Lưu thứ tự</button></div>
      </form>
    </AdminLayout>,
  )
})

admin.post('/sap-xep', async (c) => {
  const f = await c.req.parseBody()
  const stmts = Object.entries(f)
    .filter(([k]) => k.startsWith('ord:'))
    .map(([k, v]) => {
      const n = Number(v)
      const ord = String(v).trim() === '' || !Number.isInteger(n) || n < 1 ? null : Math.min(n, 9999)
      return c.env.DB.prepare('UPDATE products SET home_order = ? WHERE slug = ?').bind(ord, k.slice(4))
    })
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50))
  return c.redirect('/admin/sap-xep?ok=1')
})

// Nhập dữ liệu (07/12): gộp Nhập Excel + Tải ảnh thành 1 trang 2 bước; bước 1 đọc thẳng Google Sheet (SHEET_URL) hoặc file .xlsx. Link cũ /nhap-excel, /anh chuyển về đây.
admin.get('/nhap-du-lieu', (c) =>
  c.html(
    <AdminLayout title="Nhập dữ liệu" sub="Đưa sản phẩm lên web theo 2 bước: nhập từ Google Sheet trước, tải ảnh sau." active="import" v={c.var}>
      <div class="imp-steps">
        <section class="ad-card imp-card" id="excel">
          <div class="imp-head"><span class="imp-num">1</span><div><h2>Nhập sản phẩm từ Google Sheet</h2><p>Điền vào file Google Sheet mẫu như mọi khi, xong bấm nút là web tự cập nhật.</p></div></div>
          <ul class="imp-rules">
            <li>Đọc 2 sheet <b>Sản phẩm</b> và <b>Xe phù hợp</b>, đúng cột như file mẫu.</li>
            <li>Trùng mã sản phẩm thì cập nhật, mã mới thì thêm.</li>
            <li>Dòng nào lỗi sẽ báo rõ số dòng để sửa trong Sheet.</li>
          </ul>
          <label class="f-row imp-link"><span>Link Google Sheet</span>
            <input id="sheet-url" type="url" value={c.env.SHEET_URL || ''} placeholder="https://docs.google.com/spreadsheets/d/…" data-label="link Google Sheet" />
          </label>
          <div class="imp-actions">
            {c.env.SHEET_URL && <a class="btn btn-ghost" id="sheet-open" href={c.env.SHEET_URL} target="_blank" rel="noopener">Mở Sheet</a>}
            <button class="btn btn-primary" id="sheet-import">Nhập từ Google Sheet</button>
          </div>
          <label class="imp-check"><input type="checkbox" id="skip-examples" checked /><span>Bỏ qua dòng ví dụ (cột Mô tả có chữ "VÍ DỤ")</span></label>
          <details class="imp-alt">
            <summary>Hoặc chọn file Excel (.xlsx) trên máy</summary>
            <label class="imp-drop"><IconUpload size={26} /><b>Kéo thả file Excel vào đây</b><span class="imp-or">hoặc bấm để chọn</span><small data-empty="Chỉ nhận file .xlsx">Chỉ nhận file .xlsx</small>
              <input type="file" id="xlsx-file" accept=".xlsx" data-label="file Excel (.xlsx) theo mẫu" />
            </label>
            <button class="btn btn-primary" id="xlsx-import">Nhập từ file</button>
          </details>
          <pre id="import-log" class="log"></pre>
        </section>
        <section class="ad-card imp-card" id="anh">
          <div class="imp-head"><span class="imp-num">2</span><div><h2>Tải ảnh sản phẩm</h2><p>Ảnh tự gắn vào sản phẩm theo tên file.</p></div></div>
          <ul class="imp-rules">
            <li>Tên file ảnh trùng cột <b>Tên file ảnh</b> trong Sheet.</li>
            <li>Kéo thả một lúc nhiều ảnh hoặc cả thư mục, không giới hạn số ảnh.</li>
            <li>Ảnh tự nén nhẹ trước khi tải lên.</li>
          </ul>
          {!c.env.IMAGES && <p class="imp-wait">Kho ảnh trên Cloudflare chưa bật, sẽ bật trước ngày chạy chính thức.</p>}
          <label class="imp-drop imp-drop-lg"><IconImage size={30} /><b>Kéo thả ảnh vào đây</b><span class="imp-or">hoặc bấm để chọn · kéo cả thư mục ảnh vào cũng được</span><small data-empty="JPG, PNG, WebP · tối đa 5MB/ảnh">JPG, PNG, WebP · tối đa 5MB/ảnh</small>
            <input type="file" id="img-files" accept="image/*" multiple data-label="ảnh sản phẩm" />
          </label>
          <label class="imp-dir"><input type="file" data-dir-for="img-files" webkitdirectory multiple hidden />Chọn cả thư mục ảnh</label>
          <button class="btn btn-primary" id="img-upload">Tải ảnh lên</button>
          <pre id="img-log" class="log"></pre>
        </section>
      </div>
      <script src="/vendor/xlsx-0.20.3.full.min.js"></script>
      <script src="/admin-import.js"></script>
      <script src="/admin-images.js"></script>
    </AdminLayout>,
  ),
)
admin.get('/nhap-excel', (c) => c.redirect('/admin/nhap-du-lieu', 301))
admin.get('/anh', (c) => c.redirect('/admin/nhap-du-lieu#anh', 301))

// Tải Google Sheet về dạng .xlsx giúp trình duyệt (Google chặn trình duyệt đọc trực tiếp). Chỉ nhận link docs.google.com/spreadsheets.
admin.post('/api/sheet', async (c) => {
  const { url } = await c.req.json<{ url?: string }>().catch(() => ({ url: '' }))
  const id = /docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/.exec(String(url || ''))?.[1]
  if (!id) return c.json({ error: 'Link chưa đúng. Dán link Google Sheet dạng https://docs.google.com/spreadsheets/d/…' }, 400)
  // Hết 20 giây không trả lời thì bỏ; file quá 15MB thì từ chối (tránh treo / tốn bộ nhớ nếu Google trả file lạ rất lớn)
  let res: Response
  try { res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, { redirect: 'follow', signal: AbortSignal.timeout(20_000) }) }
  catch { return c.json({ error: 'Google không trả lời kịp. Bạn thử lại sau ít phút.' }, 502) }
  const type = res.headers.get('content-type') || ''
  if (!res.ok || !type.includes('spreadsheet')) return c.json({ error: 'Không đọc được Sheet. Mở Sheet → Chia sẻ → "Bất kỳ ai có đường liên kết" → Người xem, rồi thử lại.' }, 400)
  const buf = await res.arrayBuffer()
  if (buf.byteLength > 15 * 1024 * 1024) return c.json({ error: 'Sheet quá lớn (trên 15MB). Hãy chia nhỏ file.' }, 400)
  return new Response(buf, { headers: { 'Content-Type': type } })
})

// Chỉ nhận { rows: [ {...}, ... ] }; sai dạng thì báo 400 thay vì lỗi 500
const rowsOf = <T,>(b: unknown): T[] | null => {
  const rows = (b as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) && rows.every((r) => r && typeof r === 'object' && !Array.isArray(r)) ? (rows as T[]) : null
}
admin.post('/api/import/products', async (c) => {
  const rows = rowsOf<ProductRow>(await c.req.json().catch(() => null))
  if (!rows) return c.json({ error: 'Dữ liệu gửi lên không hợp lệ' }, 400)
  return c.json(await importProducts(c.env.DB, rows.slice(0, 1000)))
})
admin.post('/api/import/fitments', async (c) => {
  const rows = rowsOf<FitmentRow>(await c.req.json().catch(() => null))
  if (!rows) return c.json({ error: 'Dữ liệu gửi lên không hợp lệ' }, 400)
  return c.json(await importFitments(c.env.DB, rows.slice(0, 2000)))
})
admin.post('/api/reindex', async (c) => {
  await rebuildSearchIndex(c.env.DB)
  return c.json({ ok: true })
})

admin.put('/api/images/:key', async (c) => {
  const key = c.req.param('key')
  if (!/^[a-z0-9-]+\.webp$/.test(key)) return c.json({ error: 'Tên ảnh không hợp lệ' }, 400)
  const body = await c.req.arrayBuffer()
  if (body.byteLength > 5 * 1024 * 1024) return c.json({ error: 'Ảnh quá 5MB' }, 400)
  if (!c.env.IMAGES) return c.json({ error: 'Chưa bật kho ảnh R2 trên Cloudflare' }, 503)
  // Chỉ nhận đúng file ảnh (kiểm tra byte đầu file, không tin phần đuôi tên): WebP, PNG, JPEG.
  // Safari cũ không nén được WebP và gửi PNG, nên vẫn nhận; loại HTML, SVG, file khác.
  const b = new Uint8Array(body.slice(0, 12))
  const at = (s: string, o = 0) => [...s].every((ch, i) => b[o + i] === ch.charCodeAt(0))
  const type = at('RIFF') && at('WEBP', 8) ? 'image/webp'
    : b[0] === 0x89 && at('PNG', 1) ? 'image/png'
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : ''
  if (!type) return c.json({ error: 'File không phải ảnh WebP, PNG hoặc JPEG' }, 400)
  await c.env.IMAGES.put(key, body, { httpMetadata: { contentType: type } })
  return c.json({ ok: true, key })
})
