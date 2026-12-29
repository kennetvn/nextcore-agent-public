const $ = (id) => document.getElementById(id);
const TEN = { KHACH: 'Bạn', AGENT: 'Agent', NGUOI: 'Nhân viên' };
let token = sessionStorage.getItem('token'); let sau = 0;

async function goi(duong, o = {}) {
  const r = await fetch(duong, { ...o, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const b = await r.json();
  if (!r.ok) throw Object.assign(new Error(b.loi), { status: r.status });
  return b;
}
async function moPhien() { token = null; ({ token } = await goi('/api/chat/phien', { method: 'POST' })); sessionStorage.setItem('token', token); sau = 0; $('tin').replaceChildren(); }

async function nghe() {
  for (;;) {
    try {
      const { tin } = await goi(`/api/chat/tin?sau=${sau}&cho=20`);
      for (const t of tin) { const li = document.createElement('li'); li.style.whiteSpace = 'pre-wrap'; li.textContent = `${TEN[t.nguon]}: ${t.chu}`; $('tin').append(li); sau = t.id; }
      $('bao').textContent = '';
    } catch (e) {
      if (e.status === 401) { await moPhien(); continue; }
      $('bao').textContent = 'Mất kết nối, đang thử lại'; await new Promise((ok) => { setTimeout(ok, 2000); });
    }
  }
}

$('gui').addEventListener('submit', async (e) => {
  e.preventDefault(); const chu = $('chu').value.trim(); if (!chu) return;
  try { await goi('/api/chat/tin', { method: 'POST', body: JSON.stringify({ chu, ma: crypto.randomUUID() }) }); $('chu').value = ''; } catch (x) { $('bao').textContent = x.status === 429 ? 'Gửi nhanh quá, đợi một chút rồi gửi lại' : 'Chưa gửi được, thử lại'; }
});
if (!token) await moPhien();
nghe();
