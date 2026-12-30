import type { FC } from 'hono/jsx'
import { IconRefresh, IconSearch } from './icons'

// Bộ lọc cột trái trang Sản phẩm theo mẫu khách 28/12: Danh mục trên cùng (1 ô chọn), Hãng xe / Tên xe dạng ô tích có số lượng,
// ô tìm nhanh trong danh sách, "Xem thêm"; Năm sản xuất, Động cơ dạng ô chọn; bấm "Áp dụng" mới lọc.
// Phần chạy trên trình duyệt (tìm trong danh sách, xem thêm, lọc tên xe theo hãng) nằm ở public/app.js (data-sf).

export type FacetItem = { value: string; n: number; make?: string }
export type ShopFacets = {
  categories: FacetItem[]
  makes: FacetItem[]
  models: FacetItem[]
  engines: { value: string; cars: string }[] // cars = "Hãng|Tên xe;Hãng|Tên xe"
}
export type ShopSel = { q?: string; categories: string[]; makes: string[]; models: string[]; year?: string; engine?: string; price?: string }

// Góp ý 28/12: chỉ hiện 2 mục, còn lại nằm trong "Xem thêm"; tiêu đề và ô tìm cùng 1 hàng
const SHOW = 2

const Group: FC<{ title: string; name: string; items: FacetItem[]; checked: string[]; search?: string }> = ({ title, name, items, checked, search }) => (
  <div class="sf-sec" data-sf-group={name}>
    <div class="sf-title">
      <h3>{title}</h3>
      {search && items.length > SHOW && (
        <label class="sf-find">
          <input type="search" placeholder={search} aria-label={search} data-sf-find autocomplete="off" />
          <IconSearch size={15} />
        </label>
      )}
    </div>
    {items.length ? (
      <ul class="sf-list">
        {items.map((it, i) => (
          <li class={i >= SHOW && !checked.includes(it.value) ? 'is-extra' : undefined} data-make={it.make}>
            <label>
              <input type="checkbox" name={name} value={it.value} checked={checked.includes(it.value)} />
              <span>{it.value}</span> <em>({it.n})</em>
            </label>
          </li>
        ))}
      </ul>
    ) : <p class="sf-none">Chưa có dữ liệu</p>}
    {items.length > SHOW && <button type="button" class="sf-more" data-sf-more>Xem thêm</button>}
  </div>
)

export const ShopFilter: FC<{ facets: ShopFacets; sel: ShopSel }> = ({ facets, sel }) => {
  const thisYear = new Date().getFullYear()
  const years: number[] = []
  for (let y = thisYear + 1; y >= 1995; y--) years.push(y)
  return (
    <form action="/tim-kiem" method="get" class="sf" id="shop-filter" data-loader="off">
      <div class="sf-head">
        <h2>Bộ lọc sản phẩm</h2>
        <a href="/tim-kiem" class="sf-reset"><IconRefresh size={13} /> Đặt lại</a>
      </div>
      {sel.q && <input type="hidden" name="q" value={sel.q} />}
      {sel.price && <input type="hidden" name="price" value={sel.price} />}
      {/* Danh mục: 1 ô chọn, không xổ danh sách (góp ý 28/12) */}
      <div class="sf-sec">
        <h3>Danh mục</h3>
        <select name="category" aria-label="Danh mục">
          <option value="">Tất cả danh mục</option>
          {facets.categories.map((c) => <option value={c.value} selected={sel.categories[0] === c.value}>{c.value} ({c.n})</option>)}
        </select>
      </div>
      <Group title="Hãng xe" name="make" items={facets.makes} checked={sel.makes} search="Tìm hãng xe..." />
      <Group title="Tên xe" name="model" items={facets.models} checked={sel.models} search="Tìm tên xe..." />
      <div class="sf-sec">
        <h3>Năm sản xuất</h3>
        <select name="year" aria-label="Năm sản xuất">
          <option value="">Chọn năm sản xuất</option>
          {years.map((y) => <option value={String(y)} selected={sel.year === String(y)}>{y}</option>)}
        </select>
      </div>
      <div class="sf-sec">
        <h3>Động cơ</h3>
        <select name="engine" aria-label="Động cơ" data-sf-engine>
          <option value="">Chọn động cơ</option>
          {facets.engines.map((e) => <option value={e.value} data-cars={e.cars} selected={sel.engine === e.value}>{e.value}</option>)}
        </select>
      </div>
      <button class="btn-navy sf-apply" type="submit">Áp dụng</button>
    </form>
  )
}
