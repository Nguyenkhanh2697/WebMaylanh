// Tài khoản quản trị (07/12): xem danh sách, thêm tài khoản có chọn quyền, đổi quyền, đổi mật khẩu của mình, xoá tài khoản khác.
// Chỉ quyền Quản lý được quản lý tài khoản; quyền khác chỉ đổi mật khẩu của mình. Quyền: src/lib/roles.ts, cột admins.role.
// Tên đăng nhập lưu chữ thường, so sánh không phân biệt hoa thường.
import { Hono } from 'hono'
import type { AppEnv } from '../lib/types'
import { hashPassword, randomSalt, verifyPassword } from '../lib/auth'
import { ROLES, roleOf } from '../lib/roles'
import { AdminLayout } from '../views/admin-layout'
import { startSession } from '../lib/session'

export const accounts = new Hono<AppEnv>()
const MIN = 10

const MSG: Record<string, [ok: boolean, text: string]> = {
  them: [true, 'Đã thêm tài khoản.'],
  doi: [true, 'Đã đổi mật khẩu. Các máy khác đang đăng nhập tài khoản này đã bị đăng xuất.'],
  xoa: [true, 'Đã xoá tài khoản.'],
  quyenok: [true, 'Đã đổi quyền.'],
  trung: [false, 'Tên đăng nhập này đã có.'],
  ngan: [false, `Mật khẩu cần ít nhất ${MIN} ký tự.`],
  thieu: [false, 'Vui lòng nhập tên đăng nhập.'],
  sai: [false, 'Mật khẩu hiện tại chưa đúng.'],
  khop: [false, 'Hai lần nhập mật khẩu mới chưa giống nhau.'],
  minh: [false, 'Không xoá hoặc đổi quyền được tài khoản đang đăng nhập.'],
  quyen: [false, 'Chỉ tài khoản Quản lý mới thêm, xoá hoặc đổi quyền tài khoản.'],
}

accounts.get('/tai-khoan', async (c) => {
  const me = c.get('admin') || ''
  const manager = c.get('role') === 'manager'
  const { results } = await c.env.DB.prepare('SELECT id, username, role FROM admins ORDER BY id').all<{ id: number; username: string; role: string }>()
  const m = MSG[c.req.query('m') || '']
  // Tài khoản đang đăng nhập xếp đầu, sau đó tới các tài khoản khác theo thứ tự tạo
  const isMe = (u: string) => u.toLowerCase() === me.toLowerCase()
  const list = [...results.filter((a) => isMe(a.username)), ...results.filter((a) => !isMe(a.username))]
  const myRole = ROLES.find((r) => r.value === c.get('role'))
  return c.html(
    <AdminLayout title="Tài khoản" sub={manager ? 'Người được vào trang quản trị. Mỗi người nên có tài khoản riêng.' : `Đang đăng nhập bằng ${me} · quyền ${myRole?.label}.`} active="accounts" v={c.var}>
      {m && <div class={m[0] ? 'notice-ok' : 'notice-err'}>{m[1]}</div>}
      {manager && <div class="ad-card ad-table-card acc-list">
        <div class="ad-card-head"><span>{results.length} tài khoản</span></div>
        <table class="ad-table">
          <thead><tr><th>Tên đăng nhập</th><th>Quyền</th><th></th></tr></thead>
          <tbody>
            {list.map((a) => {
              const self = isMe(a.username)
              const role = roleOf(a.role)
              return (
                <tr>
                  <td data-label="Tên đăng nhập"><b>{a.username}</b>{self && <span class="ad-pill good acc-me">Đang đăng nhập</span>}</td>
                  <td data-label="Quyền">
                    {self ? <span class="ad-muted">{ROLES.find((r) => r.value === role)!.label}</span> : (
                      <form method="post" action="/admin/tai-khoan/quyen" data-loader="off" class="acc-role">
                        <input type="hidden" name="id" value={String(a.id)} />
                        <select name="role" onchange="this.form.submit()" aria-label={`Quyền của ${a.username}`}>
                          {ROLES.map((r) => <option value={r.value} selected={r.value === role}>{r.label}</option>)}
                        </select>
                      </form>
                    )}
                  </td>
                  <td class="ad-num">
                    {!self && (
                      <form method="post" action="/admin/tai-khoan/xoa" data-loader="off" onsubmit={`return confirm('Xoá tài khoản ${a.username}? Người này sẽ không vào quản trị được nữa.')`}>
                        <input type="hidden" name="id" value={String(a.id)} />
                        <button class="btn btn-ghost acc-del">Xoá</button>
                      </form>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <ul class="acc-roles">{ROLES.map((r) => <li><b>{r.label}:</b> {r.hint}</li>)}</ul>
      </div>}
      <div class={manager ? 'acc-forms' : 'acc-forms one'}>
        {manager && <form method="post" action="/admin/tai-khoan/them" class="form ad-card ad-form-card" data-loader="Đang thêm tài khoản…">
          <h2 class="acc-h">Thêm tài khoản</h2>
          <label class="f-row"><span>Tên đăng nhập (email) <i>*</i></span><input name="username" type="email" placeholder="vd. nhanvien@maylanhoto.com.vn" required autocomplete="off" /></label>
          <label class="f-row"><span>Mật khẩu <i>*</i></span><input name="password" type="password" placeholder={`Tối thiểu ${MIN} ký tự`} minlength={MIN} required autocomplete="new-password" /></label>
          <label class="f-row"><span>Quyền <i>*</i></span>
            <select name="role">{ROLES.map((r) => <option value={r.value} selected={r.value === 'staff'}>{r.label}</option>)}</select>
          </label>
          <button class="btn btn-primary">Thêm tài khoản</button>
        </form>}
        <form method="post" action="/admin/tai-khoan/doi-mat-khau" class="form ad-card ad-form-card" data-loader="Đang đổi mật khẩu…">
          <h2 class="acc-h">Đổi mật khẩu tài khoản đang đăng nhập</h2>
          <label class="f-row"><span>Mật khẩu hiện tại <i>*</i></span><input name="current" type="password" required autocomplete="current-password" /></label>
          <label class="f-row"><span>Mật khẩu mới <i>*</i></span><input name="password" type="password" placeholder={`Tối thiểu ${MIN} ký tự`} minlength={MIN} required autocomplete="new-password" /></label>
          <label class="f-row"><span>Nhập lại mật khẩu mới <i>*</i></span><input name="password2" type="password" minlength={MIN} required autocomplete="new-password" /></label>
          <button class="btn btn-primary">Đổi mật khẩu</button>
        </form>
      </div>
    </AdminLayout>,
  )
})

const back = (m: string) => `/admin/tai-khoan?m=${m}`

accounts.post('/tai-khoan/them', async (c) => {
  if (c.get('role') !== 'manager') return c.redirect(back('quyen'))
  const f = await c.req.parseBody()
  const username = String(f.username || '').trim().toLowerCase()
  const password = String(f.password || '')
  if (!username) return c.redirect(back('thieu'))
  if (password.length < MIN) return c.redirect(back('ngan'))
  const dup = await c.env.DB.prepare('SELECT 1 FROM admins WHERE lower(username) = ?').bind(username).first()
  if (dup) return c.redirect(back('trung'))
  const salt = randomSalt()
  await c.env.DB.prepare('INSERT INTO admins (username, pass_hash, salt, role) VALUES (?,?,?,?)')
    .bind(username, await hashPassword(password, salt), salt, roleOf(f.role))
    .run()
  return c.redirect(back('them'))
})

// Đổi quyền tài khoản khác (không tự đổi quyền mình, để luôn còn ít nhất 1 Quản lý)
accounts.post('/tai-khoan/quyen', async (c) => {
  if (c.get('role') !== 'manager') return c.redirect(back('quyen'))
  const f = await c.req.parseBody()
  const row = await c.env.DB.prepare('SELECT username FROM admins WHERE id = ?').bind(Number(f.id)).first<{ username: string }>()
  if (!row) return c.redirect(back(''))
  if (row.username.toLowerCase() === (c.get('admin') || '').toLowerCase()) return c.redirect(back('minh'))
  await c.env.DB.prepare('UPDATE admins SET role = ? WHERE id = ?').bind(roleOf(f.role), Number(f.id)).run()
  return c.redirect(back('quyenok'))
})

accounts.post('/tai-khoan/doi-mat-khau', async (c) => {
  const f = await c.req.parseBody()
  const password = String(f.password || '')
  if (password.length < MIN) return c.redirect(back('ngan'))
  if (password !== String(f.password2 || '')) return c.redirect(back('khop'))
  const user = await c.env.DB.prepare('SELECT id, pass_hash, salt FROM admins WHERE lower(username) = lower(?)')
    .bind(c.get('admin'))
    .first<{ id: number; pass_hash: string; salt: string }>()
  if (!user || !(await verifyPassword(String(f.current || ''), user.salt, user.pass_hash))) return c.redirect(back('sai'))
  const salt = randomSalt()
  const hash = await hashPassword(password, salt)
  await c.env.DB.prepare('UPDATE admins SET pass_hash = ?, salt = ? WHERE id = ?').bind(hash, salt, user.id).run()
  // Phiên ở máy khác hết hiệu lực; máy đang dùng được cấp phiên mới
  await startSession(c, c.get('admin') || '', hash)
  return c.redirect(back('doi'))
})

accounts.post('/tai-khoan/xoa', async (c) => {
  if (c.get('role') !== 'manager') return c.redirect(back('quyen'))
  const id = Number((await c.req.parseBody()).id)
  const row = await c.env.DB.prepare('SELECT username FROM admins WHERE id = ?').bind(id).first<{ username: string }>()
  if (!row) return c.redirect(back(''))
  if (row.username.toLowerCase() === (c.get('admin') || '').toLowerCase()) return c.redirect(back('minh'))
  await c.env.DB.prepare('DELETE FROM admins WHERE id = ?').bind(id).run()
  return c.redirect(back('xoa'))
})
