// Chặn phóng to trên điện thoại (dùng chung trang khách + quản trị), đặt ngay sau thẻ viewport trong <head>.
// - iOS Safari, trình duyệt trong Zalo/Facebook bỏ qua user-scalable=no.
// - touch-action: pan-x pan-y (không phải manipulation, vì manipulation vẫn cho chụm 2 ngón) đặt trên MỌI phần tử,
//   vì trình duyệt chỉ xét tới khung cuộn gần nhất: chỉ đặt ở <html> thì dải trượt ngang vẫn zoom được.
// - JS chạy ngay (không defer), bắt ở window + capture: chặn gesture* của Safari và ngay khi ngón thứ 2 chạm.
// - Nếu vẫn lọt (vd. Chrome bật "buộc cho phép thu phóng") thì ép viewport về tỉ lệ 1.
const CSS = 'html,body,*{touch-action:pan-x pan-y}html{-webkit-text-size-adjust:100%;text-size-adjust:100%}'
const JS = `(function(){
var o={passive:false,capture:true};function stop(e){if(e.cancelable)e.preventDefault()}
['gesturestart','gesturechange','gestureend'].forEach(function(t){window.addEventListener(t,stop,o)});
function multi(e){if(e.touches&&e.touches.length>1)stop(e)}
window.addEventListener('touchstart',multi,o);window.addEventListener('touchmove',multi,o);
var vv=window.visualViewport,m,t;if(vv)vv.addEventListener('resize',function(){if(vv.scale<=1.01)return;clearTimeout(t);t=setTimeout(function(){m=m||document.querySelector('meta[name=viewport]');var c=m.content;m.content=c+', minimum-scale=1';setTimeout(function(){m.content=c},60)},150)});
})();`

export const ZoomLock = () => (
  <>
    <style dangerouslySetInnerHTML={{ __html: CSS }} />
    <script dangerouslySetInnerHTML={{ __html: JS }} />
  </>
)
