// Quản trị > Đơn hàng / Yêu cầu báo giá (src/routes/admin-work.tsx)
// - Đổi trạng thái ngay trên dòng: lưu luôn, không tải lại trang, hiện thông báo nhỏ góc màn hình
// - Chọn nhiều dòng → thanh "Đã chọn N" → đổi trạng thái cùng lúc
// - Trang chi tiết: bấm mẫu ghi chú để điền nhanh, nút In đơn
;(() => {
  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const TONES = ['warn', 'info', 'blue', 'good', 'mute', 'bad']

  // ---------- Thông báo nhỏ ----------
  let wrap
  function toast(msg, type = 'good') {
    if (!wrap) {
      wrap = document.createElement('div')
      wrap.className = 'wk-toasts'
      wrap.setAttribute('aria-live', 'polite')
      document.body.appendChild(wrap)
    }
    const t = document.createElement('div')
    t.className = 'wk-toast ' + type
    t.innerHTML = `<i>${type === 'good' ? '✓' : '!'}</i><span></span>`
    t.querySelector('span').textContent = msg
    wrap.appendChild(t)
    requestAnimationFrame(() => t.classList.add('show'))
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300) }, 3200)
  }
  // Thông báo còn chờ sau khi tải lại trang (đổi hàng loạt)
  const pending = sessionStorage.getItem('wk-toast')
  if (pending) { sessionStorage.removeItem('wk-toast'); setTimeout(() => toast(pending), 150) }

  async function save(kind, ids, status) {
    const r = await fetch('/admin/api/trang-thai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, ids, status }),
    })
    const j = await r.json().catch(() => ({}))
    if (r.status === 401) { location.href = '/admin/dang-nhap'; throw new Error('Hết phiên đăng nhập') }
    if (!r.ok) throw new Error(j.error || 'Không lưu được, thử lại sau')
    return j
  }
  const toneOf = (sel) => sel.selectedOptions[0]?.dataset.tone || 'mute'
  const setTone = (el, tone) => { TONES.forEach((t) => el.classList.remove('t-' + t)); el.classList.add('t-' + tone) }
  const isStop = (tone) => tone === 'bad'

  // Cập nhật số đếm trên tab khi chuyển 1 dòng
  function bump(status, d) {
    const em = $(`.wk-tabs a[data-status="${CSS.escape(status)}"] em`)
    if (em) em.textContent = Math.max(0, Number(em.textContent) + d)
  }

  // ---------- Đổi trạng thái trên dòng ----------
  document.addEventListener('change', async (e) => {
    const sel = e.target.closest?.('.js-status')
    if (!sel) return
    const prev = sel.dataset.prev
    const label = sel.selectedOptions[0].textContent
    if (isStop(toneOf(sel)) && !confirm(`Chuyển ${sel.dataset.name} sang "${label}"?`)) { sel.value = prev; return }
    const row = sel.closest('tr')
    sel.disabled = true
    row?.classList.add('is-saving')
    try {
      await save(sel.dataset.kind, [Number(sel.dataset.id)], sel.value)
      bump(prev, -1); bump(sel.value, +1)
      sel.dataset.prev = sel.value
      setTone(sel, toneOf(sel))
      row?.classList.remove('is-late')
      row?.querySelector('.wk-late')?.classList.remove('wk-late')
      row?.classList.add('is-flash')
      setTimeout(() => row?.classList.remove('is-flash'), 1200)
      toast(`Đã chuyển ${sel.dataset.name} sang "${label}"`)
      // Đang xem 1 tab trạng thái: dòng không còn khớp thì mờ đi
      const tt = new URLSearchParams(location.search).get('tt')
      if (tt && tt !== sel.value) row?.classList.add('is-moved')
    } catch (err) {
      sel.value = prev
      toast(err.message, 'bad')
    } finally {
      sel.disabled = false
      row?.classList.remove('is-saving')
    }
  })

  // ---------- Chọn nhiều dòng ----------
  const bar = $('.wk-bulk')
  const all = $('.js-check-all')
  const checks = () => $$('.js-check')
  const chosen = () => checks().filter((c) => c.checked)
  function refresh() {
    if (!bar) return
    const n = chosen().length
    bar.hidden = n === 0
    $('.js-bulk-n', bar).textContent = n
    checks().forEach((c) => c.closest('tr')?.classList.toggle('is-picked', c.checked))
    if (all) { all.checked = n > 0 && n === checks().length; all.indeterminate = n > 0 && n < checks().length }
  }
  all?.addEventListener('change', () => { checks().forEach((c) => (c.checked = all.checked)); refresh() })
  document.addEventListener('change', (e) => { if (e.target.classList?.contains('js-check')) refresh() })
  // Giữ Shift để chọn một dải dòng
  let last
  document.addEventListener('click', (e) => {
    const c = e.target.closest?.('.js-check')
    if (!c) return
    if (e.shiftKey && last && last !== c) {
      const list = checks(), a = list.indexOf(last), b = list.indexOf(c)
      list.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => (x.checked = c.checked))
      refresh()
    }
    last = c
  })
  $('.js-bulk-clear')?.addEventListener('click', () => { checks().forEach((c) => (c.checked = false)); refresh() })
  $('.js-bulk-apply')?.addEventListener('click', async (e) => {
    const sel = $('.js-bulk-status', bar)
    const ids = chosen().map((c) => Number(c.value))
    const label = sel.selectedOptions[0].textContent
    if (!ids.length) return
    if (!confirm(`Chuyển ${ids.length} dòng đã chọn sang "${label}"?`)) return
    e.target.disabled = true
    try {
      const j = await save(bar.dataset.kind, ids, sel.value)
      sessionStorage.setItem('wk-toast', `Đã chuyển ${j.changed} dòng sang "${label}"`)
      location.reload()
    } catch (err) {
      toast(err.message, 'bad')
      e.target.disabled = false
    }
  })

  // ---------- Trang chi tiết ----------
  const note = $('#wk-note')
  $$('.js-quick').forEach((b) => b.addEventListener('click', () => {
    note.value = note.value.trim() ? note.value.trim() + '. ' + b.textContent : b.textContent
    note.focus()
  }))
  // Chọn trạng thái "Huỷ / Không chốt" thì hỏi lại trước khi lưu
  $('.wk-sform')?.addEventListener('submit', (e) => {
    const r = $('input[name=status]:checked', e.target)
    const opt = r?.closest('.wk-opt')
    if (r && !r.defaultChecked && opt?.classList.contains('t-bad') && !confirm(`Chuyển sang "${opt.querySelector('b').textContent.trim()}"?`)) {
      e.preventDefault(); e.stopImmediatePropagation(); window.Loader?.hide()
    }
  }, true)
  $('.js-print')?.addEventListener('click', () => window.print())
})()
