import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { renderPostBody } from '../../src/lib/post-body'

describe('renderPostBody: định dạng', () => {
  test('đoạn văn, cách đoạn bằng dòng trống', () => assert.equal(renderPostBody('Một\n\nHai'), '<p>Một</p><p>Hai</p>'))
  test('xuống dòng trong đoạn thành <br />', () => assert.equal(renderPostBody('a\nb'), '<p>a<br />b</p>'))
  test('tiêu đề lớn và nhỏ', () => {
    assert.equal(renderPostBody('## Lớn'), '<h2>Lớn</h2>')
    assert.equal(renderPostBody('### Nhỏ'), '<h3>Nhỏ</h3>')
  })
  test('danh sách', () => assert.equal(renderPostBody('- một\n- hai'), '<ul><li>một</li><li>hai</li></ul>'))
  test('chữ đậm', () => assert.equal(renderPostBody('a **b** c'), '<p>a <strong>b</strong> c</p>'))
  test('xử lý \\r\\n của Windows', () => assert.equal(renderPostBody('a\r\n\r\nb'), '<p>a</p><p>b</p>'))
  test('rỗng ra rỗng', () => assert.equal(renderPostBody('   \n\n  '), ''))
})

describe('renderPostBody: link', () => {
  test('link ngoài mở tab mới', () =>
    assert.equal(renderPostBody('[Google](https://google.com)'), '<p><a href="https://google.com" target="_blank" rel="noopener">Google</a></p>'))
  test('link nội bộ và link về chính web không mở tab mới', () => {
    assert.equal(renderPostBody('[x](/tim-kiem)'), '<p><a href="/tim-kiem">x</a></p>')
    assert.equal(renderPostBody('[x](https://maylanhoto.vn/a)'), '<p><a href="https://maylanhoto.vn/a">x</a></p>')
  })
  test('chặn javascript: và data: (không tạo thẻ <a>)', () => {
    for (const t of ['[x](javascript:alert(1))', '[x](JaVaScRiPt:alert(1))', '[x](data:text/html;base64,AAA)', '[x](vbscript:x)']) {
      const h = renderPostBody(t)
      assert.ok(!h.includes('<a') && !/href/i.test(h), t + ' -> ' + h)
    }
    assert.equal(renderPostBody('[x](data:text/html;base64,AAA)'), '<p>x</p>')
  })
  test('chặn link sang web khác kiểu //tenmien và /\\tenmien', () => {
    assert.equal(renderPostBody('[x](//evil.com)'), '<p>x</p>')
    assert.equal(renderPostBody('[x](/\\evil.com)'), '<p>x</p>')
  })
})

describe('renderPostBody: ảnh', () => {
  test('ảnh đứng một mình có chú thích', () =>
    assert.equal(renderPostBody('![Dàn nóng](/img/a.webp)'), '<figure><img src="/img/a.webp" alt="Dàn nóng" loading="lazy" /><figcaption>Dàn nóng</figcaption></figure>'))
  test('ảnh có link nguy hiểm bị bỏ (không tạo thẻ <img>)', () => {
    assert.equal(renderPostBody('![x](data:image/svg+xml;base64,AAA)'), '')
    for (const t of ['![x](javascript:alert(1))', '![x](//evil.com/a.png)']) assert.ok(!renderPostBody(t).includes('<img'), t)
  })
  test('ảnh không có mô tả thì không có figcaption', () => assert.ok(!renderPostBody('![](/img/a.webp)').includes('figcaption')))
})

describe('renderPostBody: chống XSS', () => {
  test('mã hoá thẻ HTML trong đoạn văn', () => {
    const h = renderPostBody('<script>alert(1)</script>')
    assert.ok(!h.includes('<script'))
    assert.ok(h.includes('&lt;script&gt;'))
  })
  test('mã hoá HTML trong tiêu đề, danh sách, chữ đậm', () => {
    for (const t of ['## <img src=x onerror=alert(1)>', '- <b>x</b>', '**<i>x</i>**']) {
      const h = renderPostBody(t)
      assert.ok(!/<img|<b>|<i>/.test(h), t + ' -> ' + h)
    }
  })
  test('không thoát được khỏi thuộc tính href bằng dấu nháy', () => {
    const h = renderPostBody('[x](https://a.com/"onmouseover="alert(1))')
    assert.ok(!h.includes('"onmouseover="'), h)
  })
  test('mô tả ảnh chứa dấu nháy bị mã hoá', () => {
    const h = renderPostBody('![a" onerror="x](/img/a.webp)')
    assert.ok(!h.includes('" onerror="'), h)
  })
})
