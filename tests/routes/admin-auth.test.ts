import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { serializeSigned } from 'hono/utils/cookie'
import { setup, addAdmin, loggedIn, SECRET } from '../helpers/app'

const PW = 'matkhau-dai-123'
const loc = (r: Response) => r.headers.get('location')
const login = (t: ReturnType<typeof setup>, username: string, password: string, headers: Record<string, string> = {}) =>
  t.post('/admin/dang-nhap', { username, password }, headers)

describe('chưa đăng nhập', () => {
  test('trang quản trị chuyển về đăng nhập', async () => {
    const t = setup()
    for (const p of ['/admin', '/admin/san-pham', '/admin/don-hang', '/admin/tai-khoan', '/admin/bai-viet', '/admin/thong-tin', '/admin/nhap-du-lieu']) {
      const r = await t.call(p)
      assert.equal(r.status, 302, p)
      assert.equal(loc(r), '/admin/dang-nhap', p)
    }
  })
  test('API quản trị trả 401 JSON, không chuyển hướng', async () => {
    const t = setup()
    for (const [p, m] of [['/admin/api/reindex', 'POST'], ['/admin/api/import/products', 'POST'], ['/admin/api/trang-thai', 'POST'], ['/admin/api/sheet', 'POST'], ['/admin/api/images/a.webp', 'PUT']] as const) {
      const r = await t.call(p, { method: m, body: '{}', headers: { ...t.same, 'content-type': 'application/json' } })
      assert.equal(r.status, 401, p)
    }
  })
  test('trang đăng nhập mở được, không lưu cache', async () => {
    const r = await setup().call('/admin/dang-nhap')
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
  })
  test('cookie giả, rỗng hoặc ký sai khoá bị từ chối', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (const c of ['mlot_admin=a@t.vn|9999999999|x|0', 'mlot_admin=', 'mlot_admin=abc.def', 'khac=1']) {
      assert.equal(loc(await t.call('/admin', { headers: { cookie: c } })), '/admin/dang-nhap', c)
    }
    const bad = await serializeSigned('mlot_admin', `a@t.vn|${Math.floor(Date.now() / 1000)}|x|0`, 'khoa-khac-hoan-toan')
    assert.equal(loc(await t.call('/admin', { headers: { cookie: bad.split(';')[0] } })), '/admin/dang-nhap')
  })
})

describe('đăng nhập', () => {
  test('đúng mật khẩu: vào /admin, cookie httpOnly + Secure + SameSite=Lax + path /admin', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const r = await login(t, 'a@t.vn', PW)
    assert.equal(r.status, 302)
    assert.equal(loc(r), '/admin')
    const sc = r.headers.get('set-cookie')!
    assert.match(sc, /mlot_admin=/)
    assert.match(sc, /HttpOnly/i)
    assert.match(sc, /Secure/i)
    assert.match(sc, /SameSite=Lax/i)
    assert.match(sc, /Path=\/admin/i)
    assert.match(sc, /Max-Age=604800/i)
    assert.equal((await t.call('/admin')).status, 200)
  })
  test('tên đăng nhập không phân biệt hoa thường, bỏ khoảng trắng', async () => {
    const t = setup(); await addAdmin(t.db, 'Admin@T.vn', PW)
    assert.equal(loc(await login(t, '  admin@t.VN ', PW)), '/admin')
  })
  test('sai mật khẩu hoặc sai tên: 401, cùng một thông báo, không có cookie', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const r1 = await login(t, 'a@t.vn', 'sai')
    const r2 = await login(t, 'khong-co@t.vn', PW)
    assert.equal(r1.status, 401)
    assert.equal(r2.status, 401)
    assert.equal(r1.headers.get('set-cookie'), null)
    const [b1, b2] = [await r1.text(), await r2.text()]
    assert.ok(b1.includes('Sai tên đăng nhập hoặc mật khẩu') && b2.includes('Sai tên đăng nhập hoặc mật khẩu'))
  })
  test('không lộ mã băm hay salt trong trang', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const h = await (await login(t, 'a@t.vn', 'sai')).text()
    assert.ok(!/[0-9a-f]{64}/.test(h))
  })
  test('thiếu trường, trường quá dài không gây lỗi 500', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    assert.equal((await t.post('/admin/dang-nhap', {})).status, 401)
    assert.equal((await login(t, 'x'.repeat(10000), 'y'.repeat(10000))).status, 401)
  })
  test("ký tự SQL trong tên đăng nhập không vượt qua được", async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    assert.equal((await login(t, "' OR '1'='1", "' OR '1'='1")).status, 401)
    assert.equal((await login(t, "a@t.vn' --", 'x')).status, 401)
  })
  test('gửi từ web khác bị chặn 403', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const r = await t.call('/admin/dang-nhap', { method: 'POST', body: new URLSearchParams({ username: 'a@t.vn', password: PW }), headers: { origin: 'https://evil.com' } })
    assert.equal(r.status, 403)
  })
})

describe('khoá đăng nhập sai nhiều lần', () => {
  test('sai 5 lần cùng tài khoản + IP thì khoá, kể cả khi lần 6 đúng mật khẩu', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (let i = 0; i < 5; i++) assert.equal((await login(t, 'a@t.vn', 'sai')).status, 401)
    const r = await login(t, 'a@t.vn', PW)
    assert.equal(r.status, 429)
    assert.ok((await r.text()).includes('quá nhiều lần'))
  })
  test('IP khác không bị ảnh hưởng: kẻ lạ không khoá được chủ tài khoản', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (let i = 0; i < 8; i++) await login(t, 'a@t.vn', 'sai', { 'cf-connecting-ip': '6.6.6.6' })
    assert.equal((await login(t, 'a@t.vn', 'sai', { 'cf-connecting-ip': '6.6.6.6' })).status, 429)
    assert.equal(loc(await login(t, 'a@t.vn', PW, { 'cf-connecting-ip': '7.7.7.7' })), '/admin')
  })
  test('dò từ nhiều IP: quá 30 lần sai trên một tài khoản thì khoá mọi IP', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (let i = 0; i < 30; i++) await login(t, 'a@t.vn', 'sai', { 'cf-connecting-ip': `10.0.${Math.floor(i / 4)}.${i % 4}` })
    assert.equal((await login(t, 'a@t.vn', PW, { 'cf-connecting-ip': '99.99.99.99' })).status, 429)
  })
  test('một IP thử quá 20 lần (nhiều tên khác nhau) thì khoá IP đó', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (let i = 0; i < 20; i++) await login(t, `ten${i}@t.vn`, 'sai')
    assert.equal((await login(t, 'a@t.vn', PW)).status, 429)
  })
  test('đăng nhập đúng xoá bộ đếm của cặp tài khoản + IP', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (let i = 0; i < 4; i++) await login(t, 'a@t.vn', 'sai')
    assert.equal(loc(await login(t, 'a@t.vn', PW)), '/admin')
    for (let i = 0; i < 4; i++) assert.equal((await login(t, 'a@t.vn', 'sai')).status, 401)
  })
  test('tên viết hoa/thường khác nhau vẫn tính chung một tài khoản', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (const n of ['A@t.vn', 'a@T.vn', 'A@T.VN', 'a@t.vn', 'a@t.vn']) await login(t, n, 'sai')
    assert.equal((await login(t, 'a@t.vn', PW)).status, 429)
  })
  test('hết thời gian khoá thì đăng nhập lại được', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    for (let i = 0; i < 5; i++) await login(t, 'a@t.vn', 'sai')
    await t.db.prepare('UPDATE rate_limits SET reset_at = 1').run()
    assert.equal(loc(await login(t, 'a@t.vn', PW)), '/admin')
  })
})

describe('đăng xuất và thu hồi phiên', () => {
  test('POST /dang-xuat: về trang đăng nhập, cookie bị xoá', async () => {
    const t = await loggedIn()
    const r = await t.post('/admin/dang-xuat', {})
    assert.equal(r.status, 303)
    assert.equal(loc(r), '/admin/dang-nhap')
    assert.equal(loc(await t.call('/admin')), '/admin/dang-nhap')
  })
  test('cookie cũ (bị lấy trộm) hết hiệu lực sau khi đăng xuất', async () => {
    const t = await loggedIn()
    const stolen = [...t.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    assert.equal((await t.call('/admin', { headers: { cookie: stolen } })).status, 200)
    await t.post('/admin/dang-xuat', {})
    const r = await t.call('/admin', { headers: { cookie: stolen } })
    assert.equal(r.status, 302)
    assert.equal(loc(r), '/admin/dang-nhap')
  })
  test('đăng xuất ở một máy thì máy khác của cùng tài khoản cũng hết phiên', async () => {
    const t = await loggedIn()
    const maynay = [...t.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    // máy thứ hai đăng nhập cùng tài khoản
    t.cookies.clear()
    assert.equal(loc(await login(t, 'manager@test.vn', PW)), '/admin')
    assert.equal((await t.call('/admin', { headers: { cookie: maynay } })).status, 200)
    await t.post('/admin/dang-xuat', {})
    assert.equal((await t.call('/admin', { headers: { cookie: maynay } })).status, 302)
  })
  test('đăng nhập lại sau khi đăng xuất vẫn vào được', async () => {
    const t = await loggedIn()
    await t.post('/admin/dang-xuat', {})
    assert.equal(loc(await login(t, 'manager@test.vn', PW)), '/admin')
    assert.equal((await t.call('/admin')).status, 200)
  })
  test('GET /dang-xuat không đăng xuất (chống bị ép đăng xuất từ trang khác)', async () => {
    const t = await loggedIn()
    await t.call('/admin/dang-xuat')
    assert.equal((await t.call('/admin')).status, 200)
  })
  test('POST /dang-xuat từ web khác bị chặn', async () => {
    const t = await loggedIn()
    const r = await t.call('/admin/dang-xuat', { method: 'POST', headers: { origin: 'https://evil.com' } })
    assert.equal(r.status, 403)
    assert.equal((await t.call('/admin')).status, 200)
  })
  test('chưa chạy migration 0009 (không có cột token_ver) vẫn đăng nhập, đăng xuất bình thường', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    t.db.sqlite.exec('ALTER TABLE admins DROP COLUMN token_ver')
    assert.equal(loc(await login(t, 'a@t.vn', PW)), '/admin')
    assert.equal((await t.call('/admin')).status, 200)
    assert.equal((await t.post('/admin/dang-xuat', {})).status, 303)
  })
})

describe('hết hạn và vô hiệu hoá phiên', () => {
  const cookieFor = async (user: string, iatSec: number, fp: string, ver = 0) =>
    (await serializeSigned('mlot_admin', `${user}|${iatSec}|${fp}|${ver}`, SECRET)).split(';')[0]
  const fpOf = async (t: ReturnType<typeof setup>, u: string) => ((await t.db.prepare('SELECT pass_hash FROM admins WHERE username = ?').bind(u).first<{ pass_hash: string }>())!).pass_hash.slice(0, 16)

  test('cookie ký đúng, còn hạn thì vào được', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const c = await cookieFor('a@t.vn', Math.floor(Date.now() / 1000), await fpOf(t, 'a@t.vn'))
    assert.equal((await t.call('/admin', { headers: { cookie: c } })).status, 200)
  })
  test('quá 7 ngày thì hết hạn dù cookie còn', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const c = await cookieFor('a@t.vn', Math.floor(Date.now() / 1000) - 8 * 86400, await fpOf(t, 'a@t.vn'))
    assert.equal(loc(await t.call('/admin', { headers: { cookie: c } })), '/admin/dang-nhap')
  })
  test('cookie kiểu cũ (3 phần, chưa có số phiên bản) vẫn dùng được', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const c = (await serializeSigned('mlot_admin', `a@t.vn|${Math.floor(Date.now() / 1000)}|${await fpOf(t, 'a@t.vn')}`, SECRET)).split(';')[0]
    assert.equal((await t.call('/admin', { headers: { cookie: c } })).status, 200)
  })
  test('dấu vân tay mật khẩu sai thì từ chối', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const c = await cookieFor('a@t.vn', Math.floor(Date.now() / 1000), 'sai-van-tay-0000')
    assert.equal(loc(await t.call('/admin', { headers: { cookie: c } })), '/admin/dang-nhap')
  })
  test('số phiên bản không khớp thì từ chối', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    const c = await cookieFor('a@t.vn', Math.floor(Date.now() / 1000), await fpOf(t, 'a@t.vn'), 5)
    assert.equal(loc(await t.call('/admin', { headers: { cookie: c } })), '/admin/dang-nhap')
  })
  test('tài khoản bị xoá thì phiên mất hiệu lực', async () => {
    const t = await loggedIn()
    await t.db.prepare('DELETE FROM admins').run()
    assert.equal(loc(await t.call('/admin')), '/admin/dang-nhap')
  })
})

describe('tạo tài khoản đầu tiên (/admin/cai-dat)', () => {
  test('chưa có tài khoản nào: mở form, tạo được tài khoản Quản lý rồi đăng nhập', async () => {
    const t = setup()
    assert.equal((await t.call('/admin/cai-dat')).status, 200)
    const r = await t.post('/admin/cai-dat', { username: 'chu@t.vn', password: 'matkhau-dai-123' })
    assert.equal(loc(r), '/admin/dang-nhap')
    assert.equal(await t.db.prepare('SELECT role FROM admins').first('role'), 'manager')
    assert.equal(loc(await login(t, 'chu@t.vn', 'matkhau-dai-123')), '/admin')
  })
  test('mật khẩu dưới 10 ký tự hoặc thiếu tên thì không tạo', async () => {
    const t = setup()
    await t.post('/admin/cai-dat', { username: 'chu@t.vn', password: 'ngan' })
    await t.post('/admin/cai-dat', { username: '', password: 'matkhau-dai-123' })
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM admins').first('n'), 0)
  })
  test('đã có tài khoản thì đóng, không tạo thêm được', async () => {
    const t = setup(); await addAdmin(t.db, 'a@t.vn', PW)
    assert.equal(loc(await t.call('/admin/cai-dat')), '/admin/dang-nhap')
    await t.post('/admin/cai-dat', { username: 'ke-gian@t.vn', password: 'matkhau-dai-123' })
    assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM admins').first('n'), 1)
  })
  test('mật khẩu lưu dạng băm, không lưu chữ thường', async () => {
    const t = setup()
    await t.post('/admin/cai-dat', { username: 'chu@t.vn', password: 'matkhau-dai-123' })
    const a = (await t.db.prepare('SELECT * FROM admins').first<{ pass_hash: string; salt: string }>())!
    assert.match(a.pass_hash, /^[0-9a-f]{64}$/)
    assert.match(a.salt, /^[0-9a-f]{32}$/)
  })
})

describe('trang quản trị bị ẩn theo lịch', () => {
  test('HIDE=admin thì /admin là 404', async () => assert.equal((await setup({ HIDE: 'admin' }).call('/admin/dang-nhap')).status, 404))
})
