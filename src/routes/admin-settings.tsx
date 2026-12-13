// Thông tin cửa hàng (13/12): sửa hotline, Zalo, email, địa chỉ, link Facebook / YouTube / TikTok ngay trong quản trị.
// Lưu bảng settings (migration 0008), đè lên giá trị mặc định ở wrangler.jsonc: xem src/lib/settings.ts.
// Quyền Bán hàng không vào được (src/lib/roles.ts).
import { Hono } from 'hono'
import type { FC } from 'hono/jsx'
import type { AppEnv } from '../lib/types'
import { AdminLayout } from '../views/admin-layout'
import { cleanSetting, clearSettingsCache, SETTING_KEYS, type SettingKey } from '../lib/settings'
import { IconExternal, IconFacebook, IconMail, IconPhone, IconPin, IconTiktok, IconYoutube, IconZalo } from '../views/icons'

export const settings = new Hono<AppEnv>()

type Field = { k: SettingKey; label: string; icon: FC<{ size?: number }>; hint: string; ph: string; type?: string; required?: boolean; open?: (v: string) => string }
const CONTACT: Field[] = [
  { k: 'PHONE', label: 'Số hotline', icon: IconPhone, type: 'tel', required: true, ph: 'vd. 0963916379', hint: 'Hiện ở đầu trang, chân trang, nút Gọi trên trang sản phẩm.', open: (v) => `tel:${v}` },
  { k: 'ZALO', label: 'Zalo', icon: IconZalo, required: true, ph: 'Số điện thoại Zalo hoặc link zalo.me/...', hint: 'Nhập số điện thoại Zalo, hoặc dán link zalo.me của Zalo OA (OA bấm vào là mở chat luôn, không qua màn quét mã).', open: (v) => `https://zalo.me/${v}` },
  { k: 'EMAIL', label: 'Email', icon: IconMail, type: 'email', required: true, ph: 'vd. maylanhotovn79@gmail.com', hint: 'Hiện ở chân trang và trang Hỗ trợ.', open: (v) => `mailto:${v}` },
  { k: 'ADDRESS', label: 'Địa chỉ cửa hàng', icon: IconPin, required: true, ph: 'Số nhà, đường, phường, thành phố', hint: 'Bấm vào địa chỉ trên web sẽ mở Google Maps.', open: (v) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v)}` },
]
const SOCIAL: Field[] = [
  { k: 'FACEBOOK_URL', label: 'Facebook', icon: IconFacebook, ph: 'https://facebook.com/...', hint: 'Link trang Facebook của cửa hàng.', open: (v) => v },
  { k: 'YOUTUBE_URL', label: 'YouTube', icon: IconYoutube, ph: 'https://youtube.com/@...', hint: 'Link kênh YouTube.', open: (v) => v },
  { k: 'TIKTOK_URL', label: 'TikTok', icon: IconTiktok, ph: 'https://tiktok.com/@...', hint: 'Link kênh TikTok.', open: (v) => v },
]

type Vals = Partial<Record<SettingKey, string>>
const Row: FC<{ f: Field; v: string; err?: string }> = ({ f, v, err }) => (
  <div class="st-row">
    <span class="st-ic"><f.icon size={f.k === 'ZALO' ? 26 : 18} /></span>
    <label class="f-row">
      <span>{f.label} {f.required ? <i>*</i> : <em>(để trống nếu chưa có)</em>}</span>
      <input name={f.k} type={f.type || 'text'} value={v} placeholder={f.ph} required={f.required} maxlength={300} autocomplete="off" class={err ? 'is-invalid' : undefined} />
      {err && <small class="f-err" role="alert">{err}</small>}
      <small class="st-hint">{f.hint}</small>
    </label>
    {v && !err && f.open
      ? <a class="st-open" href={f.open(v)} target="_blank" rel="noopener" title="Mở thử"><IconExternal size={15} /><span>Mở thử</span></a>
      : <span class="st-open is-off"></span>}
  </div>
)

const Page: FC<{ vals: Vals; errs?: Vals; ok?: boolean; at?: string; by?: string; v: AppEnv['Variables'] }> = ({ vals, errs = {}, ok, at, by, v }) => (
  <AdminLayout title="Thông tin cửa hàng" sub="Số điện thoại, Zalo, địa chỉ và mạng xã hội hiện trên website. Sửa ở đây, bấm Lưu là web đổi theo." active="info" v={v}>
    {ok && <div class="notice-ok">Đã lưu. Website hiện thông tin mới trong vòng 1 phút.</div>}
    {Object.keys(errs).length > 0 && <div class="notice-err">Chưa lưu được. Bạn sửa giúp các ô báo đỏ bên dưới nhé.</div>}
    <form method="post" class="st-form" data-loader="Đang lưu…">
      <div class="ad-card st-card">
        <h2 class="acc-h">Liên hệ</h2>
        {CONTACT.map((f) => <Row f={f} v={vals[f.k] || ''} err={errs[f.k]} />)}
      </div>
      <div class="ad-card st-card">
        <h2 class="acc-h">Mạng xã hội</h2>
        <p class="ad-muted st-note">Biểu tượng nằm ở chân trang. Ô nào để trống thì biểu tượng vẫn hiện nhưng bấm không đi đâu.</p>
        {SOCIAL.map((f) => <Row f={f} v={vals[f.k] || ''} err={errs[f.k]} />)}
      </div>
      <div class="st-foot">
        <button class="btn btn-primary">Lưu thông tin</button>
        {at && <span class="ad-muted">Sửa lần cuối: {at}{by ? ` · ${by}` : ''}</span>}
      </div>
    </form>
  </AdminLayout>
)

const lastEdit = async (db: D1Database) => {
  try {
    const r = await db.prepare('SELECT updated_by, updated_at FROM settings ORDER BY updated_at DESC LIMIT 1').first<{ updated_by: string | null; updated_at: string }>()
    if (!r) return {}
    const d = new Date(r.updated_at.replace(' ', 'T') + 'Z')
    const vn = new Date(d.getTime() + 7 * 3600e3).toISOString()
    return { at: `${vn.slice(11, 16)} ${vn.slice(8, 10)}/${vn.slice(5, 7)}/${vn.slice(0, 4)}`, by: r.updated_by || undefined }
  } catch { return {} }
}
const current = (env: AppEnv['Bindings']): Vals => Object.fromEntries(SETTING_KEYS.map((k) => [k, String(env[k] ?? '')]))

settings.get('/thong-tin', async (c) =>
  c.html(<Page vals={current(c.env)} ok={c.req.query('m') === 'ok'} {...await lastEdit(c.env.DB)} v={c.var} />))

settings.post('/thong-tin', async (c) => {
  const f = await c.req.parseBody()
  const vals: Vals = {}
  const errs: Vals = {}
  for (const k of SETTING_KEYS) {
    const [v, e] = cleanSetting(k, String(f[k] ?? ''))
    vals[k] = v
    if (e) errs[k] = e
  }
  if (Object.keys(errs).length) return c.html(<Page vals={vals} errs={errs} {...await lastEdit(c.env.DB)} v={c.var} />, 400)
  const by = c.get('admin') || null
  await c.env.DB.batch(SETTING_KEYS.map((k) =>
    c.env.DB.prepare("INSERT INTO settings (k, v, updated_by, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_by = excluded.updated_by, updated_at = excluded.updated_at WHERE settings.v <> excluded.v")
      .bind(k, vals[k]!, by)))
  clearSettingsCache()
  return c.redirect('/admin/thong-tin?m=ok')
})
