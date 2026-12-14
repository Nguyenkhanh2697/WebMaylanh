// Bật hiệu ứng hiện dần khi có JS; sau 3 giây hiện hết phòng khi app.js lỗi (tách khỏi HTML để CSP không cần 'unsafe-inline' cho script)
document.documentElement.classList.add('js')
setTimeout(function () { document.documentElement.classList.add('reveal-all') }, 3000)
