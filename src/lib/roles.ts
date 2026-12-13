// Quyền tài khoản quản trị (07/12). Cột admins.role, migration 0006.
export type Role = 'manager' | 'staff' | 'sales'

export const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: 'manager', label: 'Quản lý', hint: 'Toàn quyền, thêm / xoá / đổi quyền tài khoản' },
  { value: 'staff', label: 'Nhân viên', hint: 'Làm mọi việc trừ quản lý tài khoản' },
  { value: 'sales', label: 'Bán hàng', hint: 'Chỉ xem Tổng quan, Đơn hàng, Yêu cầu báo giá' },
]
export const roleOf = (v: unknown): Role => (ROLES.some((r) => r.value === v) ? (v as Role) : 'staff')
export const roleLabel = (v: unknown) => ROLES.find((r) => r.value === roleOf(v))!.label

// Bán hàng không vào được các trang hàng hoá (sản phẩm, sắp xếp, nhập Excel, ảnh, thông tin cửa hàng) và API đi kèm
const SALES_BLOCK = ['/admin/san-pham', '/admin/sap-xep', '/admin/nhap-du-lieu', '/admin/nhap-excel', '/admin/anh', '/admin/bai-viet', '/admin/thong-tin', '/admin/api/post-preview', '/admin/api/import', '/admin/api/sheet', '/admin/api/reindex', '/admin/api/images']
export const canOpen = (role: Role, path: string) => role !== 'sales' || !SALES_BLOCK.some((p) => path === p || path.startsWith(p + '/'))
export const canSeeNav = (role: Role, href: string) => canOpen(role, href)
