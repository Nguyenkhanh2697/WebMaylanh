import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { stripDiacritics, slugify, splitList, lineVnd, formatVnd, variantLabel, compactCode, escapeHtml } from '../../src/lib/text'

describe('stripDiacritics', () => {
  test('bỏ dấu tiếng Việt, đổi đ/Đ', () => {
    assert.equal(stripDiacritics('Dàn nóng Đời Mới'), 'Dan nong Doi Moi')
    assert.equal(stripDiacritics('đ Đ'), 'd D')
  })
  test('chữ không dấu giữ nguyên', () => assert.equal(stripDiacritics('Toyota 2.4'), 'Toyota 2.4'))
})

describe('slugify', () => {
  test('tạo slug từ tên có dấu', () => assert.equal(slugify('Dàn lạnh Toyota Innova'), 'dan-lanh-toyota-innova'))
  test('gộp ký tự lạ thành một gạch, bỏ gạch đầu cuối', () => assert.equal(slugify('  --Lốc (Denso) 12V!! '), 'loc-denso-12v'))
  test('chuỗi rỗng hoặc toàn ký tự lạ ra chuỗi rỗng', () => {
    assert.equal(slugify(''), '')
    assert.equal(slugify('!!!'), '')
  })
  test('cắt tối đa 120 ký tự', () => assert.ok(slugify('a'.repeat(300)).length <= 120))
})

describe('splitList', () => {
  test('tách theo ; và xuống dòng, bỏ ô trống', () => assert.deepEqual(splitList('a; b ;;\nc'), ['a', 'b', 'c']))
  test('null, undefined, rỗng ra mảng rỗng', () => {
    assert.deepEqual(splitList(null), [])
    assert.deepEqual(splitList(undefined), [])
    assert.deepEqual(splitList(''), [])
  })
})

describe('giá tiền', () => {
  test('formatVnd', () => {
    assert.equal(formatVnd(2500000), '2.500.000 đ')
    assert.equal(formatVnd(0), '0 đ')
    assert.equal(formatVnd(null), 'Liên hệ')
    assert.equal(formatVnd(undefined), 'Liên hệ')
  })
  test('lineVnd: giá 0 hoặc trống là "Chờ báo giá"', () => {
    assert.equal(lineVnd(0), 'Chờ báo giá')
    assert.equal(lineVnd(null), 'Chờ báo giá')
    assert.equal(lineVnd(1000000), '1.000.000 đ')
  })
})

describe('variantLabel', () => {
  test('ghép kiểu, hãng – xuất xứ, điện áp', () =>
    assert.equal(variantLabel({ style: 'Lỗ xuôi', brand: 'Denso', origin: 'Nhật Bản', voltage: '12V' }), 'Lỗ xuôi · Denso – Nhật Bản · 12V'))
  test('thiếu phần nào bỏ phần đó', () => {
    assert.equal(variantLabel({ brand: 'Denso', origin: null, voltage: null }), 'Denso')
    assert.equal(variantLabel({ brand: null, origin: 'Thái Lan', voltage: '24V' }), 'Thái Lan · 24V')
  })
  test('không có gì là "Mặc định"', () => assert.equal(variantLabel({ brand: null, origin: null, voltage: null }), 'Mặc định'))
})

test('compactCode viết liền và in hoa', () => {
  assert.equal(compactCode('97606-1r000'), '976061R000')
  assert.equal(compactCode('a b.c/d'), 'ABCD')
})

describe('escapeHtml', () => {
  test('mã hoá 5 ký tự nguy hiểm', () => assert.equal(escapeHtml(`<a href="x" onclick='y'>&</a>`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;'))
  test('không mã hoá hai lần ký tự thường', () => assert.equal(escapeHtml('abc 123'), 'abc 123'))
})
