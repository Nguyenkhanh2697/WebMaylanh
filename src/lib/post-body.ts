// Nội dung bài viết (07/12): chữ thường + vài ký hiệu đơn giản, nút trên thanh công cụ quản trị chèn sẵn.
//   ## Tiêu đề lớn · ### Tiêu đề nhỏ · - dòng danh sách · **chữ đậm** · [chữ](link) · ![mô tả](link ảnh)
// Cách 1 dòng trống = đoạn mới. Bài cũ (chỉ có chữ) hiển thị như trước. Mọi chữ đều được mã hoá HTML trước khi gắn thẻ.
import { escapeHtml } from './text'

// Chỉ nhận link https://, http:// hoặc đường dẫn trong web (/...). Không nhận "//tenmien" hay "/\tenmien" vì trình duyệt hiểu là sang web khác
const safeUrl = (u: string) => (/^(https?:\/\/|\/(?![/\\]))/.test(u) ? u : '')

function inline(s: string) {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
      const u = safeUrl(url.replace(/&amp;/g, '&'))
      if (!u) return text
      const ext = /^https?:/.test(u) && !/maylanhoto\.(vn|com\.vn)/.test(u)
      return `<a href="${escapeHtml(u)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`
    })
}

export function renderPostBody(text: string): string {
  return text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((block) => {
    const b = block.trim()
    if (!b) return ''
    const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(b)
    if (img) {
      const u = safeUrl(img[2])
      return u ? `<figure><img src="${escapeHtml(u)}" alt="${escapeHtml(img[1])}" loading="lazy" />${img[1] ? `<figcaption>${escapeHtml(img[1])}</figcaption>` : ''}</figure>` : ''
    }
    if (b.startsWith('### ')) return `<h3>${inline(b.slice(4))}</h3>`
    if (b.startsWith('## ')) return `<h2>${inline(b.slice(3))}</h2>`
    const lines = b.split('\n')
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`
    return `<p>${lines.map(inline).join('<br />')}</p>`
  }).join('')
}
