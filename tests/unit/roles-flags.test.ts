import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { canOpen, canSeeNav, roleOf, roleLabel, ROLES } from '../../src/lib/roles'
import { hidden, blockedFeature, isMainHost, OPEN_DATE } from '../../src/lib/flags'

describe('roleOf / roleLabel', () => {
  test('giá trị lạ hoặc rỗng về Nhân viên (quyền giữa), không về Quản lý', () => {
    for (const v of [undefined, null, '', 'root', 'ADMIN', 1]) assert.equal(roleOf(v), 'staff')
  })
  test('giữ nguyên 3 quyền hợp lệ', () => {
    for (const r of ['manager', 'staff', 'sales']) assert.equal(roleOf(r), r)
  })
  test('nhãn tiếng Việt', () => {
    assert.equal(roleLabel('manager'), 'Quản lý')
    assert.equal(roleLabel('sales'), 'Bán hàng')
    assert.equal(ROLES.length, 3)
  })
})

describe('canOpen: quyền Bán hàng', () => {
  const blocked = [
    '/admin/san-pham', '/admin/sap-xep', '/admin/nhap-du-lieu', '/admin/nhap-excel', '/admin/anh', '/admin/bai-viet', '/admin/bai-viet/12',
    '/admin/bai-viet/moi', '/admin/thong-tin', '/admin/api/post-preview', '/admin/api/import/products', '/admin/api/import/fitments',
    '/admin/api/sheet', '/admin/api/reindex', '/admin/api/images/a.webp',
  ]
  for (const p of blocked) test(`Bán hàng bị chặn ${p}`, () => assert.equal(canOpen('sales', p), false))

  const allowed = ['/admin', '/admin/', '/admin/don-hang', '/admin/don-hang/5', '/admin/bao-gia', '/admin/bao-gia/xuat', '/admin/api/trang-thai', '/admin/tai-khoan']
  for (const p of allowed) test(`Bán hàng được vào ${p}`, () => assert.equal(canOpen('sales', p), true))

  test('không bị lách bằng tiền tố giống tên', () => {
    assert.equal(canOpen('sales', '/admin/san-pham-khac'), true, 'trang khác, không phải /admin/san-pham')
  })
  test('Quản lý và Nhân viên vào được hết', () => {
    for (const r of ['manager', 'staff'] as const) for (const p of blocked) assert.equal(canOpen(r, p), true)
  })
  test('canSeeNav giống canOpen', () => {
    assert.equal(canSeeNav('sales', '/admin/san-pham'), false)
    assert.equal(canSeeNav('staff', '/admin/san-pham'), true)
  })
})

describe('hidden / blockedFeature', () => {
  const env = (HIDE: string) => ({ HIDE }) as never
  test('hidden tách theo dấu phẩy, bỏ khoảng trắng và ô trống', () => {
    assert.deepEqual([...hidden(env(' cart , vin ,,'))].sort(), ['cart', 'vin'])
    assert.equal(hidden(env('')).size, 0)
    assert.equal(hidden({} as never).size, 0)
  })
  test('chặn đúng đường dẫn của tính năng đang ẩn', () => {
    const e = env('cart,vin')
    assert.equal(blockedFeature(e, '/gio-hang'), 'cart')
    assert.equal(blockedFeature(e, '/don-hang/ABC'), 'cart')
    assert.equal(blockedFeature(e, '/api/orders'), 'cart')
    assert.equal(blockedFeature(e, '/tra-vin'), 'vin')
    assert.equal(blockedFeature(e, '/api/vin'), 'vin')
  })
  test('tính năng không ẩn thì không chặn', () => {
    const e = env('cart')
    assert.equal(blockedFeature(e, '/tra-vin'), undefined)
    assert.equal(blockedFeature(e, '/tim-kiem'), undefined)
    assert.equal(blockedFeature(e, '/'), undefined)
  })
  test('HIDE=none (chạy máy) không chặn gì', () => {
    for (const p of ['/gio-hang', '/tra-vin', '/admin', '/tim-kiem']) assert.equal(blockedFeature(env('none'), p), undefined)
  })
  test('ẩn admin chặn mọi đường dẫn /admin', () => {
    assert.equal(blockedFeature(env('admin'), '/admin/don-hang'), 'admin')
  })
  test('mọi tính năng đều có ngày mở', () => {
    for (const f of ['search', 'catalog', 'posts', 'pages', 'cart', 'vin', 'quote', 'admin'] as const) assert.match(OPEN_DATE[f], /^\d\d\/\d\d$/)
  })
})

describe('isMainHost', () => {
  const env = { SITE_URL: 'https://maylanhoto.vn' }
  test('tên miền chính và www', () => {
    assert.equal(isMainHost(env, 'https://maylanhoto.vn/a'), true)
    assert.equal(isMainHost(env, 'https://www.maylanhoto.vn/a'), true)
  })
  test('link thử, workers.dev, localhost không phải', () => {
    assert.equal(isMainHost(env, 'https://maylanhoto-web-test.x.workers.dev/'), false)
    assert.equal(isMainHost(env, 'http://localhost:8787/'), false)
    assert.equal(isMainHost(env, 'https://maylanhoto.vn.evil.com/'), false)
  })
})
