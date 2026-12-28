import { Hono, type Context } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { bodyLimit } from 'hono/body-limit'
import type { AppEnv } from './lib/types'
import { pub } from './routes/public'
import { api } from './routes/api'
import { admin } from './routes/admin'
import { hidden, blockedFeature, OPEN_DATE, isMainHost } from './lib/flags'
import { Layout } from './views/layout'
import { CSP, sameOrigin } from './lib/security'
import { loadSettings, withSettings } from './lib/settings'

const app = new Hono<AppEnv>()

// Referrer-Policy: mặc định của hono là "no-referrer" làm Google Analytics / Meta Pixel không biết khách đến từ đâu (Facebook, Google…)
// nên đổi sang mức thông dụng: gửi tên miền (không gửi đường dẫn) khi sang web khác, gửi đầy đủ trong nội bộ web.
app.use('*', secureHeaders({ contentSecurityPolicy: undefined, referrerPolicy: 'strict-origin-when-cross-origin' }))
// Thông tin cửa hàng sửa trong quản trị (bảng settings) đè lên giá trị mặc định ở wrangler.jsonc
app.use('*', async (c, next) => {
  c.env = withSettings(c.env, await loadSettings(c.env.DB))
  await next()
})
// Bảo mật (07/12): CSP, tắt quyền camera/micro/vị trí, trang quản trị không lưu bộ nhớ đệm, chặn gửi form từ trang khác
app.use('*', async (c, next) => {
  await next()
  c.res.headers.set('Content-Security-Policy', CSP)
  c.res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  if (c.req.path.startsWith('/admin')) c.res.headers.set('Cache-Control', 'no-store')
  if (!isMainHost(c.env, c.req.url)) c.res.headers.set('X-Robots-Tag', 'noindex, nofollow')
})
app.use('/admin/*', sameOrigin)
app.use('/api/*', sameOrigin)

// Khoá ký phiên phải đủ dài: thiếu hoặc quá ngắn thì từ chối cả khu quản trị (an toàn hơn là ký bằng khoá yếu)
app.use('/admin/*', async (c, next) => {
  if (!c.env.SESSION_SECRET || c.env.SESSION_SECRET.length < 32) {
    return c.text('Chưa cài SESSION_SECRET (cần ít nhất 32 ký tự). Chạy: npx wrangler secret put SESSION_SECRET', 500)
  }
  await next()
})

// Giới hạn dung lượng yêu cầu gửi lên: chặn gửi dữ liệu khổng lồ làm tốn bộ nhớ. Mỗi nhóm đường dẫn một mức.
const tooBig = (c: Context) => c.text('Dữ liệu gửi lên quá lớn.', 413)
const limit = (kb: number) => bodyLimit({ maxSize: kb * 1024, onError: tooBig })
app.use('/api/*', limit(100))
app.use('/admin/dang-nhap', limit(10))
app.use('/admin/cai-dat', limit(10))
app.use('/admin/tai-khoan/*', limit(10))
app.use('/admin/thong-tin', limit(30))
app.use('/admin/bai-viet/*', limit(1024))
app.use('/admin/api/post-preview', limit(1024))
app.use('/admin/api/import/*', limit(5 * 1024))
app.use('/admin/api/images/*', limit(6 * 1024))

// Link chạy thử: chặn chức năng chưa tới hạn và không cho Google lập chỉ mục
app.use('*', async (c, next) => {
  if (hidden(c.env).size) {
    const f = blockedFeature(c.env, c.req.path)
    if (f) {
      if (c.req.path.startsWith('/api') || f === 'admin') return c.notFound()
      c.res = await c.html(
        <Layout env={c.env} title={`Đang hoàn thiện – ${c.env.SITE_NAME}`} noindex>
          <div class="empty">
            <h1>Trang này đang hoàn thiện</h1>
            <p>Sẽ có trên link chạy thử ngày {OPEN_DATE[f]}.</p>
            <p><a class="btn" href="/">Về trang chủ</a></p>
          </div>
        </Layout>,
        404,
      )
    } else {
      await next()
    }
    c.res.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return
  }
  await next()
})

// Chuyển hướng 301 link web cũ (bảng redirects lập từ danh sách link cũ đã được cửa hàng duyệt)
app.use('*', async (c, next) => {
  // Bỏ qua ảnh, robots, sitemap: mỗi trang có hàng chục ảnh, không nên tốn thêm một lần đọc database cho từng ảnh
  if (c.req.method === 'GET' && !/^\/(admin|api|img)(\/|$)/.test(c.req.path) && c.req.path !== '/robots.txt' && c.req.path !== '/sitemap.xml') {
    const r = await c.env.DB.prepare('SELECT new_path, code FROM redirects WHERE old_path = ?')
      .bind(c.req.path)
      .first<{ new_path: string; code: number }>()
    if (r) return c.redirect(r.new_path, r.code as 301 | 302)
  }
  await next()
})

app.route('/api', api)
app.route('/admin', admin)
app.route('/', pub)

// Trang 404 dùng khung chung (có viewport + chặn zoom trên điện thoại)
app.notFound((c) =>
  c.req.path.startsWith('/api')
    ? c.json({ error: 'Không tìm thấy' }, 404)
    : c.html(
        <Layout env={c.env} title={`Không tìm thấy trang – ${c.env.SITE_NAME}`} noindex>
          <div class="empty">
            <h1>Không tìm thấy trang</h1>
            <p><a href="/">Về trang chủ</a> hoặc <a href="/tim-kiem">tìm phụ tùng</a>.</p>
          </div>
        </Layout>,
        404,
      ),
)

export default app
