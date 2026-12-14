import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { xlsxResponse, type XlsxCol } from '../../src/lib/xlsx'

// Đọc file zip kiểu "stored" (không nén) do xlsx.ts tạo, kiểm tra CRC từng file
function unzip(buf: Uint8Array) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const files: Record<string, string> = {}
  let o = 0
  while (dv.getUint32(o, true) === 0x04034b50) {
    const crc = dv.getUint32(o + 14, true), size = dv.getUint32(o + 18, true), nlen = dv.getUint16(o + 26, true), xlen = dv.getUint16(o + 28, true)
    const name = new TextDecoder().decode(buf.subarray(o + 30, o + 30 + nlen))
    const data = buf.subarray(o + 30 + nlen + xlen, o + 30 + nlen + xlen + size)
    assert.equal(crc32(data), crc, 'CRC sai ở ' + name)
    files[name] = new TextDecoder().decode(data)
    o += 30 + nlen + xlen + size
  }
  // Phần kết thúc zip: số file trong thư mục trung tâm
  const eocd = buf.length - 22
  assert.equal(dv.getUint32(eocd, true), 0x06054b50)
  assert.equal(dv.getUint16(eocd + 10, true), Object.keys(files).length)
  return files
}
function crc32(d: Uint8Array) {
  let c = 0xffffffff
  for (const b of d) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 }
  return (c ^ 0xffffffff) >>> 0
}

const cols: XlsxCol[] = [{ h: 'Mã', w: 12 }, { h: 'Khách', w: 20 }, { h: 'Tổng', w: 14, num: true }]
const get = async (rows: unknown[][], sheet = 'Đơn hàng') => {
  const res = xlsxResponse('don-hang', sheet, cols, rows)
  return { res, files: unzip(new Uint8Array(await res.arrayBuffer())) }
}

describe('xlsxResponse', () => {
  test('header tải về: đúng loại file, tên có ngày', async () => {
    const { res } = await get([])
    assert.equal(res.headers.get('Content-Type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    assert.match(res.headers.get('Content-Disposition')!, /^attachment; filename="don-hang-\d{4}-\d\d-\d\d\.xlsx"$/)
  })
  test('là file zip đủ 6 phần của một workbook', async () => {
    const { files } = await get([['A', 'B', 1]])
    assert.deepEqual(Object.keys(files).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
  })
  test('có dòng tiêu đề, độ rộng cột, lọc cột, cố định dòng đầu', async () => {
    const x = (await get([])).files['xl/worksheets/sheet1.xml']
    assert.ok(x.includes('>Mã</t>') && x.includes('>Khách</t>') && x.includes('>Tổng</t>'))
    assert.ok(x.includes('<col min="2" max="2" width="20"'))
    assert.ok(x.includes('<autoFilter ref="A1:C1"/>'))
    assert.ok(x.includes('state="frozen"'))
  })
  test('số lưu dạng số, chữ lưu dạng chuỗi, ô trống có style', async () => {
    const x = (await get([['DH1', 'Lan', 1500000], ['DH2', null, null]])).files['xl/worksheets/sheet1.xml']
    assert.ok(x.includes('<c r="C2" s="3"><v>1500000</v></c>'))
    assert.ok(x.includes('<c r="A2" s="2" t="inlineStr">'))
    assert.ok(x.includes('<c r="B3" s="2"/>'))
    assert.ok(x.includes('<dimension ref="A1:C3"/>'))
  })
  test('mã hoá XML: dữ liệu khách nhập không phá được file', async () => {
    const x = (await get([['<b>&"x"</b>', 'a\u0001b', 1]])).files['xl/worksheets/sheet1.xml']
    assert.ok(x.includes('&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;'))
    assert.ok(!x.includes('\u0001'))
    assert.ok(x.includes('>ab<'))
  })
  test('chữ bắt đầu bằng = + - @ lưu là chuỗi, không thành công thức Excel', async () => {
    const x = (await get([['=HYPERLINK("http://evil")', '+1+1', 1]])).files['xl/worksheets/sheet1.xml']
    assert.ok(!x.includes('<f>'), 'không có thẻ công thức')
    assert.ok(x.includes('t="inlineStr"'))
  })
  test('tên sheet được mã hoá', async () => {
    const w = (await get([], 'A"<B')).files['xl/workbook.xml']
    assert.ok(w.includes('name="A&quot;&lt;B"'))
  })
  test('tiếng Việt có dấu giữ nguyên (UTF-8)', async () => {
    const x = (await get([['Đơn hàng số 1', 'Nguyễn Thị Hồng', 1]])).files['xl/worksheets/sheet1.xml']
    assert.ok(x.includes('Nguyễn Thị Hồng'))
  })
  test('xuống dòng trong ô tăng chiều cao dòng', async () => {
    const x = (await get([['a', 'dòng 1\ndòng 2\ndòng 3', 1]])).files['xl/worksheets/sheet1.xml']
    const h = (n: number) => Number(new RegExp(`<row r="${n}" ht="(\\d+)"`).exec(x)![1])
    assert.ok(h(2) > 15 + 12)
  })
  test('chiều cao dòng tối đa 400', async () => {
    const x = (await get([['a', 'x\n'.repeat(500), 1]])).files['xl/worksheets/sheet1.xml']
    assert.ok(x.includes('ht="400"'))
  })
  test('nhiều cột quá Z vẫn đặt tên cột đúng (AA, AB)', async () => {
    const many: XlsxCol[] = Array.from({ length: 28 }, (_, i) => ({ h: 'c' + i, w: 8 }))
    const res = xlsxResponse('x', 's', many, [Array.from({ length: 28 }, (_, i) => i)])
    const x = unzip(new Uint8Array(await res.arrayBuffer()))['xl/worksheets/sheet1.xml']
    assert.ok(x.includes('r="Z2"') && x.includes('r="AA2"') && x.includes('r="AB2"'))
    assert.ok(x.includes('<autoFilter ref="A1:AB2"/>'))
  })
})
