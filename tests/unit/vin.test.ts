import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { decodeYear, normalizeVin, looksLikeVin, decodeVin, modelKey } from '../../src/lib/vin'
import { createDb, type TestDb } from '../helpers/d1'

describe('decodeYear (ký tự thứ 10)', () => {
  test('chu kỳ 30 năm: A = 1980, Y = 2000, 1 = 2001, 9 = 2009', () => {
    assert.equal(decodeYear('A', 2015), 2010)
    assert.equal(decodeYear('Y', 2015), 2000)
    assert.equal(decodeYear('1', 2015), 2001)
    assert.equal(decodeYear('9', 2015), 2009)
  })
  test('chọn năm gần nhất không vượt quá năm sau', () => {
    assert.equal(decodeYear('T', 2026), 2026)
    assert.equal(decodeYear('S', 2026), 2025)
    assert.equal(decodeYear('V', 2026), 2027, 'xe đời mới bán trước 1 năm')
    assert.equal(decodeYear('W', 2026), 1998)
  })
  test('ký tự không hợp lệ (U, Z, 0, rỗng) ra undefined', () => {
    for (const c of ['U', 'Z', '0', '', '-', 'a']) assert.equal(decodeYear(c, 2026), undefined, c)
  })
})

describe('normalizeVin / looksLikeVin', () => {
  test('normalizeVin in hoa, bỏ khoảng trắng và ký tự lạ, giữ gạch', () => assert.equal(normalizeVin(' kmh-ct41 *b!a '), 'KMH-CT41BA'))
  test('looksLikeVin nhận 17 ký tự hợp lệ', () => {
    assert.equal(looksLikeVin('KMHCT41BAGU123456'), true)
    assert.equal(looksLikeVin(' kmhct41bagu123456 '), true)
    assert.equal(looksLikeVin('KMH CT41 BAGU123456'), true)
  })
  test('looksLikeVin từ chối sai độ dài, có I/O/Q, chỉ số hoặc chỉ chữ', () => {
    assert.equal(looksLikeVin('KMHCT41BAGU12345'), false)
    assert.equal(looksLikeVin('KMHCT41BAGU1234567'), false)
    assert.equal(looksLikeVin('IMHCT41BAGU123456'), false)
    assert.equal(looksLikeVin('OMHCT41BAGU123456'), false)
    assert.equal(looksLikeVin('QMHCT41BAGU123456'), false)
    assert.equal(looksLikeVin('12345678901234567'), false)
    assert.equal(looksLikeVin('ABCDEFGHJKLMNPRST'), false)
    assert.equal(looksLikeVin('Lốc điều hoà Accent'), false)
  })
})

test('modelKey bỏ dấu cách, gạch, dấu và chữ hoa (CR-V = CRV)', () => {
  assert.equal(modelKey('CR-V'), modelKey('crv'))
  assert.equal(modelKey('Pajero Sport'), modelKey('Pajerosport'))
  assert.equal(modelKey('Ranger  Wildtrak'), 'rangerwildtrak')
})

describe('decodeVin', () => {
  let db: TestDb
  beforeEach(async () => {
    db = createDb()
    await db.prepare("INSERT INTO vin_wmi (code, make, country) VALUES ('KMH', 'Hyundai', 'Hàn Quốc'), ('JTD', 'Toyota', 'Nhật Bản')").run()
    await db.prepare(`INSERT INTO vin_vds (wmi, vds, model, engine, parts) VALUES
      ('KMH', 'CT41BA', 'Accent', '1.4', '{"Dàn nóng":"G1"}'),
      ('KMH', 'CT41B*', 'Accent chung', NULL, '{}')`).run()
    await db.prepare(`INSERT INTO vin_old (prefix, make, model, engine, year, country, parts) VALUES
      ('KMHCT', 'Hyundai', 'Accent cũ', '1.4', 2010, 'Hàn Quốc', '{"Lốc":"L1"}'),
      ('KMHCT4', 'Hyundai', 'Accent cũ dài', NULL, 2011, NULL, '{}'),
      ('JT-D', 'Toyota', 'Cổ', NULL, NULL, NULL, '{}')`).run()
  })

  test('17 ký tự khớp đủ: hãng, dòng xe, động cơ, đời, parts', async () => {
    const r = await decodeVin(db, 'KMHCT41BAGU123456')
    assert.equal(r.kind, 'vin17')
    assert.equal(r.matched, 'full')
    assert.equal(r.make, 'Hyundai')
    assert.equal(r.country, 'Hàn Quốc')
    assert.equal(r.model, 'Accent')
    assert.equal(r.engine, '1.4')
    assert.ok(r.year && r.year >= 2016)
    assert.deepEqual(r.parts, { 'Dàn nóng': 'G1' })
  })
  test('ưu tiên khớp chính xác 6 ký tự hơn dạng có dấu *', async () => assert.equal((await decodeVin(db, 'KMHCT41BAGU123456')).model, 'Accent'))
  test('khớp dạng * khi không có dòng chính xác', async () => {
    const r = await decodeVin(db, 'KMHCT41BZGU123456')
    assert.equal(r.matched, 'full')
    assert.equal(r.model, 'Accent chung')
    assert.equal(r.engine, undefined)
  })
  test('chỉ nhận ra hãng thì matched = make', async () => {
    const r = await decodeVin(db, 'JTDAB11BAGU123456')
    assert.equal(r.matched, 'make')
    assert.equal(r.make, 'Toyota')
    assert.equal(r.model, undefined)
  })
  test('không nhận ra thì matched = none', async () => {
    const r = await decodeVin(db, 'ZZZAB11BAGU123456')
    assert.equal(r.kind, 'vin17')
    assert.equal(r.matched, 'none')
  })
  test('chấp nhận gõ thường, có khoảng trắng và gạch', async () => assert.equal((await decodeVin(db, ' kmh-ct41ba-gu123456 ')).model, 'Accent'))
  test('17 ký tự có I, O hoặc Q là không hợp lệ', async () => {
    for (const v of ['KMHCT41BAGU12345I', 'KMHCT41BAGU12345O', 'KMHCT41BAGU12345Q']) {
      const r = await decodeVin(db, v)
      assert.equal(r.kind, 'invalid', v)
      assert.equal(r.matched, 'none')
    }
  })
  test('số khung cũ (dưới 17): khớp phần đầu dài nhất', async () => {
    const r = await decodeVin(db, 'KMHCT4123')
    assert.equal(r.kind, 'old')
    assert.equal(r.model, 'Accent cũ dài')
    assert.equal(r.year, 2011)
    const r2 = await decodeVin(db, 'KMHCT9999')
    assert.equal(r2.model, 'Accent cũ')
    assert.equal(r2.country, 'Hàn Quốc')
    assert.deepEqual(r2.parts, { Lốc: 'L1' })
  })
  test('số khung cũ: phần đầu có gạch vẫn khớp khi gõ liền', async () => assert.equal((await decodeVin(db, 'JTD1234')).model, 'Cổ'))
  test('số khung cũ không có trong bảng', async () => {
    const r = await decodeVin(db, 'XXXX1234')
    assert.equal(r.kind, 'old')
    assert.equal(r.matched, 'none')
  })
  test('ngắn hơn 4 ký tự hoặc rỗng là invalid', async () => {
    assert.equal((await decodeVin(db, 'KM')).kind, 'invalid')
    assert.equal((await decodeVin(db, '')).kind, 'invalid')
  })
  test('dài hơn 17 ký tự là invalid', async () => assert.equal((await decodeVin(db, 'KMHCT41BAGU1234567')).kind, 'invalid'))
  test('ký tự % và _ không bị coi là ký tự thay thế của LIKE', async () => {
    // normalizeVin đã bỏ hết ký tự lạ nên không thể dùng % để khớp mọi thứ
    const r = await decodeVin(db, '%%%%%')
    assert.equal(r.kind, 'invalid')
  })
})
