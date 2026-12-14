// Bài viết Kiến thức (07/12): danh sách, viết bài mới, sửa, ẩn/hiện, xoá. Bảng posts (bỏ qua các trang "trang-..." của trang chính sách).
// Nội dung dùng ký hiệu đơn giản (src/lib/post-body.ts); thanh công cụ + xem trước ở public/admin-post.js.
import { Hono } from 'hono'
import { raw } from 'hono/html'
import type { AppEnv } from '../lib/types'
import { slugify } from '../lib/text'
import { renderPostBody } from '../lib/post-body'
import { vnTime } from '../lib/workflow'
import { AdminLayout } from '../views/admin-layout'

export const posts = new Hono<AppEnv>()

type PostRow = { id: number; slug: string; title: string; body: string; published: number; tag: string | null; excerpt: string | null; cover: string | null; created_at: string }
const TAGS = ['Kỹ thuật', 'Bảo dưỡng', 'Chẩn đoán', 'Mẹo hay']
const MSG: Record<string, [boolean, string]> = {
  luu: [true, 'Đã lưu bài viết.'],
  xoa: [true, 'Đã xoá bài viết.'],
  thieu: [false, 'Cần nhập tiêu đề và nội dung.'],
}

posts.get('/bai-viet', async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, slug, title, published, tag, cover, created_at FROM posts WHERE slug NOT LIKE 'trang-%' ORDER BY id DESC").all<PostRow>()
  const m = MSG[c.req.query('m') || '']
  const shown = results.filter((p) => p.published).length
  return c.html(
    <AdminLayout title="Bài viết" sub="Bài viết hiện ở mục Kiến thức hữu ích và trang chủ. Bài đang ẩn thì khách không thấy." active="posts" v={c.var}
      actions={<a href="/admin/bai-viet/moi" class="ad-btn ad-btn-primary"><span>+ Viết bài mới</span></a>}>
      {m && <div class={m[0] ? 'notice-ok' : 'notice-err'}>{m[1]}</div>}
      <div class="ad-card ad-table-card post-list">
        <div class="ad-card-head"><span>{results.length} bài viết · {shown} đang hiện</span></div>
        {!results.length ? (
          <div class="ad-empty"><b>Chưa có bài viết nào.</b><span>Bấm "Viết bài mới" để bắt đầu.</span></div>
        ) : (
          <table class="ad-table">
            <thead><tr><th>Tiêu đề</th><th>Chủ đề</th><th>Trạng thái</th><th>Ngày viết</th><th></th></tr></thead>
            <tbody>
              {results.map((p) => (
                <tr>
                  <td data-label="Tiêu đề"><a href={`/admin/bai-viet/${p.id}`}><b>{p.title}</b></a>{!p.cover && <small class="ad-muted">chưa có ảnh bìa</small>}</td>
                  <td data-label="Chủ đề">{p.tag || <span class="ad-muted">—</span>}</td>
                  <td data-label="Trạng thái"><span class={'ad-pill ' + (p.published ? 'good' : 'mute')}>{p.published ? 'Đang hiện' : 'Đang ẩn'}</span></td>
                  <td data-label="Ngày viết">{vnTime(p.created_at).slice(6)}</td>
                  <td class="ad-num post-acts">
                    {p.published ? <a href={`/bai-viet/${p.slug}`} target="_blank" class="btn btn-ghost">Xem</a> : null}
                    <a href={`/admin/bai-viet/${p.id}`} class="btn btn-ghost">Sửa</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </AdminLayout>,
  )
})

const editor = async (c: any, p: Partial<PostRow> | null) => {
  const { results } = await c.env.DB.prepare("SELECT DISTINCT tag FROM posts WHERE tag IS NOT NULL AND tag != '' AND slug NOT LIKE 'trang-%'").all()
  const tags = [...new Set([...TAGS, ...results.map((r: { tag: string }) => r.tag)])]
  const m = MSG[c.req.query('m') || '']
  const hasImg = !!c.env.IMAGES
  return c.html(
    <AdminLayout title={p?.id ? 'Sửa bài viết' : 'Viết bài mới'} sub={p?.id ? p.title : 'Điền tiêu đề, nội dung rồi bấm Lưu. Có thể để ẩn, viết xong mới cho hiện.'} active="posts" v={c.var}
      actions={<a href="/admin/bai-viet" class="ad-btn"><span>← Danh sách bài viết</span></a>}>
      {m && <div class={m[0] ? 'notice-ok' : 'notice-err'}>{m[1]}</div>}
      <form method="post" action="/admin/bai-viet/luu" class="form post-form" data-loader="Đang lưu bài viết…">
        {p?.id && <input type="hidden" name="id" value={String(p.id)} />}
        <div class="ad-card post-main">
          <label class="f-row"><span>Tiêu đề <i>*</i></span><input name="title" id="post-title" value={p?.title || ''} required maxlength={200} placeholder="vd. Dấu hiệu lốc lạnh ô tô sắp hỏng" /></label>
          <label class="f-row"><span>Tóm tắt</span><textarea name="excerpt" rows={2} maxlength={300} placeholder="1–2 câu hiện dưới tiêu đề và ở danh sách bài viết">{p?.excerpt || ''}</textarea></label>
          <div class="f-row">
            <span>Nội dung <i>*</i></span>
            <div class="post-editor">
              <div class="post-tools" role="toolbar" aria-label="Định dạng">
                <button type="button" data-md="h2" title="Tiêu đề lớn">Tiêu đề</button>
                <button type="button" data-md="h3" title="Tiêu đề nhỏ">Tiêu đề nhỏ</button>
                <button type="button" data-md="b" title="Chữ đậm"><b>B</b> Đậm</button>
                <button type="button" data-md="ul" title="Danh sách">• Danh sách</button>
                <button type="button" data-md="link" title="Chèn link">Link</button>
                <button type="button" data-md="img" title="Chèn ảnh" data-upload={hasImg ? '1' : ''}>Ảnh</button>
                <span class="post-tabs"><button type="button" class="on" data-tab="edit">Soạn</button><button type="button" data-tab="preview">Xem trước</button></span>
              </div>
              <textarea name="body" id="post-body" rows={18} required data-label="nội dung" placeholder={'Viết nội dung ở đây. Cách 1 dòng trống để sang đoạn mới.'}>{p?.body || ''}</textarea>
              <div class="post-preview article-body" id="post-preview" hidden></div>
              <input type="file" id="post-img-file" accept="image/*" hidden />
            </div>
            <small class="post-help">Cách 1 dòng trống = đoạn mới. Bôi đen chữ rồi bấm nút để định dạng. Kéo thả ảnh vào khung soạn để chèn ảnh.</small>
          </div>
        </div>
        <aside class="post-side">
          <div class="ad-card">
            <h2 class="acc-h">Đăng bài</h2>
            <label class="imp-check"><input type="checkbox" name="published" value="1" checked={p ? !!p.published : true} /><span>Hiện trên web</span></label>
            <div class="post-save">
              <button class="btn btn-primary">Lưu bài viết</button>
              {p?.id && p.published ? <a class="btn btn-ghost" href={`/bai-viet/${p.slug}`} target="_blank">Xem trên web</a> : null}
            </div>
          </div>
          <div class="ad-card">
            <label class="f-row"><span>Chủ đề</span>
              <select name="tag">
                <option value="">— Không chọn —</option>
                {tags.map((t) => <option value={t} selected={t === p?.tag}>{t}</option>)}
              </select>
            </label>
            <label class="f-row"><span>Đường dẫn</span><input name="slug" id="post-slug" value={p?.slug || ''} maxlength={120} placeholder="tự tạo theo tiêu đề" data-auto={p?.id ? '' : '1'} /></label>
            <small class="post-help">maylanhoto.vn/bai-viet/<b id="post-slug-view">{p?.slug || '…'}</b></small>
          </div>
          <div class="ad-card">
            <div class="f-row"><span>Ảnh bìa</span>
              <input type="hidden" name="cover" id="post-cover" value={p?.cover || ''} />
              <div class="pe-cover" id="post-cover-box">{p?.cover ? <img src={`/img/${p.cover}`} alt="" /> : <small>Chưa có ảnh bìa</small>}</div>
              {hasImg
                ? <label class="imp-drop post-cover-pick"><b>Kéo thả ảnh bìa vào đây</b><span class="imp-or">hoặc bấm để chọn</span><small data-empty="Ảnh ngang, tự nén khi tải lên">Ảnh ngang, tự nén khi tải lên</small><input type="file" id="post-cover-file" accept="image/*" /></label>
                : <p class="imp-wait">Kho ảnh trên Cloudflare chưa bật nên chưa tải ảnh bìa được. Bài vẫn hiện với hình minh hoạ mặc định.</p>}
              {p?.cover && <button type="button" class="btn btn-ghost" id="post-cover-del">Bỏ ảnh bìa</button>}
            </div>
          </div>
        </aside>
      </form>
      {p?.id && (
        <form method="post" action={`/admin/bai-viet/${p.id}/xoa`} class="post-del" data-loader="off" data-confirm="Xoá hẳn bài viết này? Không khôi phục được.">
          <button class="btn btn-ghost acc-del">Xoá bài viết</button>
        </form>
      )}
      <script src="/admin-images.js"></script>
      <script src="/admin-post.js"></script>
    </AdminLayout>,
  )
}

posts.get('/bai-viet/moi', (c) => editor(c, null))
posts.get('/bai-viet/:id{[0-9]+}', async (c) => {
  const p = await c.env.DB.prepare("SELECT * FROM posts WHERE id = ? AND slug NOT LIKE 'trang-%'").bind(Number(c.req.param('id'))).first<PostRow>()
  if (!p) return c.redirect('/admin/bai-viet')
  return editor(c, p)
})

posts.post('/bai-viet/luu', async (c) => {
  const f = await c.req.parseBody()
  const id = Number(f.id) || 0
  const title = String(f.title || '').trim().slice(0, 200)
  const body = String(f.body || '').trim()
  if (!title || !body) return c.redirect(id ? `/admin/bai-viet/${id}?m=thieu` : '/admin/bai-viet/moi?m=thieu')
  // Đường dẫn: lấy theo ô nhập hoặc tiêu đề; không trùng bài khác, không dùng tiền tố "trang-" (dành cho trang chính sách)
  let base = slugify(String(f.slug || '') || title) || 'bai-viet'
  if (base.startsWith('trang-')) base = 'bv-' + base
  let slug = base
  for (let i = 2; await c.env.DB.prepare('SELECT 1 FROM posts WHERE slug = ? AND id != ?').bind(slug, id).first(); i++) slug = `${base}-${i}`
  const vals = [slug, title, body, f.published ? 1 : 0, String(f.tag || '').trim() || null, String(f.excerpt || '').trim().slice(0, 300) || null, String(f.cover || '').trim() || null]
  if (id) {
    await c.env.DB.prepare("UPDATE posts SET slug = ?, title = ?, body = ?, published = ?, tag = ?, excerpt = ?, cover = ? WHERE id = ? AND slug NOT LIKE 'trang-%'").bind(...vals, id).run()
    return c.redirect(`/admin/bai-viet/${id}?m=luu`)
  }
  const r = await c.env.DB.prepare('INSERT INTO posts (slug, title, body, published, tag, excerpt, cover) VALUES (?,?,?,?,?,?,?)').bind(...vals).run()
  return c.redirect(`/admin/bai-viet/${r.meta.last_row_id}?m=luu`)
})

posts.post('/bai-viet/:id{[0-9]+}/xoa', async (c) => {
  await c.env.DB.prepare("DELETE FROM posts WHERE id = ? AND slug NOT LIKE 'trang-%'").bind(Number(c.req.param('id'))).run()
  return c.redirect('/admin/bai-viet?m=xoa')
})

// Xem trước nội dung đúng như trên web
posts.post('/api/post-preview', async (c) => {
  const { body } = await c.req.json<{ body?: string }>().catch(() => ({ body: '' }))
  return c.html(raw(renderPostBody(String(body || '')) || '<p class="muted">Chưa có nội dung.</p>'))
})
