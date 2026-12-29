// Gửi HTTP ra máy chủ. Lỗi mạng ném ra; trả lời không phải JSON (trang lỗi của proxy) thì json = {}.
const NOI_BO = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|host\.docker\.internal$)/;

export function docMayChu(v, { choHttp = false } = {}) {
  const u = new URL(v);
  if (u.protocol !== 'https:' && !(choHttp && u.protocol === 'http:' && NOI_BO.test(u.hostname))) throw new Error('MAY_CHU: địa chỉ máy chủ phải là https');
  if (u.pathname !== '/' || u.search || u.username) throw new Error('MAY_CHU: chỉ nhận dạng https://ten-mien');
  return u.origin;
}

export function taoMang({ mayChu, hanMs = 20_000 }) {
  return async ({ method, path, headers, body, signal, themMs = 0 }) => {
    const han = AbortSignal.timeout(hanMs + themMs);
    const r = await fetch(mayChu + path, { method, headers, body: method === 'GET' ? undefined : body, redirect: 'error', signal: signal ? AbortSignal.any([signal, han]) : han });
    const chu = await r.text(); let json = {};
    try { json = JSON.parse(chu) ?? {}; } catch { /* trang lỗi của proxy */ }
    return { status: r.status, headers: Object.fromEntries(r.headers), json };
  };
}
