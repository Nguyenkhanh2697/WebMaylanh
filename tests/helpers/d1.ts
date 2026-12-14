// Cơ sở dữ liệu giả cho test: bọc node:sqlite (SQLite thật, có FTS5) theo đúng giao diện D1 mà code đang dùng.
// Mỗi lần gọi createDb() ra một cơ sở dữ liệu trống đã chạy đủ migrations/*.sql, nên các test không ảnh hưởng nhau.
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS = join(process.cwd(), 'migrations')

type Row = Record<string, unknown>
const plain = (r: unknown): Row => ({ ...(r as Row) })

class Stmt {
  constructor(private db: DatabaseSync, readonly sql: string, private args: unknown[] = []) {}
  bind(...args: unknown[]) {
    // D1 báo lỗi khi bind undefined, giả lập đúng để bắt lỗi sớm
    if (args.some((a) => a === undefined)) throw new Error('D1_TYPE_ERROR: Type \'undefined\' not supported for value \'undefined\'')
    return new Stmt(this.db, this.sql, args)
  }
  async first<T = Row>(col?: string): Promise<T | null> {
    const r = this.db.prepare(this.sql).get(...(this.args as never[]))
    if (!r) return null
    return (col ? (r as Row)[col] : plain(r)) as T
  }
  async all<T = Row>() {
    const results = this.db.prepare(this.sql).all(...(this.args as never[])).map(plain) as T[]
    return { results, success: true, meta: { changes: 0, last_row_id: 0 } }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...(this.args as never[]))
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }
  }
  async raw() {
    return this.db.prepare(this.sql).all(...(this.args as never[])).map((r) => Object.values(r as Row))
  }
  // Dùng trong batch: câu lệnh có cột trả về thì lấy dòng, không thì chạy
  exec() {
    const st = this.db.prepare(this.sql)
    if (st.columns().length) return { results: st.all(...(this.args as never[])).map(plain), success: true, meta: { changes: 0, last_row_id: 0 } }
    const r = st.run(...(this.args as never[]))
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }
  }
}

export type TestDb = D1Database & { sqlite: DatabaseSync }

export function createDb(): TestDb {
  const sqlite = new DatabaseSync(':memory:')
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(join(MIGRATIONS, f), 'utf8'))
  }
  const db = {
    sqlite,
    prepare: (sql: string) => new Stmt(sqlite, sql),
    // D1 chạy cả batch trong một giao dịch: lỗi ở câu nào thì huỷ hết
    async batch(stmts: Stmt[]) {
      sqlite.exec('BEGIN')
      try {
        const out = stmts.map((s) => s.exec())
        sqlite.exec('COMMIT')
        return out
      } catch (e) {
        sqlite.exec('ROLLBACK')
        throw e
      }
    },
    async exec(sql: string) { sqlite.exec(sql); return { count: 1, duration: 0 } },
  }
  return db as unknown as TestDb
}

// ---------- Dữ liệu mẫu ----------
export async function addProduct(db: D1Database, p: Partial<Record<string, unknown>> & { sku: string; name: string }) {
  const row = { category: 'Dàn nóng', slug: '', vehicle_group: null, brand: null, origin: null, voltage: null, style: null, oem_codes: null, equiv_codes: null, price: null, status: 'Còn hàng', images: '[]', description: null, ...p }
  if (!row.slug) row.slug = String(row.name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const r = await db.prepare(
    'INSERT INTO products (sku,name,slug,category,vehicle_group,brand,origin,voltage,style,oem_codes,equiv_codes,price,status,images,description) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id',
  ).bind(row.sku, row.name, row.slug, row.category, row.vehicle_group, row.brand, row.origin, row.voltage, row.style, row.oem_codes, row.equiv_codes, row.price, row.status, row.images, row.description).first<{ id: number }>()
  if (p.home_order != null) await db.prepare('UPDATE products SET home_order = ? WHERE id = ?').bind(p.home_order, r!.id).run()
  return r!.id
}

export async function addFitment(db: D1Database, f: { group_key: string; make: string; model: string; year_from: number; year_to?: number | null; fuel?: string | null; engine?: string | null }) {
  await db.prepare('INSERT INTO fitments (group_key,make,model,year_from,year_to,fuel,engine) VALUES (?,?,?,?,?,?,?)')
    .bind(f.group_key, f.make, f.model, f.year_from, f.year_to ?? null, f.fuel ?? null, f.engine ?? null).run()
}
