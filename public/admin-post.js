// Soạn bài viết: thanh công cụ chèn ký hiệu, xem trước (máy chủ dựng giống trên web), đường dẫn tự theo tiêu đề, ảnh bìa.
// Dùng compress() + toKey() từ admin-images.js.
;(() => {
  const body = document.getElementById('post-body')
  const preview = document.getElementById('post-preview')
  const title = document.getElementById('post-title')
  const slug = document.getElementById('post-slug')
  const slugView = document.getElementById('post-slug-view')

  // Đường dẫn: bài mới thì tự theo tiêu đề cho tới khi người dùng tự sửa ô đường dẫn
  const toSlug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120)
  const showSlug = () => { slugView.textContent = toSlug(slug.value) || toSlug(title.value) || '…' }
  title.addEventListener('input', () => { if (slug.dataset.auto) slug.value = toSlug(title.value); showSlug() })
  slug.addEventListener('input', () => { slug.dataset.auto = ''; showSlug() })

  // Chèn ký hiệu quanh chữ đang bôi đen (hoặc chữ mẫu)
  const wrap = (before, after, sample) => {
    const s = body.selectionStart, e = body.selectionEnd
    const sel = body.value.slice(s, e) || sample
    body.setRangeText(before + sel + after, s, e, 'end')
    body.focus()
    body.setSelectionRange(s + before.length, s + before.length + sel.length)
    body.dispatchEvent(new Event('input'))
  }
  // Khối riêng (tiêu đề, danh sách, ảnh) luôn đứng thành đoạn: thêm dòng trống trước/sau nếu cần
  const block = (text, selStart, selLen) => {
    const s = body.selectionStart, e = body.selectionEnd
    const pre = body.value.slice(0, s), post = body.value.slice(e)
    const lead = !pre || /\n\n$/.test(pre) ? '' : pre.endsWith('\n') ? '\n' : '\n\n'
    const tail = !post || /^\n\n/.test(post) ? '' : post.startsWith('\n') ? '\n' : '\n\n'
    body.setRangeText(lead + text + tail, s, e, 'end')
    const at = s + lead.length + selStart
    body.focus(); body.setSelectionRange(at, at + selLen)
    body.dispatchEvent(new Event('input'))
  }
  const selected = () => body.value.slice(body.selectionStart, body.selectionEnd).trim()

  const imgFile = document.getElementById('post-img-file')
  document.querySelector('.post-tools').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return
    if (b.dataset.tab) return setTab(b.dataset.tab)
    if (!preview.hidden) setTab('edit')
    const t = selected()
    switch (b.dataset.md) {
      case 'h2': { const x = t || 'Tiêu đề phần'; return block('## ' + x, 3, x.length) }
      case 'h3': { const x = t || 'Tiêu đề nhỏ'; return block('### ' + x, 4, x.length) }
      case 'b': return wrap('**', '**', 'chữ đậm')
      case 'ul': {
        const lines = t ? t.split('\n').map((l) => '- ' + l.replace(/^\s*[-•]\s+/, '')) : ['- Ý thứ nhất']
        return block(lines.join('\n'), 2, t ? 0 : 'Ý thứ nhất'.length)
      }
      case 'link': {
        const url = prompt('Dán link (vd. https://maylanhoto.vn/san-pham/...)', 'https://')
        if (!url || url === 'https://') return
        return wrap('[', '](' + url.trim() + ')', 'chữ hiện link')
      }
      case 'img':
        if (b.dataset.upload) return imgFile.click()
        { const url = prompt('Kho ảnh chưa bật. Dán link ảnh có sẵn (https://...)', 'https://')
          if (url && url !== 'https://') block('![Mô tả ảnh](' + url.trim() + ')', 2, 'Mô tả ảnh'.length) }
    }
  })

  // Đang ở dòng danh sách: Enter tự thêm "- " cho dòng mới; Enter ở dòng "- " trống thì kết thúc danh sách
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || body.selectionStart !== body.selectionEnd) return
    const pos = body.selectionStart
    const lineStart = body.value.lastIndexOf('\n', pos - 1) + 1
    const line = body.value.slice(lineStart, pos)
    if (!/^\s*[-•]\s/.test(line)) return
    e.preventDefault()
    if (/^\s*[-•]\s*$/.test(line)) body.setRangeText('\n', lineStart, pos, 'end')
    else body.setRangeText('\n- ', pos, pos, 'end')
    body.dispatchEvent(new Event('input'))
  })

  // Tải ảnh lên kho rồi trả về đường dẫn /img/...
  const upload = async (file) => {
    Loader.show('Đang nén và tải ảnh…', 'Đừng tắt trang trong lúc tải')
    try {
      const blob = await compress(file)
      const key = 'bv-' + Date.now().toString(36) + '-' + toKey(file.name)
      const res = await fetch('/admin/api/images/' + key, { method: 'PUT', body: blob })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText)
      return key
    } catch (e) { alert('Không tải được ảnh: ' + e.message); return null } finally { Loader.hide() }
  }
  imgFile.addEventListener('change', async () => {
    const f = imgFile.files[0]; if (!f) return
    const key = await upload(f); imgFile.value = ''
    if (key) block('![Mô tả ảnh](/img/' + key + ')', 2, 'Mô tả ảnh'.length)
  })

  // Kéo thả ảnh vào khung soạn: tải lên rồi chèn đúng chỗ con trỏ
  const editor = body.closest('.post-editor')
  const canUpload = !!document.querySelector('[data-md="img"][data-upload="1"]')
  const imagesOf = (e) => [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'))
  body.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); editor.classList.add('is-over') } })
  body.addEventListener('dragleave', () => editor.classList.remove('is-over'))
  body.addEventListener('drop', async (e) => {
    editor.classList.remove('is-over')
    const imgs = imagesOf(e); if (!imgs.length) return
    e.preventDefault()
    if (!canUpload) return alert('Kho ảnh chưa bật nên chưa chèn ảnh được.')
    for (const f of imgs) { const key = await upload(f); if (key) block('![Mô tả ảnh](/img/' + key + ')', 2, 'Mô tả ảnh'.length) }
  })

  // Ảnh bìa
  const cover = document.getElementById('post-cover'), coverBox = document.getElementById('post-cover-box')
  document.getElementById('post-cover-file')?.addEventListener('change', async (ev) => {
    const f = ev.target.files[0]; if (!f) return
    const key = await upload(f)
    if (key) { cover.value = key; coverBox.innerHTML = '<img src="/img/' + key + '" alt="">' }
  })
  // Thả ảnh lên khung xem ảnh bìa cũng được (chuyển sang ô chọn ảnh bìa)
  const coverFile = document.getElementById('post-cover-file')
  if (coverFile) {
    coverBox.addEventListener('dragover', (e) => { e.preventDefault(); coverBox.classList.add('is-over') })
    coverBox.addEventListener('dragleave', () => coverBox.classList.remove('is-over'))
    coverBox.addEventListener('drop', (e) => {
      coverBox.classList.remove('is-over')
      const f = imagesOf(e)[0]; if (!f) return
      e.preventDefault()
      const dt = new DataTransfer(); dt.items.add(f); coverFile.files = dt.files
      coverFile.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  document.getElementById('post-cover-del')?.addEventListener('click', (ev) => {
    cover.value = ''; coverBox.innerHTML = '<small>Chưa có ảnh bìa (bấm Lưu để áp dụng)</small>'; ev.target.remove()
  })

  // Soạn / Xem trước
  const tabs = document.querySelectorAll('[data-tab]')
  async function setTab(t) {
    tabs.forEach((x) => x.classList.toggle('on', x.dataset.tab === t))
    if (t === 'preview') {
      preview.style.minHeight = body.offsetHeight + 'px'
      preview.innerHTML = '<p class="muted">Đang dựng bản xem trước…</p>'
      body.hidden = true; preview.hidden = false
      const res = await fetch('/admin/api/post-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: body.value }) })
      preview.innerHTML = res.ok ? await res.text() : '<p class="muted">Không dựng được bản xem trước.</p>'
    } else { preview.hidden = true; body.hidden = false; body.focus() }
  }

  // Nhắc khi rời trang mà chưa lưu
  let dirty = false
  document.querySelector('.post-form').addEventListener('input', () => { dirty = true })
  document.querySelector('.post-form').addEventListener('submit', () => { dirty = false })
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = '' } })
})()
