import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSetting, loadSettings, clearSettingsCache, withSettings, SETTING_KEYS } from '../../src/lib/settings'
import { createDb } from '../helpers/d1'

describe('cleanSetting PHONE', () => {
  test('chuẩn hoá về 0xxxxxxxxx', () => {
    assert.deepEqual(cleanSetting('PHONE', '096 391 6379'), ['0963916379', ''])
    assert.deepEqual(cleanSetting('PHONE', '+84 963.916.379'), ['0963916379', ''])
    assert.deepEqual(cleanSetting('PHONE', '84963916379'), ['0963916379', ''])
  })
  test('sai thì báo lỗi', () => {
    assert.ok(cleanSetting('PHONE', '12345')[1])
    assert.ok(cleanSetting('PHONE', 'abc')[1])
    assert.ok(cleanSetting('PHONE', '')[1])
  })
})

describe('cleanSetting ZALO', () => {
  test('nhận số điện thoại', () => assert.deepEqual(cleanSetting('ZALO', '0963 916 379'), ['0963916379', '']))
  test('nhận link zalo.me của OA', () => {
    assert.deepEqual(cleanSetting('ZALO', 'https://zalo.me/maylanhoto'), ['maylanhoto', ''])
    assert.deepEqual(cleanSetting('ZALO', 'zalo.me/maylanhoto?x=1'), ['maylanhoto', ''])
  })
  test('ký tự lạ thì báo lỗi, không cho chèn vào link', () => {
    assert.ok(cleanSetting('ZALO', 'a b<script>')[1])
    assert.ok(cleanSetting('ZALO', '')[1])
    assert.ok(cleanSetting('ZALO', 'ab')[1])
  })
})

describe('cleanSetting EMAIL / ADDRESS', () => {
  test('email hợp lệ chuyển chữ thường', () => assert.deepEqual(cleanSetting('EMAIL', 'Shop@Gmail.COM'), ['shop@gmail.com', '']))
  test('email sai', () => {
    assert.ok(cleanSetting('EMAIL', 'khong-co-a-cong')[1])
    assert.ok(cleanSetting('EMAIL', 'a b@c.vn')[1])
    assert.ok(cleanSetting('EMAIL', '')[1])
  })
  test('địa chỉ gộp khoảng trắng, không được rỗng', () => {
    assert.deepEqual(cleanSetting('ADDRESS', ' Số  37   phố '), ['Số 37 phố', ''])
    assert.ok(cleanSetting('ADDRESS', '  ')[1])
  })
  test('cắt tối đa 300 ký tự', () => assert.equal(cleanSetting('ADDRESS', 'a'.repeat(500))[0].length, 300))
})

describe('cleanSetting mạng xã hội', () => {
  test('để trống được', () => assert.deepEqual(cleanSetting('FACEBOOK_URL', ''), ['', '']))
  test('thêm https:// và đổi http thành https', () => {
    assert.deepEqual(cleanSetting('FACEBOOK_URL', 'facebook.com/maylanh'), ['https://facebook.com/maylanh', ''])
    assert.deepEqual(cleanSetting('YOUTUBE_URL', 'http://youtube.com/@a'), ['https://youtube.com/@a', ''])
  })
  test('nhận tên miền phụ và tên miền rút gọn', () => {
    assert.equal(cleanSetting('FACEBOOK_URL', 'https://m.facebook.com/a')[1], '')
    assert.equal(cleanSetting('YOUTUBE_URL', 'https://youtu.be/abc')[1], '')
    assert.equal(cleanSetting('TIKTOK_URL', 'https://www.tiktok.com/@a')[1], '')
  })
  test('từ chối tên miền khác và tên miền giả mạo', () => {
    assert.ok(cleanSetting('FACEBOOK_URL', 'https://evil.com/facebook.com')[1])
    assert.ok(cleanSetting('FACEBOOK_URL', 'https://facebook.com.evil.com/a')[1])
    assert.ok(cleanSetting('TIKTOK_URL', 'https://facebook.com/a')[1])
  })
  test('từ chối javascript:', () => assert.ok(cleanSetting('FACEBOOK_URL', 'javascript:alert(1)')[1]))
})

describe('loadSettings / withSettings', () => {
  beforeEach(() => clearSettingsCache())

  test('đọc từ bảng settings, bỏ khoá lạ', async () => {
    const db = createDb()
    await db.prepare("INSERT INTO settings (k, v) VALUES ('PHONE', '0911111111'), ('SESSION_SECRET', 'hack')").run()
    const s = await loadSettings(db)
    assert.equal(s.PHONE, '0911111111')
    assert.equal((s as Record<string, string>).SESSION_SECRET, undefined, 'không cho bảng settings đè khoá bí mật')
  })
  test('lưu tạm trong bộ nhớ, clearSettingsCache thì đọc lại', async () => {
    const db = createDb()
    await db.prepare("INSERT INTO settings (k, v) VALUES ('PHONE', '0911111111')").run()
    assert.equal((await loadSettings(db)).PHONE, '0911111111')
    await db.prepare("UPDATE settings SET v = '0922222222' WHERE k = 'PHONE'").run()
    assert.equal((await loadSettings(db)).PHONE, '0911111111')
    clearSettingsCache()
    assert.equal((await loadSettings(db)).PHONE, '0922222222')
  })
  test('chưa có bảng settings thì dùng mặc định, không lỗi', async () => {
    const db = createDb()
    await db.prepare('DROP TABLE settings').run()
    assert.deepEqual(await loadSettings(db), {})
  })
  test('withSettings đè lên giá trị mặc định', () => {
    const env = withSettings({ PHONE: '1', ZALO: '2' } as never, { PHONE: '9' })
    assert.equal((env as never as Record<string, string>).PHONE, '9')
    assert.equal((env as never as Record<string, string>).ZALO, '2')
  })
  test('SETTING_KEYS không chứa khoá bí mật', () => assert.ok(!SETTING_KEYS.some((k) => /SECRET|BANK|DB/.test(k))))
})
