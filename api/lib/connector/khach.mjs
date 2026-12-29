// Phía gọi của giao thức Connector v1: ký mọi lời gọi trừ /pair.
//   gui({ method, path, headers, body }) → { status, headers, json }
import { randomBytes } from 'node:crypto';
import { GOC, ky } from './giao-thuc.mjs';

export function taoKhach({ gui, khoaRieng = null, deviceId = null, now = Date.now, goc = GOC }) {
  const may = { khoaRieng, deviceId };

  /** `doi` sửa lời gọi đã ký trước khi gửi (bộ kiểm dùng để dựng lời gọi sai). */
  async function goi(method, duong, than = null, { ts = null, nonce = null, body = null, headers = {}, doi = null } = {}) {
    const path = `${goc}${duong}`;
    const chuThan = body ?? (than == null ? '' : JSON.stringify(than));
    const luc = ts ?? new Date(now()).toISOString();
    const so = nonce ?? randomBytes(18).toString('base64url');
    const loi = {
      method, path, body: chuThan,
      headers: {
        ...(chuThan.length ? { 'content-type': 'application/json' } : {}),
        'x-nc-device': may.deviceId ?? '', 'x-nc-ts': luc, 'x-nc-nonce': so,
        'x-nc-signature': may.khoaRieng ? ky(may.khoaRieng, { method, path, ts: luc, nonce: so, body: chuThan }) : '', ...headers,
      },
    };
    return gui(doi ? doi(loi) : loi);
  }

  return {
    may, goi,
    ghep: (than) => gui({ method: 'POST', path: `${goc}/pair`, headers: { 'content-type': 'application/json' }, body: JSON.stringify(than) }),
    chao: (than, o) => goi('POST', '/hello', than, o),
    xinQuyen: (accountId, o) => goi('POST', `/accounts/${accountId}/lease`, {}, o),
    guiSuKien: (events, o) => goi('POST', '/events', { events }, o),
    layViec: (wait = 0, o) => goi('GET', `/commands?wait=${wait}`, null, o),
    baoKetQua: (acks, o) => goi('POST', '/commands/ack', { acks }, o),
    baoKetQuaLlm: (kq, o) => goi('POST', '/llm/result', kq, o),
    guiTep: (bytes, contentType, o) => goi('POST', '/media', null, { ...o, body: bytes, headers: { 'content-type': contentType, ...o?.headers } }),
  };
}
