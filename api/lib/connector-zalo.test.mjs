// Bộ nối Zalo cá nhân (connector/bo-noi-zalo/) với Zalo giả, gói bộ nối có chữ ký, và đường đi qua lõi thật.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as cho } from 'node:timers/promises';
import { LoiChuaGui, docTin, taoBoNoiZalo } from '../../connector/bo-noi-zalo/zalo.mjs';
import { dongGoi, moGoi, NHAN_BO_NOI } from '../../connector/may-khach/goi.mjs';
import { dsBoNoi, lenhBoNoi, moGoiBoNoi, napBoNoi, themBoNoi } from '../../connector/may-khach/bo-noi.mjs';
import { moSo } from '../../connector/lib/so-dia.mjs';
import { taoLoi } from '../../connector/lib/loi.mjs';
import { taoKhach } from './connector/khach.mjs';
import { taoKhoBoNho } from './connector/kho-bo-nho.mjs';
import { taoMayChu } from './connector/may-chu.mjs';
import { docMa, maNgoai, taoKhoaMay, vanTay } from './connector/giao-thuc.mjs';

const T = mkdtempSync(join(tmpdir(), 'nc-zalo-')); test.after(() => rmSync(T, { recursive: true, force: true, maxRetries: 10 }));
const QR = { QRCodeGenerated: 0, QRCodeExpired: 1, QRCodeScanned: 2, QRCodeDeclined: 3, GotLoginInfo: 4 }; const ThreadType = { User: 0, Group: 1 }; const CloseReason = { DuplicateConnection: 3000, KickConnection: 3003 };
const loiZalo = (m, code) => Object.assign(new Error(m), { name: 'ZcaApiError', code: code ?? null }); const loiMang = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENETUNREACH' } });
const HAN = { dangNhap: 200, choNoi: 60, luiGoc: 10, luiToiDa: 150, noiKhac: 120, tuChoiNghi: 5000, gianGui: 0, gianThem: 0, choGui: 300, hoSoCho: 50, keoTin: 5 };
const den = async (dk, ms = 2000) => { for (const het = Date.now() + ms; Date.now() < het; await cho(2)) if (dk()) return; assert.fail(`quá ${ms} ms: ${dk}`); };

/** Zalo giả: đủ các hàm bộ nối gọi, ghi lại mọi lần gọi, chỉnh được từng kiểu hỏng. */
function zaloGia({ uid = '900000001' } = {}) {
  const z = { uid, dangNhap: [], qr: [], gui: [], api: null, hongDangNhap: [], hongGui: null, choGui: 0, doiTruoc: false, cu: [], hoiHoSo: 0, soMa: 0, tuMo: true };
  const taoApi = (cred, cuaAi) => {
    const l = new EventEmitter(); const a = { listener: l, dong: false };
    l.start = () => { if (z.tuMo) setImmediate(() => { if (!a.dong) l.emit('connected'); }); }; l.stop = () => { a.dong = true; }; l.requestOldMessages = () => l.emit('old_messages', z.cu, ThreadType.User);
    Object.assign(a, {
      getOwnId: () => cuaAi, getContext: () => ({ imei: cred.imei, userAgent: cred.userAgent, language: 'vi', cookie: { toJSON: () => ({ cookies: cred.cookie }) } }),
      fetchAccountInfo: async () => ({ profile: { displayName: 'Shop Dã Quỳ', avatar: 'https://a.zdn.vn/s.jpg' } }),
      getUserInfo: async (ids) => { z.hoiHoSo += 1; return { changed_profiles: Object.fromEntries([ids].flat().map((i) => [`${i}_0`, { displayName: `Khách ${i}`, avatar: `https://a.zdn.vn/${i}.jpg` }])) }; },
      getStickersDetail: async (id) => [{ stickerWebpUrl: `https://z.zdn.vn/${id}.webp` }],
      async sendMessage(text, thread, loai) {
        assert.equal(loai, ThreadType.User); if (z.hongGui) throw z.hongGui();
        const id = `m${(z.soMa += 1)}`; z.gui.push({ text, thread, luc: Date.now() }); const doi = () => l.emit('message', { type: 0, threadId: thread, isSelf: true, data: { msgId: id, ts: String(Date.now()), content: text } });
        if (z.doiTruoc) doi(); if (z.choGui) await cho(z.choGui); if (!z.doiTruoc) setImmediate(doi);
        return { message: { msgId: id }, attachment: [] };
      },
    });
    z.api = a; return a;
  };
  z.Zalo = class {
    async login(cred) { z.dangNhap.push(cred); const h = z.hongDangNhap.shift(); if (h === 'treo') await cho(10_000, null, { ref: false }); if (h) throw h; return taoApi(cred, z.uid); }
    loginQR(_o, cb) {
      return new Promise((ok, loi) => {
        const lan = { cb, xong: (cuaAi = z.uid) => { cb({ type: QR.GotLoginInfo, data: {}, actions: null }); ok(taoApi({ imei: 'may-ao', userAgent: 'UA', cookie: [{ key: 'zpsid', value: 'BI-MAT-PHIEN', domain: 'zalo.me' }] }, cuaAi)); }, hong: loi };
        const abort = () => loi(loiZalo('Operation aborted')); const retry = () => { lan.lai = (lan.lai ?? 0) + 1; setImmediate(ma); }; lan.sk = (type, data = null) => cb({ type, data, actions: { retry, abort } });
        const ma = () => lan.sk(QR.QRCodeGenerated, { image: 'QU5I', code: 'c' }); z.qr.push(lan); setImmediate(ma);
      });
    }
  };
  /** Khách nhắn vào nick. */
  z.nhan = (id, content, { thread = '111111', msgType = 'webchat', type = 0, isSelf = false, ts = Date.now(), dName = 'Lan' } = {}) => z.api.listener.emit('message', { type, threadId: thread, isSelf, data: { msgId: id, ts: String(ts), content, msgType, dName } });
  return z;
}
function dung(z, { nho = null, han = {} } = {}) {
  const sk = []; const nhatKy = []; const kho = { v: nho, doc() { return this.v && structuredClone(this.v); }, ghi(v) { this.v = structuredClone(v); } };
  const p = taoBoNoiZalo({ Zalo: z.Zalo, QR, ThreadType, CloseReason, ngauNhien: () => 0, han: { ...HAN, ...han } })({ accountId: 'ca_1', kho, nhan: async (t) => { sk.push(t); }, log: (...x) => nhatKy.push(JSON.stringify(x)) });
  return { p, sk, kho, nhatKy, tt: () => sk.filter((x) => x.type === 'account.status').map((x) => x.data.status), qr: () => sk.filter((x) => x.type === 'login.qr').map((x) => x.data.state), tin: () => sk.filter((x) => /^message/.test(x.type)), gui: (text, thread = '111111') => p.lam('message.send', { thread_id: thread, text }) };
}
const PHIEN = { phien: { imei: 'may-ao', userAgent: 'UA', language: 'vi', cookie: [{ key: 'zpsid', value: 'BI-MAT-PHIEN', domain: 'zalo.me' }] }, uid: '900000001', tu: 1000 };
const noiSan = async (z, them) => { const d = dung(z, { nho: PHIEN, ...them }); await d.p.mo(); await den(() => d.tt().includes('ONLINE')); return d; };

test('đọc tin: chữ, ảnh, tệp, thoại, cuộc gọi, nhãn dán, loại lạ; tin không mã hoặc rỗng thì bỏ', () => {
  const t = (content, msgType, them = {}) => docTin({ type: 0, threadId: '1', data: { msgId: 'x', ts: '1700000000000', dName: ' Lan ', content, msgType, ...them } });
  assert.deepEqual(t('chào'), { id: 'x', thread: '1', tuMinh: false, ten: 'Lan', luc: 1700000000000, text: 'chào' });
  assert.deepEqual(t({ href: 'https://f.zdn.vn/a.jpg', title: '' }, 'chat.photo').attachments, [{ type: 'image', url: 'https://f.zdn.vn/a.jpg' }]); assert.equal(t({ href: 'https://f.zdn.vn/a.jpg' }, 'chat.photo').text, undefined);
  assert.deepEqual(t({ href: 'https://f.zdn.vn/b.pdf', title: 'Báo giá.pdf' }, 'share.file').attachments, [{ type: 'file', url: 'https://f.zdn.vn/b.pdf', name: 'Báo giá.pdf' }]);
  assert.equal(t({ href: 'http://f.zdn.vn/a.jpg' }, 'chat.photo').attachments, undefined); assert.match(t({ href: 'http://x' }, 'chat.voice').text, /Tin nhắn thoại/);
  assert.equal(t({ action: 'recommened.misscall', params: '{"calltype":1}' }, 'chat.recommended').text, 'Cuộc gọi video nhỡ'); assert.equal(t({ action: 'recommened.calltime', params: '{"duration":95}' }, 'chat.recommended').text, 'Cuộc gọi thoại · 1 phút 35 giây');
  assert.equal(t({ id: 77 }, 'chat.sticker').stickerId, 77); assert.match(t({}, 'chat.gi-do').text, /Tin chưa hỗ trợ/);
  for (const x of [t('  '), t('a', '', { msgId: '0' }), t('a', '', { msgId: null }), docTin(null), docTin({ data: { msgId: '1', content: 'a' } })]) assert.equal(x, null);
});

test('chưa đăng nhập thì chờ; quét mã: PREPARING, GENERATED, SCANNED, SUCCESS rồi ONLINE; mở lại thì dùng phiên đã lưu, không quét lại', async () => {
  const z = zaloGia(); const d = dung(z); await d.p.mo(); assert.deepEqual(d.tt(), ['LOGGED_OUT']); await assert.rejects(d.gui('a'), (e) => e instanceof LoiChuaGui && e.message === 'NOT_LOGGED_IN');
  assert.deepEqual(await d.p.lam('login.start', {}), { id: null }); await den(() => d.qr().includes('GENERATED'));
  const g = d.sk.find((x) => x.data.state === 'GENERATED').data; assert.equal(g.image, 'data:image/png;base64,QU5I'); assert.ok(Date.parse(g.expires_at) > Date.now());
  z.qr[0].sk(QR.QRCodeScanned, { display_name: 'Nguyễn Lan' }); z.qr[0].xong(); await den(() => d.tt().includes('ONLINE') && d.sk.some((x) => x.data.name === 'Shop Dã Quỳ'));
  assert.deepEqual(d.qr(), ['PREPARING', 'GENERATED', 'SCANNED', 'SUCCESS']); assert.equal(d.kho.v.phien.cookie[0].value, 'BI-MAT-PHIEN'); assert.equal(d.kho.v.uid, z.uid); const tu = d.p.trangThai().tu; assert.ok(tu > 0);
  await d.p.dong(); assert.ok(z.api.dong);
  const e = dung(z, { nho: d.kho.v }); await e.p.mo(); await den(() => e.tt().includes('ONLINE')); assert.equal(z.dangNhap.length, 1); assert.equal(z.qr.length, 1); assert.equal(e.p.trangThai().tu, tu); await e.p.dong();
  for (const x of [...d.nhatKy, ...e.nhatKy]) assert.doesNotMatch(x, /BI-MAT-PHIEN|QU5I/);
});

test('mã hết hạn thì tự tạo mã mới, quá ba mã thì thôi; từ chối trên điện thoại; bấm huỷ', async () => {
  const z = zaloGia(); const d = dung(z); await d.p.mo(); await d.p.lam('login.start', {}); const dem = () => d.qr().filter((x) => x === 'GENERATED').length;
  await den(() => dem() === 1); z.qr[0].sk(QR.QRCodeExpired); await den(() => dem() === 2); z.qr[0].sk(QR.QRCodeExpired); await den(() => dem() === 3); z.qr[0].sk(QR.QRCodeExpired); await den(() => d.qr().at(-1) === 'EXPIRED'); assert.equal(z.qr[0].lai, 2);
  await d.p.lam('login.start', {}); await den(() => dem() === 4); z.qr[1].sk(QR.QRCodeDeclined, { code: 'c' }); await den(() => d.qr().at(-1) === 'DECLINED');
  await d.p.lam('login.start', {}); await den(() => dem() === 5); await d.p.lam('login.cancel', {}); await den(() => d.qr().at(-1) === 'CANCELLED'); z.qr[2].xong(); await cho(20); assert.ok(!d.tt().includes('ONLINE')); assert.equal(d.kho.v.phien, undefined);
  await d.p.lam('login.start', {}); await d.p.lam('login.start', {}); await den(() => dem() >= 6); z.qr.at(-1).hong(loiMang()); await den(() => d.qr().at(-1) === 'FAILED'); await d.p.dong();
});

test('quét bằng tài khoản khác: từ chối, kết nối đang chạy không bị đụng', async () => {
  const z = zaloGia(); const d = await noiSan(z); const cu = z.api; await d.p.lam('login.start', {}); await den(() => d.qr().includes('GENERATED')); z.qr[0].xong('900000999'); await den(() => d.qr().includes('FAILED'));
  assert.equal(d.sk.find((x) => x.data.state === 'FAILED').data.reason, 'WRONG_ACCOUNT'); assert.ok(!cu.dong); assert.equal(d.kho.v.uid, '900000001'); assert.equal(d.p.trangThai().ma, 'ONLINE'); await d.p.dong();
});

test('mất mạng lúc đăng nhập: thử lại, không bao giờ xoá phiên; Zalo từ chối ba lần mới đòi quét lại, phiên vẫn còn', async () => {
  const z = zaloGia(); z.hongDangNhap = Array.from({ length: 6 }, loiMang); const d = await noiSan(z); assert.equal(z.dangNhap.length, 7); assert.ok(!d.tt().includes('NEED_LOGIN')); assert.ok(d.kho.v.phien); await d.p.dong();
  const y = zaloGia(); y.hongDangNhap = Array.from({ length: 9 }, () => loiZalo('Đăng nhập thất bại')); const e = dung(y, { nho: PHIEN }); await e.p.mo(); await den(() => e.tt().includes('NEED_LOGIN')); assert.equal(y.dangNhap.length, 3); assert.ok(e.kho.v.phien); await cho(60); assert.equal(y.dangNhap.length, 3); await e.p.dong();
  const x = zaloGia(); x.hongDangNhap = ['treo']; const f = await noiSan(x); assert.equal(x.dangNhap.length, 2); await f.p.dong();
});

test('đứt kết nối thì tự nối lại; tài khoản mở ở nơi khác thì lùi lâu hơn để không giành qua giành lại', async () => {
  const z = zaloGia(); const d = await noiSan(z); const lan = () => z.dangNhap.length; assert.equal(lan(), 1);
  z.api.listener.emit('closed', 1006, ''); await den(() => lan() === 2, 100); await den(() => d.p.trangThai().ma === 'ONLINE'); assert.equal(d.p.trangThai().soLanDut, 1); assert.equal(d.p.trangThai().tu, 1000);
  z.api.listener.emit('closed', 3000, ''); await cho(50); assert.equal(lan(), 2); assert.match(d.kho.v.tt.lyDo, /trình duyệt hoặc máy tính khác/); await d.p.dong(); await cho(150); assert.equal(lan(), 2);
});

test('gửi: trả mã tin; Zalo từ chối là chắc chưa gửi; đứt mạng là không rõ; nick chưa nối thì chưa gửi; mã cuộc chat lạ, tệp, chữ rỗng bị chặn', async () => {
  const z = zaloGia(); const d = await noiSan(z); assert.deepEqual(await d.gui('một'), { id: 'm1' });
  z.hongGui = () => loiZalo('Không thể gửi tin cho người này', -23); await assert.rejects(d.gui('a'), (e) => e.chuaGui && /ZALO_-23/.test(e.message));
  z.hongGui = loiMang; await assert.rejects(d.gui('a'), (e) => !e.chuaGui); z.hongGui = () => loiZalo('Failed to parse response data'); await assert.rejects(d.gui('a'), (e) => !e.chuaGui); z.hongGui = null;
  for (const [p, m] of [[{ thread_id: '../x', text: 'a' }, 'BAD_THREAD'], [{ thread_id: '111111', text: ' ' }, 'EMPTY_MESSAGE'], [{ thread_id: '111111', text: 'a', attachments: [{}] }, 'ATTACHMENT_UNSUPPORTED']]) await assert.rejects(d.p.lam('message.send', p), (e) => e.chuaGui && e.message === m);
  await assert.rejects(d.p.lam('message.recall', {}), (e) => e.chuaGui && e.message === 'UNSUPPORTED');
  z.tuMo = false; z.api.listener.emit('closed', 1006, ''); await assert.rejects(d.gui('b'), (e) => e.chuaGui && e.message === 'NICK_OFFLINE'); assert.deepEqual(z.gui.map((x) => x.text), ['một']); await d.p.dong();
});

test('nick nối lại trong lúc chờ thì tin vẫn đi; các tin giãn cách nhau', async () => {
  const z = zaloGia(); const d = await noiSan(z, { han: { gianGui: 60, choNoi: 500 } }); z.api.listener.emit('closed', 1006, ''); await d.gui('sau khi nối lại'); await d.gui('hai'); assert.equal(z.gui.length, 2); assert.ok(z.gui[1].luc - z.gui[0].luc >= 55); await d.p.dong();
});

test('tin dội lại: tin CRM vừa gửi không thành tin mới dù dội trước khi có mã; tin chủ shop gõ trên điện thoại thì có', async () => {
  const z = zaloGia(); const d = await noiSan(z); z.doiTruoc = true; z.choGui = 30; await d.gui('từ CRM'); z.doiTruoc = false; z.choGui = 0; await d.gui('từ CRM 2'); z.nhan('p1', 'gõ trên điện thoại', { isSelf: true }); await den(() => d.tin().length);
  await cho(20); assert.deepEqual(d.tin().map((x) => [x.type, x.data.message.id]), [['message.echo', 'p1']]); assert.equal(d.tin()[0].data.sender.id, '900000001'); await d.p.dong();
});

test('tin khách kèm tên, ảnh; đúng thứ tự; hỏi hồ sơ một lần; tin nhóm không rời máy; nhãn dán đổi ra ảnh', async () => {
  const z = zaloGia(); const d = await noiSan(z); await cho(15); z.nhan('a', 'một'); z.nhan('b', { id: 5 }, { msgType: 'chat.sticker' }); z.nhan('n', 'tin nhóm', { type: 1, thread: '222222' }); z.nhan('c', 'ba'); await den(() => d.tin().length === 3); await cho(20);
  assert.deepEqual(d.tin().map((x) => x.data.message.id), ['a', 'b', 'c']); assert.equal(z.hoiHoSo, 1); const [a, b] = d.tin(); assert.deepEqual(a.data.thread, { id: '111111', kind: 'direct', name: 'Lan', avatar: 'https://a.zdn.vn/111111.jpg' }); assert.deepEqual(b.data.message, { id: 'b', attachments: [{ type: 'sticker', url: 'https://z.zdn.vn/5.webp', name: 'Nhãn dán' }] });
  assert.ok(!JSON.stringify(d.sk).includes('tin nhóm')); for (const x of d.nhatKy) assert.doesNotMatch(x, /một|Lan/); await d.p.dong();
});

test('nối xong thì kéo tin lỡ lúc tắt, xếp theo giờ, giữ giờ gốc', async () => {
  const z = zaloGia(); const m = (id, ts) => ({ type: 0, threadId: '111111', data: { msgId: id, ts: String(ts), content: id } }); z.cu = [m('sau', 2000), m('truoc', 1000)]; const d = await noiSan(z); await den(() => d.tin().length === 2); assert.deepEqual(d.tin().map((x) => [x.data.message.id, x.luc]), [['truoc', 1000], ['sau', 2000]]); await d.p.dong();
});

test('Zalo báo khoá hoặc đòi xác minh: báo trạng thái, ngừng gửi hẳn cho tới khi đăng nhập lại', async () => {
  for (const [cau, ma, chan] of [['Tài khoản đã bị khoá', 'SUSPECTED_BAN', 'ACCOUNT_SUSPECTED'], ['Vui lòng xác minh', 'CHALLENGE', 'ACCOUNT_CHALLENGE']]) {
    const z = zaloGia(); const d = await noiSan(z); z.hongGui = () => loiZalo(cau, 102); await assert.rejects(d.gui('a'), (e) => e.chuaGui); assert.equal(d.tt().at(-1), ma); z.hongGui = null; await assert.rejects(d.gui('b'), (e) => e.message === chan); assert.equal(z.gui.length, 0);
    await d.p.lam('login.start', {}); await den(() => d.qr().includes('GENERATED')); z.qr[0].xong(); await den(() => d.tt().at(-1) === 'ONLINE'); assert.ok((await d.gui('c')).id); await d.p.dong();
  }
});

test('đăng xuất: xoá phiên trên đĩa, giữ mã tài khoản của kênh, không tự đăng nhập lại', async () => {
  const z = zaloGia(); const d = await noiSan(z); await d.p.lam('account.logout', {}); assert.equal(d.tt().at(-1), 'LOGGED_OUT'); assert.equal(d.kho.v.phien, null); assert.equal(d.kho.v.uid, '900000001'); assert.ok(z.api.dong); await cho(60); assert.equal(z.dangNhap.length, 1); await d.p.dong();
});

// ---- qua lõi thật và máy chủ giao thức thật ----
test('qua lõi: việc login.start từ web ra mã QR, quét xong nhắn được hai chiều; phiên mã hoá trên đĩa; thu hồi máy thì phiên bị xoá', async () => {
  const z = zaloGia(); const kho = taoKhoBoNho(); const nhan = []; const s = taoMayChu({ kho, biMatMa: 'x'.repeat(40), toiDaMoiPhut: 1e6, nhipHoiMs: 5, nhanSuKien: async (_t, sk) => { nhan.push(sk); } });
  const gui = async (r) => { const k = await s.xuLy({ ...r, body: Buffer.from(r.body ?? ''), ip: '1' }); return { status: k.status, headers: k.headers, json: JSON.parse(JSON.stringify(k.body)) }; };
  const duong = join(T, 'loi.db'); const so = moSo({ duong, biMat: 'khoa-thu-cho-bo-noi-zalo-0123456789' }); const k = taoKhoaMay(); const { ma } = await s.taoMaGhep({ tenantId: 1, userId: 'u' });
  const g = await taoKhach({ gui }).ghep({ code: ma, public_key: k.khoaCongKhai, device_name: 'm', os: 'linux', version: '1.0.0' }); so.ghiMay({ ...k, deviceId: g.json.device_id }); const deviceId = docMa('cd', g.json.device_id);
  await kho.xacNhanMay({ tenantId: 1, deviceId, vanTay: vanTay(k.khoaCongKhai), now: Date.now(), userId: 'u' }); const nick = await kho.taoTaiKhoan({ tenantId: 1, channelId: 1, nenTang: 'ZALO_PERSONAL' }); await kho.datBat({ tenantId: 1, accountId: nick, bat: true, now: Date.now() });
  const loi = taoLoi({ so, gui, phienBan: '1.0.0', khaNang: ['message.send', 'platform.zalo_personal'], boNoi: { ZALO_PERSONAL: taoBoNoiZalo({ Zalo: z.Zalo, QR, ThreadType, CloseReason, han: HAN }) } }); let n = 0;
  const xep = (type, payload = {}) => kho.xepViec({ tenantId: 1, accountId: nick, type, payload, hetHan: Date.now() + 60_000, khoa: `k${(n += 1)}` }); const co = (t, dk = () => true) => nhan.some((x) => x.type === t && dk(x.data));
  try {
    loi.chay(); await den(() => co('account.status', (x) => x.status === 'LOGGED_OUT'), 20_000);
    const v = await xep('login.start'); await den(() => co('login.qr', (x) => x.image), 20_000); assert.equal((await kho.docViec(v)).trangThai, 'SENT'); z.qr[0].xong(); await den(() => co('account.status', (x) => x.status === 'ONLINE'), 20_000);
    z.nhan('k1', 'còn hàng không'); const w = await xep('message.send', { thread_id: '111111', text: 'dạ còn' }); await den(() => co('message.received', (x) => x.message.id === 'k1') && z.gui.length === 1, 20_000); for (let i = 0; i < 400 && (await kho.docViec(w)).trangThai !== 'SENT'; i++) await cho(5);
    assert.deepEqual([(await kho.docViec(w)).trangThai, (await kho.docViec(w)).maTin], ['SENT', 'm1']); const tt = loi.trangThai().nick[0]; assert.equal(tt.id, maNgoai('ca', nick)); assert.equal(tt.boNoi.ma, 'ONLINE');
    assert.equal(so.khoNick(tt.id).doc().phien.cookie[0].value, 'BI-MAT-PHIEN'); for (const f of readdirSync(T)) assert.ok(!readFileSync(join(T, f)).includes('BI-MAT-PHIEN'), f);
    await kho.thuHoiMay({ tenantId: 1, deviceId, now: Date.now() }); await den(() => loi.trangThai().trangThai === 'DEVICE_REVOKED', 20_000); await den(() => so.khoNick(tt.id).doc() === null); assert.ok(z.api.dong);
  } finally { await loi.dung(); so.dong(); }
});

// ---- gói bộ nối ----
const { privateKey, publicKey } = generateKeyPairSync('ed25519'); const KHOA = privateKey.export({ type: 'pkcs8', format: 'pem' }); const CONG = publicKey.export({ type: 'spki', format: 'pem' });
const goiBoNoi = (ban, ma = "import { createRequire } from 'node:module'; const r = createRequire(process.execPath); export const boNoi = () => r('node:os').EOL;", ten = 'zalo') => dongGoi({ ban, nodeToiThieu: '22.0.0', tep: { 'ban.json': JSON.stringify({ ban, ten, nenTang: 'ZALO_PERSONAL', canhBao: 'Có thể bị khoá.' }), [`bo-noi/${ten}.mjs`]: ma } }, KHOA, NHAN_BO_NOI);

test('gói bộ nối: cài xong vẫn tắt, phải đồng ý rủi ro mới bật; bật thì nạp được; thay bản giữ bật tắt; không nhận bản cũ', async () => {
  const d = join(T, 'g1'); const ra = []; const o = { duLieu: d, khoaCong: CONG, noi: (x) => ra.push(x) }; const f = join(T, 'zalo.ncgoi'); writeFileSync(f, goiBoNoi('1.0.0'));
  assert.deepEqual(await lenhBoNoi(['them', f], o), { ma: 0, doi: false }); assert.match(ra.at(-1), /đang tắt[\s\S]*Có thể bị khoá/); assert.deepEqual(await napBoNoi(d, CONG), {});
  assert.deepEqual(await lenhBoNoi(['bat', 'zalo'], o), { ma: 4, doi: false }); assert.deepEqual(await lenhBoNoi(['bat', 'zalo'], { ...o, hoi: async () => 'khong' }), { ma: 4, doi: false }); assert.deepEqual(await napBoNoi(d, CONG), {});
  assert.deepEqual(await lenhBoNoi(['bat', 'zalo'], { ...o, dongY: true }), { ma: 0, doi: true }); const b = await napBoNoi(d, CONG); assert.ok(b.ZALO_PERSONAL().length);
  assert.equal(themBoNoi(d, goiBoNoi('1.0.1'), CONG).bat, true); assert.throws(() => themBoNoi(d, goiBoNoi('1.0.0'), CONG), /BAN_CU/); assert.equal(dsBoNoi(d, CONG)[0].ban, '1.0.1');
  assert.deepEqual(await lenhBoNoi(['them', 'zalo'], { ...o, tai: async (p) => { assert.equal(p, '/connector/bo-noi-zalo.ncgoi'); return { status: 200, json: JSON.parse(goiBoNoi('1.0.2')) }; } }), { ma: 0, doi: true }); await assert.rejects(lenhBoNoi(['them', '../x'], o), /không hợp lệ/);
  assert.deepEqual(await lenhBoNoi(['tat', 'zalo'], o), { ma: 0, doi: true }); assert.deepEqual(await napBoNoi(d, CONG), {}); await lenhBoNoi(['bo', 'zalo'], o); assert.deepEqual(dsBoNoi(d, CONG), []); assert.equal((await lenhBoNoi(['gi'], o)).ma, 2);
});

test('gói bộ nối bị sửa trên đĩa, khoá khác, hay mã hỏng thì không nạp và lõi vẫn chạy; gói lõi và gói bộ nối không dùng thay nhau', async () => {
  const d = join(T, 'g2'); themBoNoi(d, goiBoNoi('1.0.0'), CONG); await lenhBoNoi(['bat', 'zalo'], { duLieu: d, khoaCong: CONG, dongY: true, noi() {} }); const f = join(d, 'bo-noi', 'zalo.ncgoi'); const v = JSON.parse(readFileSync(f, 'utf8')); const loi = []; const log = (muc, viec, t) => loi.push(t.loi);
  writeFileSync(f, JSON.stringify({ ...v, than: Buffer.from(Buffer.from(v.than, 'base64').toString().replace('EOL', 'eol')).toString('base64') })); assert.deepEqual(await napBoNoi(d, CONG, log), {}); assert.match(loi[0], /GOI_SAI_CHU_KY/);
  themBoNoi(d, goiBoNoi('1.0.0', 'throw new Error("hỏng")'), CONG); assert.deepEqual(await napBoNoi(d, CONG, log), {}); assert.match(loi[1], /hỏng/);
  const loiGoi = dongGoi({ ban: '1.0.0', nodeToiThieu: '22.0.0', tep: { 'ban.json': '{"ban":"1.0.0"}', 'connector/chay.mjs': '' } }, KHOA); assert.throws(() => moGoiBoNoi(loiGoi, CONG), /GOI_SAI_CHU_KY/); assert.throws(() => moGoi(goiBoNoi('9.0.0'), CONG), /GOI_SAI_CHU_KY/);
});
