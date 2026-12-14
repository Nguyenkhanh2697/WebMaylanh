// Quản trị > Đơn hàng và Yêu cầu báo giá: theo dõi xử lý từng yêu cầu.
// - Danh sách: tab theo trạng thái (có số đếm), tìm kiếm, lọc ngày, đổi trạng thái ngay trên dòng,
//   chọn nhiều dòng để đổi cùng lúc, xuất Excel (.xlsx), cảnh báo yêu cầu chờ quá lâu
// - Chi tiết: thanh tiến trình, đổi trạng thái kèm ghi chú, lịch sử ai làm gì lúc nào, in đơn
// Mọi thay đổi ghi vào bảng activity_log (migration 0004).
import { Hono } from 'hono'
import type { Context } from 'hono'
import type { FC } from 'hono/jsx'
import type { AppEnv, Env } from '../lib/types'
import { formatVnd, lineVnd } from '../lib/text'
import {
  orderStatuses, QUOTE_STATUSES, QUOTE_HANDLED, findStatus, vnTime, ago, ageMinutes, RANGES, zaloLink,
  type StatusDef,
} from '../lib/workflow'
import { xlsxResponse, type XlsxCol } from '../lib/xlsx'
import { AdminLayout } from '../views/admin-layout'
import {
  IconPhone, IconZalo, IconSearch, IconDownload, IconPrint, IconExternal, IconNote, IconBack, IconUser, IconPin, IconCar,
  IconClock, IconReceipt, IconChat,
} from '../views/icons'

export const work = new Hono<AppEnv>()
type C = Context<AppEnv>
type Kind = 'order' | 'quote'

const PAGE = 50
// Chờ quá 2 giờ mà chưa ai gọi thì báo đỏ
const LATE_MIN = 120

const KINDS = {
  order: { table: 'orders', base: '/admin/don-hang', search: ['code', 'customer_name', 'phone'] },
  quote: { table: 'quote_requests', base: '/admin/bao-gia', search: ['name', 'phone', 'vehicle', 'message'] },
} as const
const statusesOf = (env: Env, kind: Kind) => (kind === 'order' ? orderStatuses(env) : QUOTE_STATUSES)

// ---------- Ghi thay đổi trạng thái / ghi chú (dùng chung cho form và nút đổi nhanh) ----------
async function applyChange(env: Env, actor: string, kind: Kind, ids: number[], status: string | null, note: string) {
  const { table } = KINDS[kind]
  if (status && !statusesOf(env, kind).some((s) => s.value === status)) throw new Error('Trạng thái không hợp lệ')
  if (!ids.length) return 0
  const db = env.DB
  const { results } = await db.prepare(`SELECT id, status FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids).all<{ id: number; status: string }>()
  const stmts: D1PreparedStatement[] = []
  let changed = 0
  for (const r of results) {
    const move = !!status && status !== r.status
    if (!move && !note) continue
    if (move) {
      changed++
      stmts.push(kind === 'quote'
        ? db.prepare("UPDATE quote_requests SET status = ?, handled = ?, updated_at = datetime('now') WHERE id = ?").bind(status, QUOTE_HANDLED.includes(status!) ? 1 : 0, r.id)
        : db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(status, r.id))
    }
    if (note) stmts.push(db.prepare(`UPDATE ${table} SET staff_note = ?, updated_at = datetime('now') WHERE id = ?`).bind(note, r.id))
    stmts.push(db.prepare('INSERT INTO activity_log (kind, ref_id, from_status, to_status, note, actor) VALUES (?,?,?,?,?,?)')
      .bind(kind, r.id, r.status, move ? status : null, note || null, actor))
  }
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90))
  return changed
}

// Đổi nhanh từ danh sách (một hoặc nhiều dòng), trả JSON cho public/admin-work.js
work.post('/api/trang-thai', async (c) => {
  const b = await c.req.json<{ kind?: string; ids?: unknown[]; status?: string; note?: string }>().catch(() => ({} as any))
  const kind = b.kind === 'quote' ? 'quote' : b.kind === 'order' ? 'order' : null
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 200)
  const status = String(b.status || '')
  if (!kind || !ids.length || !status) return c.json({ error: 'Thiếu thông tin' }, 400)
  try {
    const changed = await applyChange(c.env, c.get('admin')!, kind, ids, status, String(b.note || '').trim().slice(0, 1000))
    const def = findStatus(statusesOf(c.env, kind), status)
    return c.json({ ok: true, changed, label: def.label, tone: def.tone })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- Lọc chung: trạng thái, khoảng ngày, từ khoá ----------
type Filter = { tt: string; tg: string; q: string; p: number }
function readFilter(c: C, list: StatusDef[]): Filter {
  const tt = c.req.query('tt') || ''
  const tg = c.req.query('tg') || ''
  return {
    tt: list.some((s) => s.value === tt) || tt === 'tre' ? tt : '',
    tg: Object.hasOwn(RANGES, tg) ? tg : '', // hasOwn: tg=__proto__ / constructor không phải khoảng ngày hợp lệ
    q: (c.req.query('q') || '').trim().slice(0, 100),
    p: Math.max(1, Number(c.req.query('p')) || 1),
  }
}
function whereOf(kind: Kind, f: Filter, withStatus: boolean) {
  const w: string[] = []
  const b: (string | number)[] = []
  if (f.tg) w.push(RANGES[f.tg].sql)
  if (f.q) {
    w.push('(' + KINDS[kind].search.map((col) => `${col} LIKE ?`).join(' OR ') + ')')
    KINDS[kind].search.forEach(() => b.push(`%${f.q}%`))
  }
  if (withStatus && f.tt === 'tre') w.push(`status = '${kind === 'order' ? 'Chờ thanh toán' : 'Mới'}' AND created_at <= datetime('now', '-${LATE_MIN} minutes')`)
  else if (withStatus && f.tt) { w.push('status = ?'); b.push(f.tt) }
  return { sql: w.length ? 'WHERE ' + w.join(' AND ') : '', b }
}
const link = (base: string, f: Partial<Filter>) => {
  const p = new URLSearchParams()
  if (f.tt) p.set('tt', f.tt)
  if (f.tg) p.set('tg', f.tg)
  if (f.q) p.set('q', f.q)
  if (f.p && f.p > 1) p.set('p', String(f.p))
  const s = p.toString()
  return s ? `${base}?${s}` : base
}

async function countsOf(env: Env, kind: Kind, f: Filter) {
  const w = whereOf(kind, f, false)
  const first = kind === 'order' ? 'Chờ thanh toán' : 'Mới'
  const [byStatus, late] = await env.DB.batch([
    env.DB.prepare(`SELECT status, COUNT(*) AS n FROM ${KINDS[kind].table} ${w.sql} GROUP BY status`).bind(...w.b),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM ${KINDS[kind].table} ${w.sql ? w.sql + ' AND' : 'WHERE'} status = ? AND created_at <= datetime('now', '-${LATE_MIN} minutes')`).bind(...w.b, first),
  ])
  const m = new Map((byStatus.results as { status: string; n: number }[]).map((r) => [r.status, r.n]))
  return { m, all: [...m.values()].reduce((a, b) => a + b, 0), late: (late.results[0] as { n: number }).n }
}

// ---------- Thành phần giao diện dùng chung ----------
export const Pill: FC<{ d: StatusDef }> = ({ d }) => <span class={'ad-pill ' + d.tone} title={d.hint}>{d.label}</span>

const Tabs: FC<{ base: string; f: Filter; list: StatusDef[]; counts: Awaited<ReturnType<typeof countsOf>> }> = ({ base, f, list, counts }) => (
  <nav class="wk-tabs" aria-label="Lọc theo trạng thái">
    <a href={link(base, { ...f, tt: '', p: 1 })} class={!f.tt ? 'on' : undefined}>Tất cả <em>{counts.all}</em></a>
    {list.map((s) => (
      <a href={link(base, { ...f, tt: s.value, p: 1 })} class={(f.tt === s.value ? 'on ' : '') + 't-' + s.tone} data-status={s.value}>
        <i class={'wk-dot ' + s.tone}></i>{s.label} <em>{counts.m.get(s.value) || 0}</em>
      </a>
    ))}
    {counts.late > 0 && (
      <a href={link(base, { ...f, tt: 'tre', p: 1 })} class={'wk-tab-late' + (f.tt === 'tre' ? ' on' : '')} title={`Chờ quá ${LATE_MIN / 60} giờ chưa gọi`}>
        <IconClock size={15} /> Chờ quá lâu <em>{counts.late}</em>
      </a>
    )}
  </nav>
)

const Toolbar: FC<{ base: string; f: Filter; placeholder: string }> = ({ base, f, placeholder }) => (
  <div class="wk-bar">
    <form class="wk-search" method="get" action={base} data-loader="off">
      <IconSearch size={17} />
      <input type="search" name="q" value={f.q} placeholder={placeholder} aria-label="Tìm kiếm" />
      {f.tt && <input type="hidden" name="tt" value={f.tt} />}
      {f.tg && <input type="hidden" name="tg" value={f.tg} />}
      {f.q && <a href={link(base, { ...f, q: '', p: 1 })} class="wk-clear" aria-label="Xoá tìm kiếm">×</a>}
    </form>
    <div class="wk-seg" role="group" aria-label="Khoảng thời gian">
      <a href={link(base, { ...f, tg: '', p: 1 })} class={!f.tg ? 'on' : undefined}>Tất cả</a>
      {Object.entries(RANGES).map(([k, r]) => <a href={link(base, { ...f, tg: k, p: 1 })} class={f.tg === k ? 'on' : undefined}>{r.label}</a>)}
    </div>
    <a href={link(base + '/xuat', { ...f, p: 1 })} class="ad-btn" title="Tải danh sách đang lọc, mở bằng Excel"><IconDownload size={16} /> Xuất Excel</a>
  </div>
)

const BulkBar: FC<{ kind: Kind; list: StatusDef[] }> = ({ kind, list }) => (
  <div class="wk-bulk" data-kind={kind} hidden>
    <span>Đã chọn <b class="js-bulk-n">0</b></span>
    <label>Chuyển sang
      <select class="js-bulk-status">
        {list.map((s) => <option value={s.value}>{s.label}</option>)}
      </select>
    </label>
    <button type="button" class="ad-btn ad-btn-primary js-bulk-apply">Áp dụng</button>
    <button type="button" class="wk-link js-bulk-clear">Bỏ chọn</button>
  </div>
)

const StatusSelect: FC<{ kind: Kind; id: number; name: string; cur: string; list: StatusDef[] }> = ({ kind, id, name, cur, list }) => (
  <select class={'wk-status js-status t-' + findStatus(list, cur).tone} data-kind={kind} data-id={id} data-name={name} data-prev={cur} aria-label={`Trạng thái của ${name}`}>
    {list.map((s) => <option value={s.value} selected={s.value === cur} data-tone={s.tone}>{s.label}</option>)}
  </select>
)

const Pager: FC<{ base: string; f: Filter; total: number }> = ({ base, f, total }) => {
  const pages = Math.max(1, Math.ceil(total / PAGE))
  if (total <= PAGE) return <div class="wk-foot"><span>{total} dòng</span></div>
  return (
    <div class="wk-foot">
      <span>{(f.p - 1) * PAGE + 1}–{Math.min(f.p * PAGE, total)} / {total}</span>
      <span class="wk-pages">
        {f.p > 1 ? <a href={link(base, { ...f, p: f.p - 1 })} class="ad-btn">‹ Trước</a> : <span class="ad-btn is-off">‹ Trước</span>}
        <b>Trang {f.p}/{pages}</b>
        {f.p < pages ? <a href={link(base, { ...f, p: f.p + 1 })} class="ad-btn">Sau ›</a> : <span class="ad-btn is-off">Sau ›</span>}
      </span>
    </div>
  )
}

const Wait: FC<{ t: string; open: boolean }> = ({ t, open }) => {
  const late = open && ageMinutes(t) > LATE_MIN
  return (
    <span class="wk-time">
      {vnTime(t)}
      <small class={late ? 'wk-late' : undefined}>{late ? '⚠ chờ ' : ''}{ago(t)}</small>
    </span>
  )
}

const Contact: FC<{ phone: string }> = ({ phone }) => (
  <span class="wk-contact">
    <a href={`tel:${phone}`} class="wk-ico-btn" title={`Gọi ${phone}`} aria-label={`Gọi ${phone}`}><IconPhone size={16} /></a>
    <a href={zaloLink(phone)} target="_blank" rel="noopener" class="wk-ico-btn zalo" title="Nhắn Zalo" aria-label="Nhắn Zalo"><IconZalo size={18} /></a>
  </span>
)

// Thanh tiến trình các bước; mốc thời gian lấy từ lần đầu chuyển sang bước đó
type Log = { id: number; from_status: string | null; to_status: string | null; note: string | null; actor: string | null; created_at: string }
const Stepper: FC<{ list: StatusDef[]; cur: StatusDef; created: string; logs: Log[] }> = ({ list, cur, created, logs }) => {
  const steps = list.filter((s) => s.step >= 0)
  const reached = (v: string, i: number) => (i === 0 ? created : [...logs].reverse().find((l) => l.to_status === v)?.created_at)
  const off = cur.step < 0
  return (
    <div class={'wk-steps' + (off ? ' is-off' : '')}>
      {steps.map((s, i) => {
        const state = off ? '' : s.step < cur.step ? 'is-done' : s.step === cur.step ? 'is-now' : ''
        const t = state ? reached(s.value, i) : undefined
        return (
          <div class={'wk-step ' + state}>
            <span class="wk-step-dot">{state === 'is-done' ? '✓' : i + 1}</span>
            <b>{s.label}</b>
            <small>{t ? vnTime(t) : state === 'is-now' ? 'Hiện tại' : ''}</small>
          </div>
        )
      })}
      {off && <div class="wk-steps-off"><Pill d={cur} /> {cur.hint}</div>}
    </div>
  )
}

const Timeline: FC<{ list: StatusDef[]; logs: Log[]; created: string; createdText: string }> = ({ list, logs, created, createdText }) => (
  <ol class="wk-timeline">
    {logs.map((l) => (
      <li class={l.to_status ? 't-' + findStatus(list, l.to_status).tone : 't-note'}>
        <span class="wk-tl-dot"></span>
        <div>
          <p>
            {l.to_status ? (
              <>Chuyển {l.from_status && <><Pill d={findStatus(list, l.from_status)} /> → </>}<Pill d={findStatus(list, l.to_status)} /></>
            ) : (
              <><IconNote size={15} /> Thêm ghi chú</>
            )}
          </p>
          {l.note && <blockquote>{l.note}</blockquote>}
          <small>{l.actor || 'Hệ thống'} · {vnTime(l.created_at)} · {ago(l.created_at)}</small>
        </div>
      </li>
    ))}
    <li class="t-start">
      <span class="wk-tl-dot"></span>
      <div><p>{createdText}</p><small>{vnTime(created)} · {ago(created)}</small></div>
    </li>
  </ol>
)

const QUICK_NOTES = {
  order: ['Không nghe máy, gọi lại sau', 'Đã xác nhận, khách hẹn nhận', 'Đã gửi xe khách / ship COD', 'Khách đổi ý, không mua'],
  quote: ['Không nghe máy, gọi lại sau', 'Đã xin ảnh / số khung qua Zalo', 'Đã gửi báo giá qua Zalo', 'Khách hẹn trả lời sau'],
}

// Khung đổi trạng thái ở trang chi tiết: mỗi trạng thái là một thẻ chọn, ghi chú kèm theo, mẫu ghi chú bấm nhanh
const StatusForm: FC<{ action: string; list: StatusDef[]; cur: string; kind: Kind }> = ({ action, list, cur, kind }) => (
  <form method="post" action={action} class="wk-sform" data-loader="Đang lưu…">
    <fieldset>
      <legend>Trạng thái</legend>
      <div class="wk-opts">
        {list.map((s) => (
          <label class={'wk-opt t-' + s.tone}>
            <input type="radio" name="status" value={s.value} checked={s.value === cur} />
            <span><b><i class={'wk-dot ' + s.tone}></i>{s.label}</b><small>{s.hint}</small></span>
          </label>
        ))}
      </div>
    </fieldset>
    <label class="wk-note-lbl" for="wk-note">Ghi chú <small>(khách không thấy, lưu vào lịch sử)</small></label>
    {/* Ô ghi chú gọn (07/12): ô nhập + dải ghi chú nhanh chung một khung */}
    <div class="wk-note-box">
      <textarea id="wk-note" name="note" rows={3} maxlength={1000} placeholder="Ví dụ: Khách hẹn 3h chiều qua lấy, đã báo giá 1.250.000đ…"></textarea>
      <div class="wk-quick"><span class="wk-quick-lbl">Ghi nhanh</span>{QUICK_NOTES[kind].map((t) => <button type="button" class="js-quick">{t}</button>)}</div>
    </div>
    <button class="ad-btn ad-btn-primary wk-save">Lưu cập nhật</button>
  </form>
)

const Flash: FC<{ ok?: string }> = ({ ok }) =>
  ok === 'saved' ? <div class="ad-alert good" role="status">Đã lưu cập nhật.</div>
    : ok === 'same' ? <div class="ad-alert" role="status">Không có gì thay đổi. Chọn trạng thái khác hoặc nhập ghi chú.</div>
      : null

async function postDetail(c: C, kind: Kind) {
  const id = Number(c.req.param('id'))
  const f = await c.req.parseBody()
  const note = String(f.note || '').trim().slice(0, 1000)
  const status = String(f.status || '') || null
  let ok = 'saved'
  try {
    const changed = await applyChange(c.env, c.get('admin')!, kind, [id], status, note)
    if (!changed && !note) ok = 'same'
  } catch {
    ok = 'same'
  }
  return c.redirect(`${KINDS[kind].base}/${id}?ok=${ok}`, 303)
}

const logsOf = (env: Env, kind: Kind, id: number) =>
  env.DB.prepare('SELECT * FROM activity_log WHERE kind = ? AND ref_id = ? ORDER BY id DESC LIMIT 100').bind(kind, id).all<Log>()

// =====================================================================
// ĐƠN HÀNG
// =====================================================================
type OrderRow = {
  id: number; code: string; customer_name: string; phone: string; address: string | null; note: string | null; total: number
  status: string; created_at: string; updated_at: string | null; staff_note: string | null; n_items: number; first_item: string | null
}

work.get('/don-hang', async (c) => {
  const list = orderStatuses(c.env)
  const f = readFilter(c, list)
  const base = KINDS.order.base
  const w = whereOf('order', f, true)
  const [counts, rows] = await Promise.all([
    countsOf(c.env, 'order', f),
    c.env.DB.prepare(`SELECT o.*,
        (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS n_items,
        (SELECT name FROM order_items i WHERE i.order_id = o.id ORDER BY i.id LIMIT 1) AS first_item
      FROM orders o ${w.sql} ORDER BY o.id DESC LIMIT ${PAGE} OFFSET ${(f.p - 1) * PAGE}`).bind(...w.b).all<OrderRow>(),
  ])
  const total = f.tt === 'tre' ? counts.late : f.tt ? counts.m.get(f.tt) || 0 : counts.all
  const first = list[0].value
  return c.html(
    <AdminLayout title="Đơn hàng" sub="Theo dõi từng đơn từ lúc khách gửi đến khi giao xong. Đổi trạng thái ngay trên dòng hoặc bấm mã đơn để xem chi tiết." active="orders" v={c.var}>
      <Tabs base={base} f={f} list={list} counts={counts} />
      <div class="ad-card ad-table-card wk-card">
        <Toolbar base={base} f={f} placeholder="Tìm mã đơn, tên khách, số điện thoại…" />
        <BulkBar kind="order" list={list} />
        {!rows.results.length ? (
          <div class="ad-empty"><b>Không có đơn hàng nào{f.tt || f.q || f.tg ? ' khớp bộ lọc' : ''}.</b><span>{f.tt || f.q || f.tg ? <a href={base}>Xem tất cả đơn</a> : 'Khi khách gửi từ giỏ hàng, đơn sẽ hiện ở đây.'}</span></div>
        ) : (
          <table class="ad-table wk-table">
            <thead><tr>
              <th class="wk-chk"><input type="checkbox" class="js-check-all" aria-label="Chọn tất cả" /></th>
              <th>Mã đơn</th><th>Khách hàng</th><th>Sản phẩm</th><th class="ad-num">Tổng tiền</th><th>Thời gian</th><th>Trạng thái</th><th></th>
            </tr></thead>
            <tbody>
              {rows.results.map((o) => (
                <tr data-id={o.id} class={o.status === first && ageMinutes(o.created_at) > LATE_MIN ? 'is-late' : undefined}>
                  <td class="wk-chk"><input type="checkbox" class="js-check" value={o.id} aria-label={`Chọn đơn ${o.code}`} /></td>
                  <td data-label="Mã đơn"><a href={`${base}/${o.id}`} class="ad-code wk-code">{o.code}</a></td>
                  <td data-label="Khách hàng">
                    <b>{o.customer_name}</b>
                    <a href={`tel:${o.phone}`} class="ad-tel">{o.phone}</a>
                    {o.address && <small class="ad-muted wk-clip">{o.address}</small>}
                  </td>
                  <td data-label="Sản phẩm">
                    <span class="wk-clip">{o.first_item || '—'}</span>
                    {o.n_items > 1 && <small class="ad-muted">+ {o.n_items - 1} sản phẩm khác</small>}
                    {o.staff_note && <small class="wk-lastnote" title={o.staff_note}><IconNote size={13} /> {o.staff_note}</small>}
                  </td>
                  <td data-label="Tổng tiền" class="ad-num"><b>{lineVnd(o.total)}</b></td>
                  <td data-label="Thời gian"><Wait t={o.created_at} open={o.status === first} /></td>
                  <td data-label="Trạng thái"><StatusSelect kind="order" id={o.id} name={`đơn ${o.code}`} cur={o.status} list={list} /></td>
                  <td class="wk-actions"><Contact phone={o.phone} /><a href={`${base}/${o.id}`} class="ad-btn wk-open">Chi tiết</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager base={base} f={f} total={total} />
      </div>
      <script src="/admin-work.js" defer></script>
    </AdminLayout>,
  )
})

work.get('/don-hang/xuat', async (c) => {
  const list = orderStatuses(c.env)
  const f = readFilter(c, list)
  const w = whereOf('order', f, true)
  const { results } = await c.env.DB.prepare(`SELECT o.*,
      (SELECT GROUP_CONCAT(i.sku || ' x' || i.qty, '; ') FROM order_items i WHERE i.order_id = o.id) AS items
    FROM orders o ${w.sql} ORDER BY o.id DESC LIMIT 5000`).bind(...w.b).all<OrderRow & { items: string | null }>()
  const cols: XlsxCol[] = [
    { h: 'Mã đơn', w: 14 }, { h: 'Thời gian', w: 18 }, { h: 'Khách hàng', w: 24 }, { h: 'Điện thoại', w: 15 }, { h: 'Địa chỉ', w: 36 },
    { h: 'Ghi chú khách', w: 30 }, { h: 'Sản phẩm', w: 30 }, { h: 'Tổng tiền (đ)', w: 15, num: true }, { h: 'Trạng thái', w: 16 }, { h: 'Ghi chú cửa hàng', w: 36 },
  ]
  const rows = results.map((o) => [o.code, vnTime(o.created_at), o.customer_name, o.phone, o.address, o.note, (o.items || '').split('; ').join('\n'), o.total, findStatus(list, o.status).label, o.staff_note])
  return xlsxResponse('don-hang', 'Đơn hàng', cols, rows)
})

work.get('/don-hang/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'))
  const list = orderStatuses(c.env)
  const o = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<OrderRow>()
  if (!o) return c.redirect(KINDS.order.base)
  const [items, logs] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').bind(id).all<{ sku: string; name: string; variant: string | null; price: number; qty: number }>(),
    logsOf(c.env, 'order', id),
  ])
  const cur = findStatus(list, o.status)
  return c.html(
    <AdminLayout title={`Đơn ${o.code}`} sub={`Khách gửi lúc ${vnTime(o.created_at)} (${ago(o.created_at)})`} active="orders" v={c.var}
      actions={<button type="button" class="ad-btn js-print"><IconPrint size={16} /> In đơn</button>}>
      <div class="wk-detail-top">
        <a href={KINDS.order.base} class="wk-back"><IconBack size={16} /> Danh sách đơn</a>
        <Pill d={cur} />
      </div>
      <Flash ok={c.req.query('ok')} />
      <div class="ad-card wk-steps-card"><Stepper list={list} cur={cur} created={o.created_at} logs={logs.results} /></div>
      <div class="wk-detail">
        <div class="wk-col">
          <section class="ad-card wk-box">
            <h2><IconUser size={18} /> Khách hàng</h2>
            <div class="wk-cust">
              <div><b class="wk-big">{o.customer_name}</b><a href={`tel:${o.phone}`} class="ad-tel">{o.phone}</a></div>
              <div class="wk-cta">
                <a href={`tel:${o.phone}`} class="ad-btn ad-btn-primary"><IconPhone size={16} /> Gọi ngay</a>
                <a href={zaloLink(o.phone)} target="_blank" rel="noopener" class="ad-btn"><IconZalo size={18} /> Zalo</a>
              </div>
            </div>
            <dl class="wk-dl">
              <dt><IconPin size={15} /> Địa chỉ</dt><dd>{o.address || <span class="ad-muted">Chưa có</span>}</dd>
              <dt><IconNote size={15} /> Khách ghi chú</dt><dd>{o.note || <span class="ad-muted">Không có</span>}</dd>
            </dl>
          </section>
          <section class="ad-card wk-box">
            <h2><IconReceipt size={18} /> Sản phẩm ({items.results.length})</h2>
            <table class="wk-items">
              <thead><tr><th>Sản phẩm</th><th class="ad-num">Đơn giá</th><th class="ad-num">SL</th><th class="ad-num">Thành tiền</th></tr></thead>
              <tbody>
                {items.results.map((i) => (
                  <tr>
                    <td><b>{i.name}</b><small class="ad-muted"><a href={`/admin/san-pham?q=${encodeURIComponent(i.sku)}`} class="ad-code">{i.sku}</a>{i.variant ? ' · ' + i.variant : ''}</small></td>
                    <td class="ad-num">{lineVnd(i.price)}</td>
                    <td class="ad-num">{i.qty}</td>
                    <td class="ad-num"><b>{lineVnd(i.price * i.qty)}</b></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colspan={3}>Tạm tính <small class="ad-muted">(chưa gồm phí giao)</small></td><td class="ad-num wk-total">{lineVnd(o.total)}</td></tr></tfoot>
            </table>
            <p class="ad-note"><a href={`/don-hang/${o.code}`} target="_blank" rel="noopener"><IconExternal size={14} /> Xem trang khách nhìn thấy</a></p>
          </section>
        </div>
        <div class="wk-col">
          <section class="ad-card wk-box no-print">
            <h2>Cập nhật xử lý</h2>
            <StatusForm action={`${KINDS.order.base}/${o.id}`} list={list} cur={o.status} kind="order" />
          </section>
          <section class="ad-card wk-box">
            <h2><IconClock size={18} /> Lịch sử</h2>
            <Timeline list={list} logs={logs.results} created={o.created_at} createdText="Khách gửi đơn từ giỏ hàng trên website" />
          </section>
        </div>
      </div>
      <script src="/admin-work.js" defer></script>
    </AdminLayout>,
  )
})
work.post('/don-hang/:id{[0-9]+}', (c) => postDetail(c, 'order'))

// =====================================================================
// YÊU CẦU BÁO GIÁ
// =====================================================================
type QuoteRow = {
  id: number; name: string; phone: string; vehicle: string | null; message: string | null; product_sku: string | null
  status: string; created_at: string; updated_at: string | null; staff_note: string | null
}

work.get('/bao-gia', async (c) => {
  const list = QUOTE_STATUSES
  const f = readFilter(c, list)
  const base = KINDS.quote.base
  const w = whereOf('quote', f, true)
  const [counts, rows] = await Promise.all([
    countsOf(c.env, 'quote', f),
    c.env.DB.prepare(`SELECT * FROM quote_requests ${w.sql} ORDER BY id DESC LIMIT ${PAGE} OFFSET ${(f.p - 1) * PAGE}`).bind(...w.b).all<QuoteRow>(),
  ])
  const total = f.tt === 'tre' ? counts.late : f.tt ? counts.m.get(f.tt) || 0 : counts.all
  return c.html(
    <AdminLayout title="Yêu cầu báo giá" sub="Khách chưa tìm thấy phụ tùng hoặc chưa chắc đúng xe. Gọi lại tư vấn, cập nhật từng bước đến khi chốt." active="quotes" v={c.var}>
      <Tabs base={base} f={f} list={list} counts={counts} />
      <div class="ad-card ad-table-card wk-card">
        <Toolbar base={base} f={f} placeholder="Tìm tên khách, số điện thoại, xe, phụ tùng…" />
        <BulkBar kind="quote" list={list} />
        {!rows.results.length ? (
          <div class="ad-empty"><b>Không có yêu cầu nào{f.tt || f.q || f.tg ? ' khớp bộ lọc' : ''}.</b><span>{f.tt || f.q || f.tg ? <a href={base}>Xem tất cả yêu cầu</a> : 'Yêu cầu từ trang "Yêu cầu báo giá" sẽ hiện ở đây.'}</span></div>
        ) : (
          <table class="ad-table wk-table">
            <thead><tr>
              <th class="wk-chk"><input type="checkbox" class="js-check-all" aria-label="Chọn tất cả" /></th>
              <th>Khách hàng</th><th>Xe</th><th>Cần tìm</th><th>Thời gian</th><th>Trạng thái</th><th></th>
            </tr></thead>
            <tbody>
              {rows.results.map((q) => (
                <tr data-id={q.id} class={q.status === 'Mới' && ageMinutes(q.created_at) > LATE_MIN ? 'is-late' : undefined}>
                  <td class="wk-chk"><input type="checkbox" class="js-check" value={q.id} aria-label={`Chọn yêu cầu của ${q.name}`} /></td>
                  <td data-label="Khách hàng"><a href={`${base}/${q.id}`} class="wk-name"><b>{q.name}</b></a><a href={`tel:${q.phone}`} class="ad-tel">{q.phone}</a></td>
                  <td data-label="Xe"><span class="wk-clip">{q.vehicle || '—'}</span></td>
                  <td data-label="Cần tìm">
                    <span class="wk-clip">{q.message || '—'}</span>
                    {q.product_sku && <small class="ad-muted">Đang xem mã: <span class="ad-code">{q.product_sku}</span></small>}
                    {q.staff_note && <small class="wk-lastnote" title={q.staff_note}><IconNote size={13} /> {q.staff_note}</small>}
                  </td>
                  <td data-label="Thời gian"><Wait t={q.created_at} open={q.status === 'Mới'} /></td>
                  <td data-label="Trạng thái"><StatusSelect kind="quote" id={q.id} name={`yêu cầu của ${q.name}`} cur={q.status} list={list} /></td>
                  <td class="wk-actions"><Contact phone={q.phone} /><a href={`${base}/${q.id}`} class="ad-btn wk-open">Chi tiết</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pager base={base} f={f} total={total} />
      </div>
      <script src="/admin-work.js" defer></script>
    </AdminLayout>,
  )
})

work.get('/bao-gia/xuat', async (c) => {
  const f = readFilter(c, QUOTE_STATUSES)
  const w = whereOf('quote', f, true)
  const { results } = await c.env.DB.prepare(`SELECT * FROM quote_requests ${w.sql} ORDER BY id DESC LIMIT 5000`).bind(...w.b).all<QuoteRow>()
  const cols: XlsxCol[] = [
    { h: 'Thời gian', w: 18 }, { h: 'Khách hàng', w: 24 }, { h: 'Điện thoại', w: 15 }, { h: 'Xe', w: 24 }, { h: 'Cần tìm', w: 40 },
    { h: 'Mã đang xem', w: 18 }, { h: 'Trạng thái', w: 16 }, { h: 'Ghi chú cửa hàng', w: 36 },
  ]
  const rows = results.map((q) => [vnTime(q.created_at), q.name, q.phone, q.vehicle, q.message, q.product_sku, findStatus(QUOTE_STATUSES, q.status).label, q.staff_note])
  return xlsxResponse('yeu-cau-bao-gia', 'Yêu cầu báo giá', cols, rows)
})

work.get('/bao-gia/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'))
  const list = QUOTE_STATUSES
  const q = await c.env.DB.prepare('SELECT * FROM quote_requests WHERE id = ?').bind(id).first<QuoteRow>()
  if (!q) return c.redirect(KINDS.quote.base)
  const logs = await logsOf(c.env, 'quote', id)
  const cur = findStatus(list, q.status)
  return c.html(
    <AdminLayout title={`Yêu cầu của ${q.name}`} sub={`Gửi lúc ${vnTime(q.created_at)} (${ago(q.created_at)})`} active="quotes" v={c.var}>
      <div class="wk-detail-top">
        <a href={KINDS.quote.base} class="wk-back"><IconBack size={16} /> Danh sách yêu cầu</a>
        <Pill d={cur} />
      </div>
      <Flash ok={c.req.query('ok')} />
      <div class="ad-card wk-steps-card"><Stepper list={list} cur={cur} created={q.created_at} logs={logs.results} /></div>
      <div class="wk-detail">
        <div class="wk-col">
          <section class="ad-card wk-box">
            <h2><IconUser size={18} /> Khách hàng</h2>
            <div class="wk-cust">
              <div><b class="wk-big">{q.name}</b><a href={`tel:${q.phone}`} class="ad-tel">{q.phone}</a></div>
              <div class="wk-cta">
                <a href={`tel:${q.phone}`} class="ad-btn ad-btn-primary"><IconPhone size={16} /> Gọi ngay</a>
                <a href={zaloLink(q.phone)} target="_blank" rel="noopener" class="ad-btn"><IconZalo size={18} /> Zalo</a>
              </div>
            </div>
          </section>
          <section class="ad-card wk-box">
            <h2><IconChat size={18} /> Nội dung yêu cầu</h2>
            <dl class="wk-dl">
              <dt><IconCar size={15} /> Xe</dt><dd>{q.vehicle || <span class="ad-muted">Khách chưa ghi</span>}</dd>
              <dt><IconSearch size={15} /> Cần tìm</dt><dd class="wk-pre">{q.message || <span class="ad-muted">Khách chưa ghi</span>}</dd>
              {q.product_sku && <><dt><IconReceipt size={15} /> Đang xem mã</dt><dd><a href={`/admin/san-pham?q=${encodeURIComponent(q.product_sku)}`} class="ad-code">{q.product_sku}</a></dd></>}
            </dl>
          </section>
        </div>
        <div class="wk-col">
          <section class="ad-card wk-box">
            <h2>Cập nhật xử lý</h2>
            <StatusForm action={`${KINDS.quote.base}/${q.id}`} list={list} cur={q.status} kind="quote" />
          </section>
          <section class="ad-card wk-box">
            <h2><IconClock size={18} /> Lịch sử</h2>
            <Timeline list={list} logs={logs.results} created={q.created_at} createdText="Khách gửi yêu cầu báo giá trên website" />
          </section>
        </div>
      </div>
      <script src="/admin-work.js" defer></script>
    </AdminLayout>,
  )
})
work.post('/bao-gia/:id{[0-9]+}', (c) => postDetail(c, 'quote'))

