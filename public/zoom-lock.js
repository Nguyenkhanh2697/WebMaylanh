// Chặn phóng to trên điện thoại. Xem giải thích ở src/views/zoom-lock.tsx. Nạp đồng bộ trong <head> để chạy ngay.
(function(){
var o={passive:false,capture:true};function stop(e){if(e.cancelable)e.preventDefault()}
['gesturestart','gesturechange','gestureend'].forEach(function(t){window.addEventListener(t,stop,o)});
function multi(e){if(e.touches&&e.touches.length>1)stop(e)}
window.addEventListener('touchstart',multi,o);window.addEventListener('touchmove',multi,o);
var vv=window.visualViewport,m,t;if(vv)vv.addEventListener('resize',function(){if(vv.scale<=1.01)return;clearTimeout(t);t=setTimeout(function(){m=m||document.querySelector('meta[name=viewport]');var c=m.content;m.content=c+', minimum-scale=1';setTimeout(function(){m.content=c},60)},150)});
})();
