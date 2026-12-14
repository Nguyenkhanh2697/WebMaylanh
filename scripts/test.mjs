// Chạy toàn bộ test: gom từng file tests/**/*.test.ts bằng esbuild (có sẵn trong node_modules, không cài thêm gì) rồi chạy bằng
// trình chạy test có sẵn của Node (node --test). Cơ sở dữ liệu giả dùng node:sqlite nên cần Node 22 trở lên (xem .nvmrc).
//   npm test                 chạy hết
//   npm test -- unit         chỉ chạy file có "unit" trong đường dẫn
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const major = Number(process.versions.node.split('.')[0])
if (major < 22) {
  console.error(`Cần Node 22 trở lên để chạy test (đang là ${process.versions.node}). Chạy: nvm use`)
  process.exit(1)
}

const root = new URL('..', import.meta.url).pathname
const out = join(root, '.test-build')
const filter = process.argv.slice(2)

const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f)
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.test.ts') ? [p] : []
})
const files = walk(join(root, 'tests')).filter((f) => !filter.length || filter.some((x) => f.includes(x)))
if (!files.length) { console.error('Không có file test nào khớp.'); process.exit(1) }

rmSync(out, { recursive: true, force: true })
await build({
  entryPoints: files,
  outdir: out,
  outbase: join(root, 'tests'),
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['node:*'],
  sourcemap: 'inline',
  logLevel: 'warning',
  tsconfigRaw: { compilerOptions: { jsx: 'react-jsx', jsxImportSource: 'hono/jsx', target: 'ES2022' } },
})

const built = files.map((f) => join(out, relative(join(root, 'tests'), f).replace(/\.ts$/, '.mjs')))
const r = spawnSync(process.execPath, ['--no-warnings', '--enable-source-maps', '--test', '--test-reporter=spec', ...built], { stdio: 'inherit', cwd: root })
rmSync(out, { recursive: true, force: true })
process.exit(r.status ?? 1)
