// Chặn phóng to trên điện thoại (dùng chung trang khách + quản trị), đặt ngay sau thẻ viewport trong <head>.
// - iOS Safari, trình duyệt trong Zalo/Facebook bỏ qua user-scalable=no.
// - touch-action: pan-x pan-y (không phải manipulation, vì manipulation vẫn cho chụm 2 ngón) đặt trên MỌI phần tử,
//   vì trình duyệt chỉ xét tới khung cuộn gần nhất: chỉ đặt ở <html> thì dải trượt ngang vẫn zoom được.
// - JS (public/zoom-lock.js) chạy ngay (không defer), bắt ở window + capture: chặn gesture* của Safari và ngay khi ngón thứ 2 chạm.
// - Nếu vẫn lọt (vd. Chrome bật "buộc cho phép thu phóng") thì ép viewport về tỉ lệ 1.
// Script để ở file riêng thay vì nhúng trong HTML, để CSP không phải cho phép 'unsafe-inline' cho script.
const CSS = 'html,body,*{touch-action:pan-x pan-y}html{-webkit-text-size-adjust:100%;text-size-adjust:100%}'

export const ZoomLock = () => (
  <>
    <style dangerouslySetInnerHTML={{ __html: CSS }} />
    <script src="/zoom-lock.js"></script>
  </>
)
