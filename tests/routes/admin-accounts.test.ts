import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { addAdmin, loggedIn } from '../helpers/app'

const PW = 'matkhau-dai-123'
const loc = (r: Response) => r.headers.get('location')
const roleOf = (t: Awaited<ReturnType<typeof loggedIn>>, u: string) => t.db.prepare('SELECT role FROM admins WHERE username = ?').bind(u).first('role')
const count = (t: Awaited<ReturnType<typeof loggedIn>>) => t.db.prepare('SELECT COUNT(*) AS n FROM admins').first<number>('n')

describe('phân quyền theo vai trò', () => {
  const salesBlocked = ['/admin/san-pham', '/admin/sap-xep', '/admin/nhap-du-lieu', '/admin/bai-viet', '/admin/bai-viet/moi', '/admin/thong-tin']
  for (const p of salesBlocked) {
    test(`Bán hàng không vào được ${p}`, async () => {
      const t = await loggedIn('sales')
      const r = await t.call(p)
      assert.equal(r.status, 302)
      assert.equal(loc(r), '/admin?khong-quyen=1')
    })
  }
  test('Bán hàng bị chặn các API hàng hoá bằng 403', async () => {
    const t = await loggedIn('sales')
    for (const [p, m] of [['/admin/api/import/products', 'POST'], ['/admin/api/reindex', 'POST'], ['/admin/api/sheet', 'POST'], ['/admin/api/images/a.webp', 'PUT'], ['/admin/api/post-preview', 'POST']] as const) {
      const r = await t.call(p, { method: m, body: '{}', headers: { ...t.same, 'content-type': 'application/json' } })
      assert.equal(r.status, 403, p)
    }
  })
  test('Bán hàng không đăng bài / sắp xếp bằng cách gửi form thẳng', async () => {
    const t = await loggedIn('sales')
    await t.post('/admin/bai-viet/luu', { title: 'x', body: 'y' })
    await t.post('/admin/sap-xep', { 'ord:a': '1' })
    await t.post('/admin/thong-tin', { PHONE: '0911111111' })
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM posts').first('n'), 0)
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM settings').first('n'), 0)
  })
  test('Bán hàng vào được Tổng quan, Đơn hàng, Báo giá, Tài khoản', async () => {
    const t = await loggedIn('sales')
    for (const p of ['/admin', '/admin/don-hang', '/admin/bao-gia', '/admin/tai-khoan']) assert.equal((await t.call(p)).status, 200, p)
  })
  test('Nhân viên và Quản lý vào được trang hàng hoá', async () => {
    for (const role of ['staff', 'manager']) {
      const t = await loggedIn(role)
      for (const p of ['/admin/san-pham', '/admin/sap-xep', '/admin/nhap-du-lieu', '/admin/bai-viet', '/admin/thong-tin']) assert.equal((await t.call(p)).status, 200, `${role} ${p}`)
    }
  })
  test('quyền đọc lại từ DB mỗi lần: hạ quyền có hiệu lực ngay', async () => {
    const t = await loggedIn('manager')
    assert.equal((await t.call('/admin/san-pham')).status, 200)
    await t.db.prepare("UPDATE admins SET role = 'sales'").run()
    assert.equal((await t.call('/admin/san-pham')).status, 302)
  })
  test('vai trò lạ trong DB bị coi là Nhân viên (không được thêm quyền Quản lý)', async () => {
    const t = await loggedIn('manager')
    await t.db.prepare("UPDATE admins SET role = 'superadmin'").run()
    await t.post('/admin/tai-khoan/them', { username: 'x@t.vn', password: PW, role: 'staff' })
    assert.equal(await count(t), 1)
  })
})

describe('/admin/tai-khoan', () => {
  test('Quản lý thấy danh sách và form thêm; nhân viên chỉ thấy form đổi mật khẩu', async () => {
    const m = await loggedIn('manager')
    const hm = await (await m.call('/admin/tai-khoan')).text()
    assert.ok(hm.includes('Thêm tài khoản') && hm.includes('manager@test.vn'))
    const s = await loggedIn('staff')
    await addAdmin(s.db, 'khac@t.vn', PW)
    const hs = await (await s.call('/admin/tai-khoan')).text()
    assert.ok(!hs.includes('Thêm tài khoản') && !hs.includes('khac@t.vn'), 'nhân viên không thấy tài khoản khác')
    assert.ok(hs.includes('Đổi mật khẩu'))
  })
  test('Quản lý thêm tài khoản với vai trò chọn', async () => {
    const t = await loggedIn('manager')
    const r = await t.post('/admin/tai-khoan/them', { username: ' NhanVien@T.vn ', password: PW, role: 'sales' })
    assert.equal(loc(r), '/admin/tai-khoan?m=them')
    assert.equal(await roleOf(t, 'nhanvien@t.vn'), 'sales', 'tên lưu chữ thường')
  })
  test('thêm tài khoản: vai trò lạ thành Nhân viên, không phải Quản lý', async () => {
    const t = await loggedIn('manager')
    await t.post('/admin/tai-khoan/them', { username: 'a@t.vn', password: PW, role: 'manager; DROP' })
    assert.equal(await roleOf(t, 'a@t.vn'), 'staff')
  })
  test('thêm tài khoản: trùng tên (không phân biệt hoa thường), mật khẩu ngắn, thiếu tên', async () => {
    const t = await loggedIn('manager')
    assert.equal(loc(await t.post('/admin/tai-khoan/them', { username: 'MANAGER@test.vn', password: PW })), '/admin/tai-khoan?m=trung')
    assert.equal(loc(await t.post('/admin/tai-khoan/them', { username: 'b@t.vn', password: 'ngan' })), '/admin/tai-khoan?m=ngan')
    assert.equal(loc(await t.post('/admin/tai-khoan/them', { username: ' ', password: PW })), '/admin/tai-khoan?m=thieu')
    assert.equal(await count(t), 1)
  })
  test('nhân viên và Bán hàng không thêm / xoá / đổi quyền được', async () => {
    for (const role of ['staff', 'sales']) {
      const t = await loggedIn(role)
      await addAdmin(t.db, 'muctieu@t.vn', PW, 'staff')
      assert.equal(loc(await t.post('/admin/tai-khoan/them', { username: 'x@t.vn', password: PW })), '/admin/tai-khoan?m=quyen')
      assert.equal(loc(await t.post('/admin/tai-khoan/xoa', { id: '2' })), '/admin/tai-khoan?m=quyen')
      assert.equal(loc(await t.post('/admin/tai-khoan/quyen', { id: '2', role: 'manager' })), '/admin/tai-khoan?m=quyen')
      assert.equal(await count(t), 2)
      assert.equal(await roleOf(t, 'muctieu@t.vn'), 'staff')
    }
  })
  test('Quản lý đổi quyền người khác', async () => {
    const t = await loggedIn('manager')
    await addAdmin(t.db, 'a@t.vn', PW, 'staff')
    assert.equal(loc(await t.post('/admin/tai-khoan/quyen', { id: '2', role: 'sales' })), '/admin/tai-khoan?m=quyenok')
    assert.equal(await roleOf(t, 'a@t.vn'), 'sales')
  })
  test('không tự đổi quyền hoặc tự xoá mình', async () => {
    const t = await loggedIn('manager')
    assert.equal(loc(await t.post('/admin/tai-khoan/quyen', { id: '1', role: 'sales' })), '/admin/tai-khoan?m=minh')
    assert.equal(loc(await t.post('/admin/tai-khoan/xoa', { id: '1' })), '/admin/tai-khoan?m=minh')
    assert.equal(await roleOf(t, 'manager@test.vn'), 'manager')
    assert.equal(await count(t), 1)
  })
  test('xoá tài khoản khác: người đó mất phiên ngay', async () => {
    const t = await loggedIn('manager')
    await addAdmin(t.db, 'a@t.vn', PW, 'staff')
    const saved = new Map(t.cookies)
    const login = await t.call('/admin/dang-nhap', { method: 'POST', body: new URLSearchParams({ username: 'a@t.vn', password: PW }), headers: { ...t.same, 'cf-connecting-ip': '2.2.2.2', cookie: 'x=1' } })
    const cookieA = login.headers.get('set-cookie')!.split(';')[0]
    // trả lại phiên của Quản lý (call() tự lưu cookie mới vào kho)
    t.cookies.clear()
    saved.forEach((v, k) => t.cookies.set(k, v))
    assert.equal((await t.call('/admin', { headers: { cookie: cookieA } })).status, 200)
    assert.equal(loc(await t.post('/admin/tai-khoan/xoa', { id: '2' })), '/admin/tai-khoan?m=xoa')
    assert.equal((await t.call('/admin', { headers: { cookie: cookieA } })).status, 302)
  })
  test('id lạ không gây lỗi', async () => {
    const t = await loggedIn('manager')
    for (const id of ['999', 'abc', '', '-1']) {
      assert.ok((await t.post('/admin/tai-khoan/xoa', { id })).status < 400)
      assert.ok((await t.post('/admin/tai-khoan/quyen', { id, role: 'staff' })).status < 400)
    }
    assert.equal(await count(t), 1)
  })
  test('luôn còn ít nhất một Quản lý', async () => {
    const t = await loggedIn('manager')
    await addAdmin(t.db, 'a@t.vn', PW, 'staff')
    await t.post('/admin/tai-khoan/quyen', { id: '1', role: 'staff' })
    await t.post('/admin/tai-khoan/xoa', { id: '1' })
    assert.equal(await t.db.prepare("SELECT COUNT(*) AS n FROM admins WHERE role = 'manager'").first('n'), 1)
  })
})

describe('đổi mật khẩu', () => {
  const body = (o: Record<string, string> = {}) => ({ current: PW, password: 'matkhau-moi-456', password2: 'matkhau-moi-456', ...o })

  test('đổi thành công: dùng được mật khẩu mới, mật khẩu cũ hết dùng', async () => {
    const t = await loggedIn('manager')
    assert.equal(loc(await t.post('/admin/tai-khoan/doi-mat-khau', body())), '/admin/tai-khoan?m=doi')
    t.cookies.clear()
    assert.equal((await t.post('/admin/dang-nhap', { username: 'manager@test.vn', password: PW })).status, 401)
    assert.equal(loc(await t.post('/admin/dang-nhap', { username: 'manager@test.vn', password: 'matkhau-moi-456' })), '/admin')
  })
  test('máy đang đổi vẫn đăng nhập, máy khác bị đăng xuất', async () => {
    const t = await loggedIn('manager')
    const cu = [...t.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    await t.post('/admin/tai-khoan/doi-mat-khau', body())
    assert.equal((await t.call('/admin')).status, 200, 'máy đang dùng được cấp phiên mới')
    assert.equal((await t.call('/admin', { headers: { cookie: cu } })).status, 302, 'phiên cũ hết hiệu lực')
  })
  test('sai mật khẩu hiện tại, hai lần nhập khác nhau, mật khẩu ngắn đều bị từ chối', async () => {
    const t = await loggedIn('manager')
    assert.equal(loc(await t.post('/admin/tai-khoan/doi-mat-khau', body({ current: 'sai' }))), '/admin/tai-khoan?m=sai')
    assert.equal(loc(await t.post('/admin/tai-khoan/doi-mat-khau', body({ password2: 'khac-khac-khac' }))), '/admin/tai-khoan?m=khop')
    assert.equal(loc(await t.post('/admin/tai-khoan/doi-mat-khau', body({ password: 'ngan', password2: 'ngan' }))), '/admin/tai-khoan?m=ngan')
    t.cookies.clear()
    assert.equal(loc(await t.post('/admin/dang-nhap', { username: 'manager@test.vn', password: PW })), '/admin', 'mật khẩu cũ còn nguyên')
  })
  test('mọi vai trò đều tự đổi được mật khẩu của mình', async () => {
    for (const role of ['staff', 'sales']) {
      const t = await loggedIn(role)
      assert.equal(loc(await t.post('/admin/tai-khoan/doi-mat-khau', body())), '/admin/tai-khoan?m=doi', role)
    }
  })
})

describe('đặt lại mật khẩu cho người khác (28/12)', () => {
  const pwOf = async (r: Response) => (await r.text()).match(/<code>(Dqt-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4})<\/code>/)?.[1]
  test('Quản lý đặt lại: hiện mật khẩu mới 1 lần, mật khẩu mới vào được, mật khẩu cũ không', async () => {
    const t = await loggedIn('manager')
    await addAdmin(t.db, 'nv@t.vn', PW, 'staff')
    const r = await t.post('/admin/tai-khoan/dat-lai', { id: '2' })
    assert.equal(r.status, 200)
    const pw = await pwOf(r)
    assert.ok(pw, 'không thấy mật khẩu tạm trên trang')
    const login = (p: string) => t.call('/admin/dang-nhap', { method: 'POST', body: new URLSearchParams({ username: 'nv@t.vn', password: p }), headers: { ...t.same, cookie: '', 'cf-connecting-ip': '9.9.9.9' } })
    assert.equal((await login(PW)).status, 401)
    assert.equal((await login(pw!)).status, 302)
  })
  test('phiên cũ của người được đặt lại bị đăng xuất', async () => {
    const nv = await loggedIn('staff')
    await addAdmin(nv.db, 'ql@t.vn', PW, 'manager')
    assert.equal((await nv.call('/admin')).status, 200)
    // Quản lý đăng nhập trên cùng DB rồi đặt lại cho nhân viên (id 1)
    const cookie = nv.cookies.get('mlot_admin')
    assert.ok(cookie, 'chưa có cookie phiên')
    nv.cookies.clear()
    assert.equal((await nv.post('/admin/dang-nhap', { username: 'ql@t.vn', password: PW })).status, 302)
    assert.equal((await nv.post('/admin/tai-khoan/dat-lai', { id: '1' })).status, 200)
    nv.cookies.clear()
    if (cookie) nv.cookies.set('mlot_admin', cookie)
    assert.equal((await nv.call('/admin')).status, 302)
  })
  test('gỡ khoá đăng nhập sai của tài khoản đó', async () => {
    const t = await loggedIn('manager')
    await addAdmin(t.db, 'nv@t.vn', PW, 'staff')
    await t.db.prepare("INSERT INTO rate_limits (k, n, reset_at) VALUES ('login:u:nv@t.vn', 30, 9999999999), ('login:p:nv@t.vn:1.2.3.4', 5, 9999999999), ('login:u:khac@t.vn', 5, 9999999999)").run()
    await t.post('/admin/tai-khoan/dat-lai', { id: '2' })
    const ks = (await t.db.prepare('SELECT k FROM rate_limits ORDER BY k').all<{ k: string }>()).results.map((r) => r.k)
    assert.deepEqual(ks.filter((k) => k.includes('nv@t.vn')), [])
    assert.ok(ks.includes('login:u:khac@t.vn'))
  })
  test('không tự đặt lại mình; Nhân viên, Bán hàng không đặt lại được', async () => {
    const t = await loggedIn('manager')
    assert.equal(loc(await t.post('/admin/tai-khoan/dat-lai', { id: '1' })), '/admin/tai-khoan?m=minh')
    for (const role of ['staff', 'sales']) {
      const s = await loggedIn(role)
      await addAdmin(s.db, 'khac@t.vn', PW, 'manager')
      const before = await s.db.prepare("SELECT pass_hash FROM admins WHERE username = 'khac@t.vn'").first('pass_hash')
      assert.equal(loc(await s.post('/admin/tai-khoan/dat-lai', { id: '2' })), '/admin/tai-khoan?m=quyen', role)
      assert.equal(await s.db.prepare("SELECT pass_hash FROM admins WHERE username = 'khac@t.vn'").first('pass_hash'), before)
    }
  })
  test('id lạ không gây lỗi', async () => {
    const t = await loggedIn('manager')
    for (const id of ['999', 'abc', '', '-1']) assert.ok((await t.post('/admin/tai-khoan/dat-lai', { id })).status < 400, id)
  })
})
