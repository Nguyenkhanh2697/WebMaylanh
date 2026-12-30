# maylanhoto.vn – ghi chú cho Claude

Website phụ tùng điều hoà ô tô cho **Công ty TNHH PTTM DQT** (GĐ Đặng Quốc Toàn). Bên làm web: Hộ kinh doanh Thời trang Déla (Nguyễn Hoàng Khánh). Đầu mối phía khách trong nhóm Zalo "Website DQT": chị Trang Nguyen, anh Nguyễn Trọng Định.

Trả lời và viết giao diện bằng tiếng Việt có dấu, câu ngắn, dễ hiểu với chủ cửa hàng.

## Hợp đồng (đã ký, không tự đổi số)

- Hợp đồng số 01/2026/HĐDV-DÉLA. Tổng 82.280.000 đ đã gồm thuế = website 79.280.000 đ (Phụ lục 01) + tìm theo số khung 3.000.000 đ (Phụ lục 04).
- Thanh toán 30/40/30: cọc 24.684.000 (đã nhận 11/11/2026) · lần 1 32.912.000 khi duyệt giao diện · lần 2 24.684.000 khi nghiệm thu.
- Phạm vi: thiết kế giao diện, giao diện khách hàng (tìm kiếm + bộ lọc theo xe), hệ thống + trang quản trị (nhập/xuất Excel báo lỗi từng dòng, ảnh tự nén, báo giá, bài viết), SEO + 301 link cũ, GA4/Search Console/Meta Pixel, triển khai Cloudflare, nhập sản phẩm lần đầu (~3.800), bán hàng online (giỏ hàng, COD, chuyển khoản VietQR, quản lý đơn), bàn giao mã nguồn, tìm theo số khung.
- Ngoài phạm vi (báo giá riêng nếu khách hỏi): cổng thanh toán VNPay/MoMo, kết nối GHN/GHTK, quản lý đại lý, tra VIN qua dịch vụ ngoài.
- Bảo hành 12 tháng từ ngày chạy chính thức.

## Tiến độ (tab Kế hoạch trong Google Sheet "Báo giá chi phí và kế hoạch thiết kế web")

Làm đúng lịch, không gửi khách sớm hơn ngày ghi.

| Ngày | Gửi khách |
|---|---|
| 17/11 | Sơ đồ trang, file mẫu nhập liệu |
| 20/11 | Thiết kế trang chủ (link chạy thử chỉ mở trang chủ) |
| 26/11 | Thiết kế các trang còn lại |
| 27/11 – 07/12 | Khách duyệt giao diện; thanh toán lần 1 dự kiến 08–10/12 |
| 04/12 | Mở tìm kiếm, danh mục, sản phẩm, bài viết, trang chính sách, báo giá, quản trị |
| 07/12 | Nhập thử 100 sản phẩm |
| 11/12 | Mở giỏ hàng, đặt hàng |
| 14/12 | Bảng link cũ – link mới (301) để duyệt |
| 16/12 | Hạn khách gửi đủ dữ liệu (25 ngày làm việc) |
| 17/12 | Mở tìm theo số khung |
| 24/12 | Bản nghiệm thu |
| 05–07/01/2027 | Chạy chính thức; thanh toán lần 2 dự kiến 05–11/01 |

Biến `HIDE` trong `wrangler.jsonc` điều khiển phần nào được mở (xem README). Đến ngày nào thì bỏ mục đó khỏi `HIDE` rồi deploy; chạy chính thức để `"HIDE": ""`. Ngày hiện trên trang "đang hoàn thiện" nằm ở `OPEN_DATE` trong `src/lib/flags.ts`, đổi lịch thì sửa cả hai chỗ.

## Quy tắc dữ liệu

- Excel mẫu 3 sheet: **Sản phẩm**, **Xe phù hợp**, **Mã khung**. Mỗi dòng Sản phẩm = 1 mã riêng; các dòng **cùng Tên sản phẩm** gộp 1 trang, khách chọn loại theo Kiểu / Kích cỡ – Thương hiệu – Xuất xứ – Điện áp (cột Kiểu / Kích cỡ thêm 03/12, cột `style`, migration 0005; vd. phin lỗ xuôi/ngược, dàn lạnh 4 cỡ).
- Xe phù hợp nhập theo Mã nhóm xe; đời xe theo khoảng (chọn 2014 ra hàng lắp 2012–2017).
- Giá trống = "Liên hệ", không đặt online. Giá đơn hàng luôn lấy lại từ cơ sở dữ liệu.
- Số khung: WMI 3 ký tự, VDS 6 ký tự (hoặc 5 + `*`), năm ở ký tự 10; số khung ngắn tra theo phần đầu khớp dài nhất (`src/lib/vin.ts`).

## Giao diện

- Màu xanh lá đậm / xanh bạc hà theo mẫu chị Trang duyệt. Menu: Trang chủ, Sản phẩm, Tìm theo xe, Kiến thức hữu ích, Hỗ trợ. Đã bỏ Tin tức, Đại lý; Giới thiệu không nằm trong menu mà ở cột chân trang (bản chốt 27/11, trang `/gioi-thieu`, ẩn theo mục `pages`).
- Logo: `public/logo.svg` (đầy đủ), `public/logo-mark.svg` (chỉ chữ DQT) – bản vẽ lại từ ảnh chụp, thay khi khách gửi file gốc. `logo-mark.svg` dùng mask tạo khe trống thật giữa D / vòng Q / mũi tên / T (13/12), để bản đổi trắng trên ảnh trang chủ điện thoại không bị dính khối.
- Banner: máy tính 1920×600, điện thoại 800×800, ảnh không chèn chữ.

## Góp ý của cửa hàng đã làm

- 21/11: máy tính 1 banner cố định (không chuyển cảnh); điện thoại 3 slide theo câu chữ cửa hàng; bỏ khoảng giá ở danh sách; dải sản phẩm (21/11: 4 SP/trang, không tự chạy; 15/12 theo ý anh Khánh: máy tính 8 SP/trang = 4 cột x 2 hàng, điện thoại 2x2, tự chuyển mỗi 5 giây, dừng khi rê chuột / chạm); nút giỏ hàng tròn cạnh giá (khi `cart` còn ẩn thì báo "mở ngày 11/12"); trang quản trị **Sắp xếp trang chủ** (`/admin/sap-xep`, cột `home_order`, migration 0003). Ảnh banner: cửa hàng gửi 26/11, đã thay (`public/banners/banner-pc.jpg`, `banner-m.jpg`).
- 24/11 (việc 7): giao diện các trang con cùng phong cách trang chủ: `PageHead` (breadcrumb) ở mọi trang con; trang sản phẩm mới (ô số lượng − +, nút Gọi/Zalo, cam kết, sản phẩm cùng danh mục); giỏ hàng theo mẫu khách 21/11 (Thông tin liên hệ + Địa chỉ giao hàng 34 tỉnh | Đơn hàng của bạn); trang gửi thành công; tra số khung dạng thẻ; bài viết có cột bài khác; Hỗ trợ có menu chính sách; trang quản trị nền xanh. Biến `CHECKOUT_MODE` = `quote` (gửi yêu cầu báo giá, không thanh toán) hoặc `pay` (COD/QR) – khách đang muốn bỏ thanh toán, chờ phụ lục điều chỉnh giá.
- 26/11 (góp ý file thiết kế các trang): giỏ hàng bỏ Email và Tỉnh/Thành, Địa chỉ + Ghi chú gộp vào Thông tin liên hệ; chọn loại tách 3 nhóm Nhà sản xuất · Xuất xứ · Điện áp (nhóm không có dữ liệu thì ẩn, tổ hợp không có hàng thì nút mờ, bấm vào chuyển sang loại gần nhất); không có nút "Mua ngay", "Thêm vào giỏ" là nút chính.
- 26/11: báo lỗi form dưới từng ô + viền đỏ, màn hình chờ hình quạt dàn nóng (`public/forms.js`, nạp ở cả trang khách và quản trị; form đặt chữ chờ bằng `data-loader`, tắt bằng `data-loader="off"`). Số khung ngắn vẫn hợp lệ (≥ 6 ký tự).
- 26/11: trang quản trị kiểu bảng điều khiển (`src/views/admin-layout.tsx` menu trái + thanh trên, `src/views/admin-dashboard.tsx` Tổng quan: 4 ô số liệu, Hoạt động 7 ngày, Tình trạng hàng, Dữ liệu tra cứu, biểu đồ 7 ngày, yêu cầu mới nhất, chuẩn bị dữ liệu). Menu có số việc chưa xử lý; bộ lọc sản phẩm `?loc=het-hang|lien-he|chua-anh|chua-xe`; đơn hàng chế độ quote hiện "Chờ gọi lại / Đã chốt đơn" (giá trị lưu trong DB giữ nguyên).
- 26/11: theo dõi xử lý đơn hàng / báo giá (`src/routes/admin-work.tsx`, `src/lib/workflow.ts`, `public/admin-work.js`, migration 0004): tab trạng thái có số đếm + tab "Chờ quá lâu" (chờ > 2 giờ), tìm kiếm, lọc ngày, đổi trạng thái ngay trên dòng (lưu không tải lại trang), chọn nhiều dòng đổi cùng lúc, xuất CSV mở bằng Excel, trang chi tiết `/admin/don-hang/:id`, `/admin/bao-gia/:id` (thanh tiến trình, ghi chú nội bộ + mẫu ghi chú nhanh, lịch sử trong bảng `activity_log`, in đơn). Đơn thêm bước "Đang giao"; báo giá 5 bước Mới/Đang tư vấn/Đã báo giá/Đã chốt/Không chốt (cột `handled` tự cập nhật = 1 từ Đã báo giá trở đi). Badge menu và ô "Đang chờ gọi lại" đếm báo giá `status = 'Mới'`.
- 30/11: theo ý anh Khánh, **mở sớm tìm kiếm + trang sản phẩm** (bỏ `search,catalog` khỏi HIDE link khách) để khách test với dữ liệu thật. Cơ sở dữ liệu thật đã thay 21 sản phẩm mẫu bằng 46 sản phẩm + 45 dòng xe từ file "Bản sao Mẫu nhập Web.xlsx" (21 dòng thiếu danh mục chờ khách sửa; dòng 3–6 trùng tên/loại cần đổi tên). Các phần khác vẫn mở theo lịch.
- 07/12: mở theo lịch mốc 04/12: bài viết, trang chính sách, báo giá , quản trị (`HIDE` = `cart,vin`). Trước khi mở quản trị đã tạo 2 tài khoản trên cơ sở dữ liệu thật (ducdieu@maylanhoto.com.vn và `maylanhoto.vn` – đổi từ admin@maylanhoto.com.vn ngày 13/12) để `/admin/cai-dat` tự khoá. Đăng nhập không phân biệt hoa thường. Trang **Tài khoản** (`/admin/tai-khoan`, `src/routes/admin-accounts.tsx`): phân quyền theo cột `admins.role` (migration 0006, `src/lib/roles.ts`): **Quản lý** (toàn quyền, thêm/xoá/đổi quyền tài khoản; maylanhoto.vn là Quản lý), **Nhân viên** (trừ tài khoản), **Bán hàng** (chỉ Tổng quan, Đơn hàng, Báo giá). Chọn quyền khi tạo, đổi quyền ngay trên danh sách; không tự đổi quyền / tự xoá mình (không tự xoá mình; tài khoản bị xoá thì phiên cũ hết hiệu lực). Dữ liệu giả [TEST] (20 đơn TEST01–20, 20 báo giá) đã nạp lên web thật bằng `seed/test-data.sql`, xoá bằng `seed/test-data-clean.sql` trước khi chạy chính thức.
- 07/12 (tiếp): gộp Nhập Excel + Tải ảnh thành 1 mục **Nhập dữ liệu** (`/admin/nhap-du-lieu`, 2 bước; bước 1 bấm **Nhập từ Google Sheet** đọc thẳng Sheet theo link (`SHEET_URL` trong `wrangler.jsonc`, máy chủ tải qua `/admin/api/sheet`, Sheet phải để "ai có link cũng xem được"), vẫn chọn file .xlsx được; nhập chỉ thêm/cập nhật, không xoá sản phẩm đã bỏ khỏi Sheet; link cũ `/admin/nhap-excel`, `/admin/anh` chuyển 301 về đây). Xuất đơn hàng / báo giá đổi từ CSV sang `.xlsx` thật (`src/lib/xlsx.ts`, tự đóng gói zip): cột có độ rộng, chữ xuống dòng, tiêu đề xanh cố định, kẻ ô, lọc cột, chiều cao dòng tính sẵn. Thông báo quản trị dạng thẻ có icon, thông báo thành công tự tắt sau 3 giây (`public/forms.js`).
- 07/12: trang **Bài viết** trong quản trị (`/admin/bai-viet`, `src/routes/admin-posts.tsx`, `public/admin-post.js`): danh sách, viết mới, sửa, ẩn/hiện, xoá; chủ đề, tóm tắt, đường dẫn tự theo tiêu đề, ảnh bìa (cần R2). Nội dung dùng ký hiệu đơn giản `## / ### / - / **đậm** / [chữ](link) / ![mô tả](ảnh)`, thanh công cụ chèn sẵn, tab Xem trước; dựng HTML ở `src/lib/post-body.ts` (mã hoá chữ trước, chỉ nhận link http(s) hoặc /). Bỏ qua các slug `trang-...` (trang chính sách). Quyền Bán hàng không vào được.
- 07/12 bảo mật (`src/lib/security.ts`, `src/lib/session.ts`, migration 0007 bảng `rate_limits`): đăng nhập sai 5 lần/tài khoản hoặc 20 lần/IP trong 15 phút thì khoá 15 phút; phiên = tên|thời điểm|16 ký tự mã băm mật khẩu, hết hạn 7 ngày phía máy chủ, đổi mật khẩu thì máy khác bị đăng xuất; POST vào `/admin/*`, `/api/*` từ trang khác bị chặn (403); CSP + Permissions-Policy, quản trị `Cache-Control: no-store`; báo giá tối đa 8 lần, đặt hàng 10 lần / 10 phút / IP, giới hạn độ dài ô, ô bẫy bot `website`; mã đơn ngẫu nhiên `DH` + 8 ký tự; trang đơn che số điện thoại. **Gắn GA4/Pixel hoặc dịch vụ ngoài mới thì thêm tên miền vào `CSP`.**
- 07/12: kéo thả file ở quản trị (`public/forms.js`, ô `.imp-drop`): thả nhiều ảnh hoặc cả thư mục (đọc cả thư mục con), nút "Chọn cả thư mục ảnh", ảnh thu nhỏ (tối đa 48), lọc sai loại file, thả trượt ra ngoài không mở file; tải 4 ảnh song song, không giới hạn số ảnh (mỗi ảnh ≤ 5MB sau nén). Bài viết: kéo ảnh vào khung soạn để chèn, kéo vào khung ảnh bìa.
- 10/12: theo ý anh Khánh **mở giỏ hàng sớm 1 ngày** (`HIDE` = `vin`). Cả 183 sản phẩm chưa có giá nên chế độ `quote` cho phép thêm món chưa có giá vào giỏ (thẻ SP, trang SP, API); dòng đơn lưu giá 0, hiện "Chờ báo giá" (`lineVnd` trong `src/lib/text.ts`); `body.mode-quote` báo cho `app.js`. Chế độ `pay` vẫn chặn món chưa có giá.
- 11/12: khách **chưa muốn trỏ tên miền maylanhoto.vn** sang web mới cho tới khi test ổn hẳn. Mọi tên miền khác `SITE_URL` (workers.dev, link test, máy) luôn `X-Robots-Tag: noindex` và robots.txt `Disallow: /` (`isMainHost` trong `src/lib/flags.ts`), kể cả khi `HIDE` rỗng.
- 13/12 (góp ý nhóm Zalo): điện thoại đầu trang chỉ hiện chữ DQT (≤720px ẩn chữ MAYLANHOTO.VN, trước đè lên kính lúp); banner điện thoại slide 1: "DQT" to, "PHỤ TÙNG ĐIỀU HÒA Ô TÔ" luôn 1 dòng, tự co theo màn hình (class `is-brand`); đổi "Đời xe" → "Năm sản xuất" ở bộ lọc, thẻ SP, bảng xe lắp được (cột Excel giữ nguyên); mạng xã hội chân trang theo `FACEBOOK_URL`, `YOUTUBE_URL`, `TIKTOK_URL` trong `wrangler.jsonc` (chưa có link thì biểu tượng vẫn hiện nhưng bấm không đi đâu, chờ cửa hàng gửi link).
- 13/12: **bỏ hết chữ "chính hãng"** trên web (tiêu đề, mô tả SEO, chân trang, banner "Chất lượng đảm bảo", dải cam kết "Đúng mã, đúng xe / Tư vấn kỹ trước khi giao", trang SP "Đúng mã, đúng thông số"). Không viết lại chữ này. Nhập Excel nhận cả cột "Mã OEM" và tên cũ "Mã OEM (chính hãng)".
- 13/12: bộ lọc "Tìm phụ tùng theo xe": Hãng xe, Tên xe bắt buộc (dấu * đỏ; Năm sản xuất bỏ bắt buộc 28/12); nút "Xem phụ tùng" mờ (`aria-disabled`) tới khi chọn đủ, bấm khi thiếu thì ô thiếu viền đỏ + rung (`data-vf-submit` trong `public/app.js`). Động cơ, Danh mục không bắt buộc; ô tìm theo tên/mã và "Chọn nhanh" không bị chặn.
- 13/12: slide 1 điện thoại thành khối thương hiệu: "DQT" Inter 700 lớn (tối đa 80px), "Phụ tùng điều hòa ô tô" và câu phụ luôn 1 dòng, cỡ chữ tự co theo bề ngang máy (class `is-brand`, `is-brand-sub`).
- 13/12: các ý ở banner (Tìm chính xác phụ tùng, Hàng chính hãng & OEM, Giao hàng toàn quốc, Mát sâu…) bỏ dấu tích, mỗi ý 1 icon riêng (tìm / khiên / xe tải / bông tuyết) trong ô tròn mờ (`pointIcon` trong `src/routes/public.tsx`).
- 13/12: **font toàn web đổi sang Inter** (Google Fonts, có tiếng Việt; trang khách + quản trị), bỏ Be Vietnam Pro và Barlow Condensed, chữ đậm tối đa 700, tiêu đề khoảng cách chữ -0.022em; mã sản phẩm dùng Inter số đều (VIN vẫn chữ đều ô).
- 13/12: chữ banner đổi từ Barlow Condensed in hoa sang Be Vietnam Pro chữ thường (dòng 2 các slide viết thường: "Phụ tùng điều hòa ô tô", "Cách tìm mã nào?"...), "DQT" slide 1 nhỏ lại 42px.
- 13/12: đầu trang điện thoại 5 cột đều (Menu · Tìm | Logo giữa | Gọi · Giỏ), nút trong suốt cùng kiểu, số giỏ hàng chấm đỏ nhỏ (ẩn khi 0). Sang trang tìm kiếm / danh mục / sản phẩm hiện khung xương toàn trang sau 0,25 giây (`pageSkeleton` trong `public/app.js`); form tìm kiếm bên khách không còn màn hình chờ quạt.
- 13/12: ô hỗ trợ trang chủ bỏ icon ô tô trên khối xanh, thay bằng tai nghe trên nền tròn trắng + chấm xanh "đang trực", thêm số hotline dưới nút Zalo (điện thoại ẩn số, giữ nút Zalo).
- 13/12: thay toàn bộ icon tự vẽ bằng bộ **Lucide** (ISC, nét 1.75) và logo Facebook/YouTube/TikTok gốc từ **Simple Icons** (CC0) trong `src/views/icons.tsx`; 5 ô danh mục dùng ảnh 1 sản phẩm nền trắng (`public/cats/`, map `CAT_PHOTOS` trong `src/routes/public.tsx`, ảnh nằm gọn giữa khung, không cắt tràn; danh mục không có ảnh tự dùng icon; logo chìm DQT phủ bằng CSS `.cat-ph::after` thành 1 dải chữ DQT lặp lại chạy ngang giữa ảnh (`public/wm-band.svg` = logo-mark có lề 2 bên, lặp kiểu `space` để chỉ hiện chữ trọn vẹn, mờ 20%, điện thoại 24%; đổi 13/12 theo góp ý)); bỏ nền tròn gradient (ô icon phẳng #f2f6f3), bỏ chấm tròn ở dải cam kết, dấu ✓ banner thành icon.
- 13/12: trang quản trị **Thông tin cửa hàng** (`/admin/thong-tin`, `src/routes/admin-settings.tsx`, `src/lib/settings.ts`, migration 0008 bảng `settings`): sửa Hotline, Zalo (nhận số, mã OA hoặc link zalo.me), Email, Địa chỉ, link Facebook / YouTube / TikTok (kiểm tra đúng tên miền), nút Mở thử. Giá trị trong bảng đè lên `vars` ở `wrangler.jsonc` qua middleware ở `src/index.tsx` (`c.env` mới), nhớ tạm 30 giây; bảng trống thì dùng `wrangler.jsonc`. Quyền Bán hàng không vào được.
- 13/12 (góp ý Zalo, thay 2 ý cũ cùng ngày): đầu trang điện thoại **có lại chữ MAYLANHOTO.VN** cạnh logo: Menu | logo + MAYLANHOTO.VN (trái) | Tìm · Gọi · Giỏ (phải); chữ tự co theo bề ngang (12–19px), cách kính lúp ≥ 14px từ 340px trở lên, ≤ 330px ẩn chữ. Chữ "DQT" slide 1 banner điện thoại nhỏ lại (tối đa 26px, giãn chữ 0.06em) vì khách chê to; "Phụ tùng điều hòa ô tô" là dòng chính.
- 21/12: **mở tìm theo số khung** (`HIDE` = rỗng cả link khách và link test; trễ so với lịch 17/12). Kết quả lọc theo xăng / dầu lấy từ chữ trong cột động cơ của mã khung; nhận ra xe mà chưa có hàng thì báo gửi số khung.
- 15/12: thẻ sản phẩm có ảnh vuông trên cùng (`ProductCard`, ảnh đầu tiên của sản phẩm, chưa có ảnh thì `/no-image.svg`), khung xương có ô ảnh.
- 28/12 (mẫu khách gửi, kiểu AUTOCOOL): trang **Sản phẩm** `/tim-kiem` 2 cột: bộ lọc trái (`src/views/shop-filter.tsx`, JS ở cuối `public/app.js`, `#shop-filter`), sản phẩm 3 cột phải (≤1024px xếp chồng, ≤720px 2 cột), ảnh thẻ 4:3, ô tìm tên/mã nằm ở dải tiêu đề. Bộ lọc: Danh mục 1 ô chọn trên cùng; Hãng xe, Tên xe là ô tích có số lượng, tiêu đề + ô tìm cùng hàng, hiện 2 mục rồi "Xem thêm", tích nhiều được (`?make=A&make=B`, `makes/models/categories` trong `searchProducts`, tối đa 30 giá trị), Tên xe và Động cơ đi theo hãng đã tích; Năm sản xuất, Động cơ ô chọn; nút Áp dụng, Đặt lại. Không bắt buộc ô nào, không có tab số khung, không lọc giá. Khung tìm trang chủ (`SearchPanel`) giữ nguyên.
- 28/12: tài khoản **Quản lý** có nút **Đặt lại mật khẩu** cho tài khoản khác (`POST /admin/tai-khoan/dat-lai`): tạo mật khẩu `Dqt-xxxx-xxxx-xxxx` hiện 1 lần, thu hồi mọi phiên (`token_ver`), gỡ khoá đăng nhập của tài khoản đó; không tự đặt lại cho mình. Không làm "quên mật khẩu" qua email.
- 13/12: slide 1 banner điện thoại thay chữ "DQT" gõ bằng font bằng **logo DQT thật** bản sáng `public/logo-mark-light.svg` (D, T, đuôi Q trắng · vòng Q bạc · mũi tên xanh bạc hà #8fd3a8), cao tối đa 40px (`.hero-brand-logo`). Sửa logo gốc thì sửa cả bản sáng.

## Triển khai

- Cloudflare Workers + Hono (JSX) + D1 + R2 (kho ảnh `maylanhoto-images`, binding `IMAGES`, bật 07/12 cho cả link khách và link test; code vẫn chạy được khi thiếu `IMAGES`).
- Node ≥ 22 (`.nvmrc`). Không commit `.dev.vars`.
- Link test nội bộ: `npm run deploy:test` → maylanhoto-web-test.nguyenkhanh2697.workers.dev (env `test` trong `wrangler.jsonc`, chung database). Đang ẩn theo lịch như link khách; muốn mở hết thì đổi HIDE env test thành "none". Chạy máy (`npm run dev`) luôn mở hết nhờ `.dev.vars`.
- Lệnh: `npm run dev`, `npm run typecheck`, `npm run deploy`, `npm run db:migrate:remote`, `npm run db:seed:remote`.

## Việc còn lại

Xuất Excel trong quản trị · tải file số khung trong quản trị · logo mờ trên ảnh · nhập bảng 301 · gắn GA4/Search Console/Pixel · kiểm thử 20.000 sản phẩm · thông tin tài khoản nhận tiền QR thật
- 08/12: rà soát bảo mật. CSP bỏ `'unsafe-inline'` cho script: không viết `<script>` hay `onclick=` trực tiếp trong HTML, mã JS để trong `public/*.js` (đã tách `zoom-lock.js`, `reveal.js`; nút tự gửi / hỏi xác nhận dùng `data-autosubmit`, `data-confirm` trong `forms.js`). Gắn GA4 / Meta Pixel phải tải bằng file .js. Đăng xuất là POST và thu hồi mọi phiên của tài khoản (cột `admins.token_ver`, migration 0009, **chạy `npm run db:migrate:remote` trước hoặc cùng lúc deploy**). Khoá đăng nhập theo cặp tài khoản + IP (5 lần), theo tài khoản (30 lần), theo IP (20 lần). Ảnh tải lên được kiểm tra byte đầu file (WebP/PNG/JPEG). JSON-LD mã hoá `< > &`. 14/12: SheetJS tải về `public/vendor/xlsx-0.20.3.full.min.js` (trang Nhập dữ liệu), CSP không còn `cdn.sheetjs.com`.
- 08/12: bộ test tự động (`npm test`, cần Node 22: `nvm use`; `npm test -- unit` hoặc `npm test -- routes` để chạy một nhóm). Không cài thêm thư viện: `scripts/test.mjs` gom `tests/**/*.test.ts` bằng esbuild (có sẵn trong node_modules) rồi chạy bằng `node --test`. Database giả là SQLite thật qua `node:sqlite` (có FTS5), chạy đủ `migrations/*.sql` cho mỗi test (`tests/helpers/d1.ts`); `tests/helpers/app.ts` gọi thẳng `app.request()` và có sẵn `setup()`, `loggedIn(role)`. `tests/unit/` = hàm thuần + bảo mật + tìm kiếm + nhập liệu; `tests/routes/` = trang khách, API, đăng nhập, phân quyền, đơn hàng, bài viết, ảnh. Thêm migration mới thì test tự chạy theo. Test đã bắt được 3 lỗi 500 (`?loc=__proto__`, `?tg=__proto__`, `/trang/__proto__`, do tra bảng bằng khoá lấy từ URL) và lỗi `decodeYear('')`; đã sửa.
