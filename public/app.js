// Giỏ hàng lưu ở trình duyệt khách; giá thật luôn được máy chủ tính lại khi đặt hàng
const CART_KEY = 'mlot_cart'
const cart = {
  get() {
    try { return JSON.parse(localStorage.getItem(CART_KEY) || '[]') } catch { return [] }
  },
  set(items) {
    try { localStorage.setItem(CART_KEY, JSON.stringify(items)) } catch {}
    updateBadge()
  },
  add(item) {
    const items = cart.get()
    const found = items.find((i) => i.id === item.id)
    if (found) found.qty += item.qty
    else items.push(item)
    cart.set(items)
  },
}
const vnd = (n) => (n == null ? 'Liên hệ' : n.toLocaleString('vi-VN') + ' đ')
// Chế độ báo giá (body.mode-quote): món chưa có giá vẫn vào giỏ, hiện "Chờ báo giá"
const quoteMode = () => document.body.classList.contains('mode-quote')
const priceOf = (s) => (s === '' || s == null || isNaN(Number(s)) ? null : Number(s))
const lineText = (p, qty) => (p == null ? 'Chờ báo giá' : vnd(p * qty))

function updateBadge() {
  const el = document.getElementById('cart-count')
  if (!el) return
  const n = cart.get().reduce((s, i) => s + i.qty, 0)
  el.textContent = n
  el.toggleAttribute('data-zero', !n)
}
updateBadge()

// Bộ lọc xe: chọn hãng thì tải dòng xe, chọn dòng thì tải động cơ
const makeSel = document.getElementById('vf-make')
const modelSel = document.getElementById('vf-model')
const engineSel = document.getElementById('vf-engine')
function fill(sel, items, placeholder) {
  sel.innerHTML = `<option value="">${placeholder}</option>`
  for (const m of items) {
    const o = document.createElement('option')
    o.value = o.textContent = m
    if (sel.dataset.selected === m) o.selected = true
    sel.appendChild(o)
  }
}
// Trong lúc tải: ô bị khoá, hiện "Đang tải..." và vòng xoay cạnh nhãn
async function fetchInto(sel, url, placeholder) {
  if (!url) return fill(sel, [], placeholder)
  const label = sel.closest('label')
  sel.disabled = true
  sel.innerHTML = '<option>Đang tải...</option>'
  label && label.classList.add('is-loading')
  try {
    fill(sel, await fetch(url).then((r) => r.json()), placeholder)
  } catch {
    fill(sel, [], placeholder)
  } finally {
    sel.disabled = false
    label && label.classList.remove('is-loading')
  }
}
async function loadModels() {
  if (!makeSel || !modelSel) return
  const make = makeSel.value
  await fetchInto(modelSel, make && '/api/models?make=' + encodeURIComponent(make), 'Chọn tên xe')
  typeof vfCheck === 'function' && vfCheck()
  loadEngines()
}
async function loadEngines() {
  if (!engineSel) return
  const make = makeSel.value, model = modelSel.value
  const url = '/api/engines?make=' + encodeURIComponent(make) + '&model=' + encodeURIComponent(model)
  await fetchInto(engineSel, make && url, 'Chọn động cơ')
}
// Nút "Xem phụ tùng" chỉ bấm được khi đã chọn Hãng xe, Tên xe (13/12; bỏ bắt buộc Năm sản xuất 28/12)
const yearSel = document.getElementById('vf-year')
const vfBtn = document.querySelector('[data-vf-submit]')
const vfNeed = () => [makeSel, modelSel].filter((s) => s && !s.value)
function vfCheck() {
  if (!vfBtn) return
  const ok = vfNeed().length === 0
  vfBtn.setAttribute('aria-disabled', ok ? 'false' : 'true')
  vfBtn.title = ok ? '' : 'Chọn Hãng xe và Tên xe trước'
  ;[makeSel, modelSel, yearSel].forEach((s) => s && s.value && s.closest('label')?.classList.remove('is-missing'))
}
if (vfBtn) {
  ;[makeSel, modelSel, yearSel].forEach((s) => s && s.addEventListener('change', vfCheck))
  vfBtn.form.addEventListener('submit', (e) => {
    const miss = vfNeed()
    if (!miss.length) return
    e.preventDefault()
    e.stopImmediatePropagation()
    miss.forEach((s) => { const l = s.closest('label'); l.classList.remove('is-missing'); void l.offsetWidth; l.classList.add('is-missing') })
    miss[0].focus()
  })
  vfCheck()
}
if (makeSel) {
  makeSel.addEventListener('change', () => { modelSel.dataset.selected = ''; engineSel && (engineSel.dataset.selected = ''); loadModels() })
  modelSel.addEventListener('change', () => { engineSel && (engineSel.dataset.selected = ''); loadEngines() })
  loadModels()
}

// Hãng xe / Tên xe: gõ để lọc rồi chọn trong danh sách gợi ý (gõ không dấu, sai 1–2 chữ vẫn ra).
// Ô <select> gốc vẫn giữ (ẩn) để gửi form và để phần tải dòng xe ở trên chạy như cũ.
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '')
function typoDist(a, b) { // số lần sửa (thêm/bớt/đổi/đảo 2 chữ cạnh nhau)
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
function rank(q, t) { // t đã bỏ dấu; 0 = khớp đầu, 1 = có chứa, 2 = gần đúng, -1 = không khớp
  if (!q || t.startsWith(q)) return 0
  if (t.includes(q)) return 1
  if (q.length >= 4 && typoDist(q, t.slice(0, q.length)) <= (q.length >= 7 ? 2 : 1)) return 2
  return -1
}
function combo(sel) {
  if (!sel) return
  const wrap = document.createElement('div')
  wrap.className = 'cbx'
  const input = document.createElement('input')
  input.type = 'text'
  input.className = 'cbx-input'
  input.autocomplete = 'off'
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-autocomplete', 'list')
  input.setAttribute('aria-expanded', 'false')
  const list = document.createElement('ul')
  list.className = 'cbx-list'
  list.id = sel.id + '-list'
  list.setAttribute('role', 'listbox')
  list.hidden = true
  input.setAttribute('aria-controls', list.id)
  sel.before(wrap)
  wrap.append(input, list, sel)
  // Danh sách dài (hàng nghìn mục) vẫn nhanh: tên bỏ dấu tính sẵn 1 lần, mỗi lần chỉ vẽ tối đa MAX dòng
  const MAX = 50
  let items = [], active = -1, all = []
  const sync = () => { // ô chọn gốc đổi (tải xong dòng xe, khoá/mở) thì cập nhật ô gõ
    all = [...sel.options].filter((o) => o.value).map((o) => [fold(o.textContent), o])
    input.placeholder = sel.options[0] ? sel.options[0].textContent : ''
    input.disabled = sel.disabled
    if (document.activeElement !== input) input.value = sel.value ? sel.selectedOptions[0].textContent : ''
  }
  new MutationObserver(sync).observe(sel, { childList: true, attributes: true, attributeFilter: ['disabled'] })
  sel.addEventListener('change', sync)
  sync()
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1 }
  function open() {
    const q = fold(input.value === (sel.selectedOptions[0] || {}).textContent && sel.value ? '' : input.value)
    const found = all.map(([t, o]) => [rank(q, t), o]).filter((x) => x[0] >= 0).sort((a, b) => a[0] - b[0]).map((x) => x[1])
    items = found.slice(0, MAX)
    list.innerHTML = ''
    if (!items.length) list.innerHTML = '<li class="cbx-empty">Không có trong danh sách</li>'
    items.forEach((o, i) => {
      const li = document.createElement('li')
      li.id = list.id + '-' + i
      li.setAttribute('role', 'option')
      li.textContent = o.textContent
      if (o.value === sel.value) li.setAttribute('aria-selected', 'true')
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(o) })
      list.appendChild(li)
    })
    if (found.length > MAX) list.insertAdjacentHTML('beforeend', `<li class="cbx-empty">Còn ${found.length - MAX} mục, gõ thêm để lọc</li>`)
    active = -1
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
  }
  function move(i) {
    if (!items.length) return
    active = (i + items.length) % items.length
    list.querySelectorAll('li').forEach((li, k) => li.classList.toggle('is-active', k === active))
    const li = list.children[active]
    input.setAttribute('aria-activedescendant', li.id)
    li.scrollIntoView({ block: 'nearest' })
  }
  function pick(o) {
    const changed = sel.value !== (o ? o.value : '')
    sel.value = o ? o.value : ''
    input.value = o ? o.textContent : ''
    close()
    if (changed) sel.dispatchEvent(new Event('change', { bubbles: true }))
  }
  input.addEventListener('focus', () => { input.select(); open() })
  input.addEventListener('click', () => list.hidden && open())
  input.addEventListener('input', open)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); list.hidden ? open() : move(active + 1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(active - 1) }
    else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); if (items.length) pick(items[active >= 0 ? active : 0]) }
    else if (e.key === 'Escape') { close(); sync() }
  })
  // Rời ô: gõ đúng tên thì nhận, xoá trắng thì bỏ chọn, gõ dở thì trả lại lựa chọn cũ
  input.addEventListener('blur', () => {
    const q = fold(input.value)
    if (!q) pick(null)
    else { const o = all.find((x) => x[0] === q); o ? pick(o[1]) : (close(), input.value = '', sync()) }
  })
}
combo(makeSel)
combo(modelSel)

// Nút "Thêm giỏ" trên thẻ sản phẩm (sản phẩm chỉ có 1 loại)
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-add]')
  if (!b) return
  cart.add({ id: Number(b.dataset.add), name: b.dataset.name, label: '', price: priceOf(b.dataset.price), qty: 1 })
  const old = b.innerHTML
  b.textContent = 'Đã thêm ✓'
  setTimeout(() => (b.innerHTML = old), 1200)
})

// Trang sản phẩm: đổi loại thì đổi giá, ảnh, mã
const product = document.getElementById('product')
if (product) {
  const variants = JSON.parse(product.dataset.variants)
  let current = 0
  const $ = (id) => document.getElementById(id)
  function show(i) {
    current = i
    const v = variants[i]
    $('pv-price').textContent = v.priceText
    $('pv-sku').textContent = v.sku
    $('pv-status').textContent = v.status
    $('pv-status').dataset.status = v.status
    $('pv-codes').textContent = [v.oem && 'Mã OEM: ' + v.oem, v.equiv && 'Tương đương: ' + v.equiv].filter(Boolean).join(' · ')
    $('pv-desc').textContent = v.description || 'Cửa hàng đang cập nhật mô tả. Cần thông số chi tiết, vui lòng gọi hoặc nhắn Zalo.'
    $('pv-image').src = v.images[0] || '/no-image.svg'
    const thumbs = $('pv-thumbs')
    thumbs.innerHTML = ''
    v.images.forEach((src) => {
      const img = document.createElement('img')
      img.src = src
      img.onclick = () => ($('pv-image').src = src)
      thumbs.appendChild(img)
    })
    const add = $('pv-add')
    const noPrice = v.price == null && !quoteMode()
    add.disabled = noPrice || v.status === 'Hết hàng'
    add.textContent = noPrice ? 'Gọi để báo giá' : v.status === 'Hết hàng' ? 'Hết hàng' : 'Thêm vào giỏ'
    // Nút theo nhóm: sáng nút đang chọn; làm mờ giá trị không có loại nào khớp với các nhóm còn lại
    document.querySelectorAll('.variant-btn').forEach((b) => {
      const g = b.dataset.group, val = b.dataset.value
      b.classList.toggle('active', v[g] === val)
      const ok = variants.some((x) => x[g] === val && GROUPS.every((k) => k === g || x[k] === v[k]))
      b.classList.toggle('unavailable', !ok)
      b.title = ok ? '' : 'Không có loại này với lựa chọn hiện tại, bấm để chuyển loại'
    })
    document.querySelectorAll('[data-sel]').forEach((el) => (el.textContent = v[el.dataset.sel] || '—'))
  }
  const GROUPS = ['style', 'brand', 'origin', 'voltage']
  // Bấm 1 giá trị: lấy loại có giá trị đó và giữ được nhiều lựa chọn khác nhất
  document.querySelectorAll('.variant-btn').forEach((b) => b.addEventListener('click', () => {
    const g = b.dataset.group, val = b.dataset.value, cur = variants[current]
    let best = -1, bestScore = -1
    variants.forEach((x, i) => {
      if (x[g] !== val) return
      const score = GROUPS.filter((k) => k !== g && x[k] === cur[k]).length
      if (score > bestScore) { best = i; bestScore = score }
    })
    if (best >= 0) show(best)
  }))
  $('pv-add').addEventListener('click', () => {
    if (document.body.classList.contains('hide-cart')) { toast('Giỏ hàng sẽ mở trên link chạy thử ngày 11/12'); return }
    const v = variants[current]
    const qty = Math.max(1, Number($('pv-qty').value) || 1)
    cart.add({ id: v.id, name: product.dataset.name, label: v.label, price: v.price, qty })
    $('pv-add').textContent = 'Đã thêm ✓'
    setTimeout(() => show(current), 1200)
  })
  show(0)
}

// Trang giỏ hàng (mẫu cửa hàng gửi 21/11): danh sách bên phải, form liên hệ + địa chỉ bên trái
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
const cartBox = document.getElementById('cart')
if (cartBox) {
  const form = document.getElementById('checkout')
  const co = document.getElementById('co')
  const quote = co && co.dataset.mode === 'quote'
  const err = document.getElementById('co-err')
  const short = (n) => (n.split(' ')[0] || '').slice(0, 4)
  function render() {
    const items = cart.get()
    const count = items.reduce((s, i) => s + i.qty, 0)
    document.getElementById('co-count').textContent = count + ' sản phẩm'
    const total = items.reduce((s, i) => s + (i.price ?? 0) * i.qty, 0)
    const waiting = items.some((i) => i.price == null)
    document.getElementById('co-total').textContent = waiting && !total ? 'Cửa hàng báo giá' : vnd(total) + (waiting ? ' + món chờ báo giá' : '')
    document.getElementById('co-submit').disabled = !items.length
    if (!items.length) {
      cartBox.innerHTML = '<div class="co-empty">Giỏ hàng đang trống.<br><a href="/tim-kiem">Tìm phụ tùng</a> hoặc <a href="/#tim-theo-xe">tìm theo xe</a></div>'
      return
    }
    cartBox.innerHTML = items.map((i, idx) =>
      `<div class="cl"><span class="cl-thumb">${esc(short(i.name))}<em>${i.qty}</em></span>` +
      `<div class="cl-body"><b>${esc(i.name)}</b>${i.label ? `<small>${esc(i.label)}</small>` : ''}` +
      `<div class="cl-ctl"><div class="qty-step sm"><button type="button" data-q="-1" data-idx="${idx}" aria-label="Bớt 1">−</button>` +
      `<input type="number" min="1" max="99" value="${i.qty}" data-idx="${idx}" class="cart-qty" aria-label="Số lượng">` +
      `<button type="button" data-q="1" data-idx="${idx}" aria-label="Thêm 1">+</button></div>` +
      `<button type="button" class="cl-del" data-del="${idx}">Xoá</button></div></div>` +
      `<span class="cl-price">${lineText(i.price, i.qty)}</span></div>`).join('')
  }
  const setQty = (idx, q) => { const items = cart.get(); if (!items[idx]) return; items[idx].qty = Math.min(99, Math.max(1, q || 1)); cart.set(items); render() }
  cartBox.addEventListener('change', (e) => { if (e.target.classList.contains('cart-qty')) setQty(Number(e.target.dataset.idx), Number(e.target.value)) })
  cartBox.addEventListener('click', (e) => {
    const q = e.target.closest('[data-q]')
    if (q) { const items = cart.get(); const i = Number(q.dataset.idx); setQty(i, (items[i]?.qty || 1) + Number(q.dataset.q)); return }
    const d = e.target.closest('[data-del]')
    if (d) { const items = cart.get(); items.splice(Number(d.dataset.del), 1); cart.set(items); render() }
  })
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    err.textContent = ''
    // Tên, số điện thoại đã được public/forms.js kiểm tra và báo dưới từng ô
    if (window.FormCheck && !FormCheck.validate(form)) return
    const data = Object.fromEntries(new FormData(form))
    if (data.pay === 'cod') data.note = ['Thanh toán khi nhận hàng', data.note].filter(Boolean).join(' · ')
    data.items = cart.get().map((i) => ({ id: i.id, qty: i.qty }))
    const btn = document.getElementById('co-submit')
    btn.disabled = true
    btn.classList.add('is-loading')
    window.Loader && Loader.show(quote ? 'Đang gửi yêu cầu báo giá…' : 'Đang đặt hàng…', 'Vui lòng không tắt trang')
    try {
      const res = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(out.error || 'Hệ thống đang bận. Bạn bấm gửi lại sau ít giây nhé.')
      cart.set([])
      location.href = '/don-hang/' + out.code
    } catch (x) {
      window.Loader && Loader.hide()
      // Mất mạng: fetch báo TypeError
      const msg = x instanceof TypeError ? 'Không kết nối được. Bạn kiểm tra mạng rồi bấm gửi lại nhé.' : x.message
      if (/điện thoại|họ tên/i.test(msg) && window.FormCheck) FormCheck.validate(form)
      err.textContent = msg
      btn.disabled = false
      btn.classList.remove('is-loading')
    }
  })
  render()
}

// Ô số lượng có nút − + (trang sản phẩm)
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-step]')
  if (!b) return
  const inp = b.parentElement.querySelector('input')
  inp.value = Math.min(99, Math.max(1, (Number(inp.value) || 1) + Number(b.dataset.step)))
})

// Menu trượt: nút ☰ cạnh logo, đóng bằng nút ×, bấm nền mờ hoặc phím Esc
const drawer = document.getElementById('drawer')
const menuBtn = document.querySelector('[data-drawer-open]')
function setDrawer(open) {
  if (!drawer) return
  document.body.classList.toggle('drawer-open', open)
  drawer.setAttribute('aria-hidden', String(!open))
  menuBtn && menuBtn.setAttribute('aria-expanded', String(open))
  if (open) drawer.querySelector('.drawer-close').focus()
  else menuBtn && menuBtn.focus()
}
menuBtn && menuBtn.addEventListener('click', () => setDrawer(true))
document.querySelectorAll('[data-drawer-close]').forEach((el) => el.addEventListener('click', () => setDrawer(false)))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('drawer-open')) setDrawer(false)
})

// Đổ bóng thanh đầu trang khi cuộn
const header = document.querySelector('.site-header')
const onScroll = () => header && header.classList.toggle('scrolled', window.scrollY > 4)
window.addEventListener('scroll', onScroll, { passive: true })
onScroll()

// Ảnh hiện dần khi tải xong, nền xám giữ chỗ trong lúc chờ
document.querySelectorAll('.post-cover img, .product-gallery img, .thumbs img').forEach((img) => {
  img.classList.add('fade')
  img.parentElement.classList.add('img-wrap')
  const done = () => img.classList.add('loaded')
  if (img.complete && img.naturalWidth) done()
  else img.addEventListener('load', done), img.addEventListener('error', done)
})

// Hiện dần từng khối khi cuộn tới; các thẻ cùng hàng hiện lệch nhau một chút
const REVEAL = '.block-head, .cat-card, .search-panel, .help-card, .list-head, .pcard, .feature, .post, .news-feature, .news-item'
function reveal(root) {
  const els = [...root.querySelectorAll(REVEAL)]
  if (!('IntersectionObserver' in window)) return els.forEach((el) => el.classList.add('reveal', 'in'))
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue
      en.target.classList.add('in')
      io.unobserve(en.target)
    }
  }, { rootMargin: '0px 0px -8% 0px' })
  els.forEach((el) => {
    const sibs = [...el.parentElement.children].filter((c) => c.matches(REVEAL))
    el.style.setProperty('--i', String(Math.min(sibs.indexOf(el) % 4, 6)))
    el.classList.add('reveal')
    io.observe(el)
  })
}
reveal(document)

// Chuyển trang: thanh tiến trình trên cùng; đổi khoảng giá / xem thêm thì danh sách hiện khung xương
const topbar = document.createElement('div')
topbar.className = 'topbar'
document.body.appendChild(topbar)
const skeletonCard = () =>
  '<div class="pcard-skel" aria-hidden="true">' +
  '<span class="skel" style="width:100%;aspect-ratio:1/1;border-radius:8px"></span>' +
  '<div class="row"><span class="skel" style="width:70px;height:18px"></span><span class="skel" style="width:60px;height:12px"></span></div>' +
  '<span class="skel" style="width:92%;height:16px"></span><span class="skel" style="width:65%;height:16px"></span>' +
  '<span class="skel" style="width:80%;height:12px;margin-top:6px"></span><span class="skel" style="width:55%;height:12px"></span>' +
  '<div class="row" style="margin-top:8px"><span class="skel" style="width:90px;height:22px"></span><span class="skel" style="width:74px;height:30px"></span></div>' +
  '</div>'
function startLoading(withSkeleton) {
  topbar.classList.add('run')
  // Dải sản phẩm trượt: thay cả dải bằng 1 trang khung xương
  const track = withSkeleton && document.querySelector('.pslider-track')
  if (track) {
    track.innerHTML = '<div class="pslider-page"><div class="pgrid loading" aria-busy="true">' + Array.from({ length: matchMedia('(max-width:1024px)').matches ? 4 : 8 }, skeletonCard).join('') + '</div></div>'
    return
  }
  const grid = withSkeleton && document.querySelector('.pgrid')
  if (grid) {
    const n = Math.min(Math.max(grid.children.length, 4), 8)
    grid.classList.add('loading')
    grid.setAttribute('aria-busy', 'true')
    grid.innerHTML = Array.from({ length: n }, skeletonCard).join('')
  }
}
// Khung xương toàn trang khi sang trang tìm kiếm / danh mục / sản phẩm (hiện sau 0,25 giây để trang nhanh không bị nháy)
let skelTimer
function pageSkeleton(kind) {
  clearTimeout(skelTimer)
  skelTimer = setTimeout(() => {
    const header = document.querySelector('.site-header')
    const top = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0
    const box = document.createElement('div')
    box.className = 'page-skel'
    box.setAttribute('aria-busy', 'true')
    box.style.top = top + 'px'
    const crumb = '<div class="ps-head"><span class="skel" style="width:160px;height:12px"></span><span class="skel" style="width:min(320px,70%);height:24px"></span></div>'
    const n = innerWidth <= 720 ? 4 : 8
    box.innerHTML = '<div class="wrap">' + crumb + (kind === 'detail'
      ? '<div class="ps-detail"><span class="skel ps-img"></span><div class="ps-info">' +
        '<span class="skel" style="width:90%;height:22px"></span><span class="skel" style="width:60%;height:22px"></span>' +
        '<span class="skel" style="width:40%;height:14px;margin-top:6px"></span><span class="skel" style="width:140px;height:30px;margin-top:8px"></span>' +
        '<div class="ps-chips"><span class="skel" style="width:80px;height:34px"></span><span class="skel" style="width:80px;height:34px"></span><span class="skel" style="width:80px;height:34px"></span></div>' +
        '<span class="skel" style="width:100%;height:46px;margin-top:10px;border-radius:10px"></span></div></div>'
      : '<div class="pgrid">' + Array.from({ length: n }, skeletonCard).join('') + '</div>') + '</div>'
    document.body.appendChild(box)
    requestAnimationFrame(() => box.classList.add('show'))
  }, 250)
}
const skelKind = (url) => /^\/san-pham\/./.test(url.pathname) ? 'detail' : /^\/(tim-kiem|danh-muc\/|san-pham\/?$)/.test(url.pathname) ? 'list' : ''
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]')
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  if (a.target === '_blank' || a.hasAttribute('download') || a.hasAttribute('data-more')) return
  if (a.closest('.drawer')) setDrawer(false)
  const url = new URL(a.href, location.href)
  if (url.origin !== location.origin) return
  if (url.pathname === location.pathname && url.search === location.search) return
  const kind = skelKind(url)
  const inPlace = kind !== 'detail' && !!a.closest('.price-chips, .list-card, .quick')
  startLoading(inPlace)
  if (kind && !inPlace) pageSkeleton(kind)
})
document.addEventListener('submit', (e) => {
  const f = e.target
  if (e.defaultPrevented || f.id === 'checkout') return
  const btn = f.querySelector('button[type=submit]')
  btn && btn.classList.add('busy')
  startLoading(false)
  if (f.method.toLowerCase() === 'get') {
    const kind = skelKind(new URL(f.action, location.href))
    if (kind) pageSkeleton(kind)
  }
})
// Quay lại bằng nút Back: trang lấy từ bộ nhớ đệm, tắt trạng thái đang tải
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return
  topbar.classList.remove('run')
  clearTimeout(skelTimer)
  document.querySelectorAll('.page-skel').forEach((b) => b.remove())
  document.querySelectorAll('.busy').forEach((b) => b.classList.remove('busy'))
  if (document.querySelector('.pgrid.loading')) location.reload()
})

// Banner điện thoại: 3 slide tự chạy 5 giây; chấm, mũi tên hoặc vuốt để chuyển; dừng khi rê chuột / tab bị ẩn
const hero = document.querySelector('[data-hero]')
if (hero) {
  const slides = [...hero.querySelectorAll('.hero-slide')]
  const arts = [...hero.querySelectorAll('.hero-bg')]
  const dots = [...hero.querySelectorAll('.hero-dot')]
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let cur = 0, timer = null, hovering = false
  slides.forEach((s, i) => { if (i !== cur) s.inert = true })
  function go(i) {
    i = (i + slides.length) % slides.length
    if (i === cur) return
    const dir = i > cur ? 1 : -1
    slides.forEach((s) => s.classList.remove('is-prev'))
    // Slide cũ trượt ra ngược hướng với slide mới
    if (dir > 0) slides[cur].classList.add('is-prev')
    else slides[i].classList.add('is-prev')
    void slides[i].offsetWidth
    slides[i].classList.remove('is-prev')
    ;[slides, arts, dots].forEach((list) => {
      list[cur] && list[cur].classList.remove('is-active')
      list[i] && list[i].classList.add('is-active')
    })
    slides[cur].setAttribute('aria-hidden', 'true'); slides[cur].inert = true
    slides[i].setAttribute('aria-hidden', 'false'); slides[i].inert = false
    cur = i
  }
  // Máy tính chỉ có 1 banner cố định; chuyển cảnh chỉ chạy trên điện thoại
  const mobile = window.matchMedia('(max-width:720px)')
  const stop = () => { clearInterval(timer); timer = null }
  const play = () => {
    stop()
    if (!mobile.matches) { go(0); return }
    if (!reduce && !hovering && !document.hidden && slides.length > 1) timer = setInterval(() => go(cur + 1), 5000)
  }
  mobile.addEventListener ? mobile.addEventListener('change', play) : mobile.addListener(play)
  hero.querySelector('[data-hero-prev]')?.addEventListener('click', () => { go(cur - 1); play() })
  hero.querySelector('[data-hero-next]')?.addEventListener('click', () => { go(cur + 1); play() })
  dots.forEach((d) => d.addEventListener('click', () => { go(Number(d.dataset.heroDot)); play() }))
  if (window.matchMedia('(hover: hover)').matches) {
    hero.addEventListener('mouseenter', () => { hovering = true; stop() })
    hero.addEventListener('mouseleave', () => { hovering = false; play() })
  }
  hero.addEventListener('focusin', () => { hovering = true; stop() })
  hero.addEventListener('focusout', () => { hovering = false; play() })
  document.addEventListener('visibilitychange', play)
  // Vuốt ngang trên điện thoại (bỏ qua khi đang chạm vào ô tìm kiếm)
  let x0 = null, y0 = null
  hero.addEventListener('touchstart', (e) => {
    if (e.target.closest('form')) return
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY
  }, { passive: true })
  hero.addEventListener('touchend', (e) => {
    if (x0 == null) return
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0
    x0 = null
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) { go(cur + (dx < 0 ? 1 : -1)); play() }
  }, { passive: true })
  play()
}

// Khung tìm: đổi tab Tên/mã – Số khung; gõ đủ 17 ký tự số khung vào ô tên/mã thì tự tra số khung
document.querySelectorAll('.sp-tabs').forEach((tabs) => {
  const panel = tabs.closest('.search-panel')
  const show = (key, focus) => {
    tabs.querySelectorAll('.sp-tab').forEach((t) => {
      const on = t.dataset.spTab === key
      t.classList.toggle('is-active', on)
      t.setAttribute('aria-selected', String(on))
    })
    panel.querySelectorAll('[data-sp-form]').forEach((f) => (f.hidden = f.dataset.spForm !== key))
    if (focus) panel.querySelector(`[data-sp-form="${key}"] input`).focus()
  }
  tabs.addEventListener('click', (e) => {
    const t = e.target.closest('.sp-tab')
    if (t) show(t.dataset.spTab, true)
  })
  const qForm = panel.querySelector('[data-sp-form="q"]')
  const vinTab = tabs.querySelector('[data-sp-tab="vin"]')
  qForm && qForm.addEventListener('submit', (e) => {
    const v = qForm.q.value.trim()
    const vinOn = vinTab && getComputedStyle(tabs).display !== 'none' && getComputedStyle(vinTab).display !== 'none'
    if (vinOn && /^[A-HJ-NPR-Z0-9]{17}$/i.test(v)) {
      e.preventDefault()
      window.Loader && Loader.show('Đang tra số khung…', 'Đang nhận diện hãng, đời xe', 350)
      location.href = '/tra-vin?vin=' + encodeURIComponent(v.toUpperCase())
    }
  })
})

// Dải sản phẩm: máy tính 8 thẻ mỗi trang (4 cột x 2 hàng, 15/12), điện thoại / máy tính bảng 4 thẻ (2x2).
// Máy chủ chia sẵn trang 8 thẻ; màn hẹp thì chia lại 4 thẻ và vẽ lại chấm. Nút ‹ ›, chấm, vuốt tay (scroll-snap).
// Tự chuyển trang mỗi 5 giây, dừng khi rê chuột / chạm / bấm vào ô trong dải, khi tab ẩn hoặc máy bật giảm chuyển động
document.querySelectorAll('[data-pslider]').forEach((sl) => {
  const track = sl.querySelector('.pslider-track')
  const ctrl = sl.querySelector('.pslider-ctrl')
  const dotsBox = sl.querySelector('.pslider-dots')
  const cards = [...track.querySelectorAll('.pcard')]
  const narrow = window.matchMedia('(max-width:1024px)')
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let pages = [], dots = [], cur = 0, timer, paused = false
  const mark = () => dots.forEach((d, k) => d.classList.toggle('is-active', k === cur))
  const go = (i) => {
    if (pages.length < 2) return
    cur = (i + pages.length) % pages.length
    track.scrollTo({ left: pages[cur].offsetLeft, behavior: reduce ? 'auto' : 'smooth' })
    mark()
  }
  const play = () => {
    clearInterval(timer)
    if (!reduce && !paused && !document.hidden && pages.length > 1) timer = setInterval(() => go(cur + 1), 5000)
  }
  const build = () => {
    const per = narrow.matches ? 4 : 8
    track.innerHTML = ''
    pages = []
    for (let i = 0; i < cards.length; i += per) {
      const page = document.createElement('div')
      page.className = 'pslider-page'
      page.setAttribute('role', 'group')
      page.setAttribute('aria-roledescription', 'slide')
      const grid = document.createElement('div')
      grid.className = 'pgrid'
      cards.slice(i, i + per).forEach((c) => grid.appendChild(c))
      page.appendChild(grid)
      track.appendChild(page)
      pages.push(page)
    }
    pages.forEach((pg, i) => pg.setAttribute('aria-label', 'Trang ' + (i + 1) + ' / ' + pages.length))
    if (dotsBox) {
      dotsBox.innerHTML = pages.map((_, i) => '<button type="button" class="pslider-dot" data-ps-dot="' + i + '" aria-label="Trang ' + (i + 1) + '"></button>').join('')
      dots = [...dotsBox.children]
      dots.forEach((d) => d.addEventListener('click', () => { go(Number(d.dataset.psDot)); play() }))
    }
    if (ctrl) ctrl.hidden = pages.length < 2
    cur = 0
    track.scrollLeft = 0
    mark()
    play()
  }
  // Vuốt tay: cập nhật chấm theo trang đang hiện
  let t
  track.addEventListener('scroll', () => {
    clearTimeout(t)
    t = setTimeout(() => {
      const i = Math.round(track.scrollLeft / track.clientWidth)
      if (i !== cur) { cur = i; mark() }
    }, 80)
  }, { passive: true })
  const pause = (v) => { paused = v; play() }
  sl.addEventListener('mouseenter', () => pause(true))
  sl.addEventListener('mouseleave', () => pause(false))
  sl.addEventListener('focusin', () => pause(true))
  sl.addEventListener('focusout', () => pause(false))
  // Chạm (điện thoại): dừng lúc đang vuốt, thả tay thì đếm lại từ đầu
  track.addEventListener('touchstart', () => pause(true), { passive: true })
  track.addEventListener('touchend', () => pause(false), { passive: true })
  document.addEventListener('visibilitychange', play)
  sl.querySelector('[data-ps-prev]')?.addEventListener('click', () => { go(cur - 1); play() })
  sl.querySelector('[data-ps-next]')?.addEventListener('click', () => { go(cur + 1); play() })
  narrow.addEventListener('change', build)
  build()
})

// Nút kính lúp đầu trang / "Tìm phụ tùng ngay": cuộn tới khung tìm kiếm và mở bàn phím
document.querySelectorAll('[data-focus-search]').forEach((a) => a.addEventListener('click', (e) => {
  const panel = document.getElementById('tim-theo-xe')
  const input = panel && panel.querySelector('[data-sp-form]:not([hidden]) input')
  if (!input) return
  e.preventDefault()
  if (document.body.classList.contains('drawer-open')) setDrawer(false)
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' })
  setTimeout(() => input.focus({ preventScroll: true }), 500)
}))

// Chân trang: điện thoại thu gọn nhóm link, máy tính luôn mở
const footMq = window.matchMedia('(max-width: 720px)')
const syncFooter = () => document.querySelectorAll('.f-group').forEach((d) => { d.open = !footMq.matches })
syncFooter()
footMq.addEventListener('change', syncFooter)

// Nút giỏ hàng cạnh giá trên thẻ sản phẩm. Trên link chạy thử khi giỏ hàng chưa mở thì báo ngày mở
function toast(msg) {
  let el = document.getElementById('toast')
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el) }
  el.textContent = msg
  el.classList.add('show')
  clearTimeout(el._t)
  el._t = setTimeout(() => el.classList.remove('show'), 2600)
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cart]')
  if (!b) return
  if (document.body.classList.contains('hide-cart')) { toast('Giỏ hàng sẽ mở trên link chạy thử ngày 11/12'); return }
  const price = priceOf(b.dataset.price)
  // Chưa có giá mà đang ở chế độ thanh toán: mở trang sản phẩm để gọi báo giá
  if (price == null && !quoteMode()) { location.href = b.dataset.href; return }
  cart.add({ id: Number(b.dataset.cart), name: b.dataset.name, label: '', price, qty: 1 })
  b.classList.add('added')
  toast('Đã thêm vào giỏ hàng')
  setTimeout(() => b.classList.remove('added'), 1200)
})

// "Xem thêm" ở danh sách sản phẩm: nạp trang tiếp nối vào cuối danh sách, nút hiện quạt quay khi đang tải (góp ý 03/12)
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-more]')
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return
  e.preventDefault()
  if (a.classList.contains('is-loading')) return
  a.classList.add('is-loading')
  a.setAttribute('aria-busy', 'true')
  a.innerHTML = (window.Loader?.FAN || '') + '<span>Đang tải…</span>'
  try {
    const res = await fetch(a.href)
    if (!res.ok) throw new Error()
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
    const grid = a.closest('.list-card')?.querySelector('.pgrid')
    const more = doc.querySelectorAll('.pgrid > *')
    if (!grid || !more.length) throw new Error()
    more.forEach((n) => n.classList.add('is-new'))
    grid.append(...more)
    const nextRow = doc.querySelector('.more-row')
    nextRow ? a.closest('.more-row').replaceWith(nextRow) : a.closest('.more-row').remove()
  } catch {
    location.href = a.href
  }
})

// Bộ lọc trang Sản phẩm (28/12): tìm trong danh sách, Xem thêm / Thu gọn, Tên xe + Động cơ đi theo Hãng xe đã tích
const sf = document.getElementById('shop-filter')
if (sf) {
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
  const groups = [...sf.querySelectorAll('[data-sf-group]')]
  const refresh = (g) => {
    const find = g.querySelector('[data-sf-find]')
    const term = find ? norm(find.value.trim()) : ''
    const open = g.classList.contains('is-open') || !!term
    let extra = 0
    g.querySelectorAll('li').forEach((li) => {
      const off = li.dataset.off === '1'
      const match = !term || norm(li.textContent).includes(term)
      const isExtra = li.classList.contains('is-extra') && !li.querySelector('input').checked
      if (isExtra && !off && match) extra++
      li.hidden = off || !match || (isExtra && !open)
    })
    const more = g.querySelector('[data-sf-more]')
    if (more) {
      more.hidden = !!term || (!extra && !g.classList.contains('is-open'))
      more.textContent = g.classList.contains('is-open') ? 'Thu gọn' : 'Xem thêm'
    }
  }
  const byName = (n) => groups.find((g) => g.dataset.sfGroup === n)
  const checked = (n) => [...sf.querySelectorAll(`input[name="${n}"]:checked`)].map((i) => i.value)
  const syncCars = () => {
    const makes = checked('make')
    const models = byName('model')
    if (models) {
      models.querySelectorAll('li').forEach((li) => {
        const off = makes.length > 0 && !makes.includes(li.dataset.make)
        li.dataset.off = off ? '1' : ''
        if (off) li.querySelector('input').checked = false
      })
      refresh(models)
    }
    const cars = [...sf.querySelectorAll('input[name="model"]:checked')].map((i) => i.closest('li').dataset.make + '|' + i.value)
    const eng = sf.querySelector('[data-sf-engine]')
    if (eng) {
      ;[...eng.options].forEach((o) => {
        if (!o.value) return
        const list = (o.dataset.cars || '').split(';')
        const ok = cars.length ? list.some((x) => cars.includes(x)) : makes.length ? list.some((x) => makes.includes(x.split('|')[0])) : true
        o.hidden = o.disabled = !ok
        if (!ok && o.selected) eng.value = ''
      })
    }
  }
  groups.forEach((g) => {
    g.querySelector('[data-sf-find]')?.addEventListener('input', () => refresh(g))
    g.querySelector('[data-sf-more]')?.addEventListener('click', () => { g.classList.toggle('is-open'); refresh(g) })
    refresh(g)
  })
  sf.addEventListener('change', (e) => { if (e.target.name === 'make' || e.target.name === 'model') syncCars() })
  syncCars()
}
