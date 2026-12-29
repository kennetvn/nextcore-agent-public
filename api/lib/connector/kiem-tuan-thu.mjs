// Bộ kiểm tuân thủ giao thức Connector v1, chạy được với mọi máy chủ.
//   const ds = kiemTuanThu(taoMoiTruong); for (const c of ds) test(c.ten, c.chay);
//   taoMoiTruong() → {
//     gui(loi) → { status, headers, json }     gửi một lời gọi HTTP thô
//     now(), troi(ms)                          đồng hồ của máy chủ, chỉnh được
//     taoMa(dn) → '123456'                     mã ghép cho doanh nghiệp thứ `dn` (1 | 2)
//     xacNhan(dn, deviceId, vanTay) → boolean · thuHoi(dn, deviceId) → boolean
//     taoTaiKhoan(dn, bat = true) → 'ca_…' · datBat(dn, accountId, bat)
//     xepViec(dn, accountId, { type, payload, songMs }) → 'cc_…' · viec(commandId) → { trangThai, maTin }
//     daNhan() → [{ type, eventId, late, commandId, text }]   sự kiện đã giao cho ứng dụng
//     lamHong(n)                               n lần xử lý sự kiện kế tiếp bị lỗi
//     baoTri()                                 chạy một nhịp bảo trì
//     dong()?
//   }
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { taoKhoaMay, vanTay } from './giao-thuc.mjs';
import { taoKhach } from './khach.mjs';

const PHIEN_BAN = '1.0.0';
const maSk = () => `ev_${randomBytes(12).toString('base64url')}`;

export function kiemTuanThu(taoMoiTruong) {
  const ca = (ten, fn) => ({ ten, chay: async () => { const m = await taoMoiTruong(); try { await fn(m); } finally { await m.dong?.(); } } });
  const la = (r, status, error) => { assert.equal(r.status, status, JSON.stringify(r.json)); if (error) assert.equal(r.json?.error, error); };

  async function ghep(m, dn = 1, { xacNhan = true } = {}) {
    const k = taoKhoaMay();
    const c = taoKhach({ gui: m.gui, khoaRieng: k.khoaRieng, now: m.now });
    const r = await c.ghep({ code: await m.taoMa(dn), public_key: k.khoaCongKhai, device_name: 'Máy thử', os: 'linux', version: PHIEN_BAN });
    la(r, 201);
    c.may.deviceId = r.json.device_id;
    assert.equal(r.json.fingerprint, vanTay(k.khoaCongKhai));
    if (xacNhan) assert.equal(await m.xacNhan(dn, r.json.device_id, r.json.fingerprint), true);
    return Object.assign(c, { khoa: k });
  }
  async function coQuyen(m, c, tk) { const r = await c.xinQuyen(tk); la(r, 200); return r.json.lease_epoch; }
  const tin = (m, tk, epoch, them = {}) => ({
    event_id: maSk(), account_id: tk, lease_epoch: epoch, seq: 1, type: 'message.received', occurred_at: new Date(m.now()).toISOString(), ...them,
    data: { thread: { id: 'k1', kind: 'direct' }, sender: { id: 'k1', name: 'Khách' }, message: { id: `m${randomBytes(6).toString('hex')}`, text: 'Còn hàng không?', attachments: [], reply_to: null }, ...them.data },
  });
  const guiTin = { type: 'message.send', payload: { thread_id: 'k1', text: 'Dạ còn ạ' } };

  return [
    ca('ghép máy: mã sai bị từ chối, mã dùng một lần, chờ xác nhận mới hoạt động', async (m) => {
      const k = taoKhoaMay(); const c = taoKhach({ gui: m.gui, khoaRieng: k.khoaRieng, now: m.now });
      const than = { code: await m.taoMa(1), public_key: k.khoaCongKhai, device_name: 'A', os: 'windows', version: PHIEN_BAN };
      la(await c.ghep({ ...than, code: than.code === '000000' ? '000001' : '000000' }), 403, 'BAD_CODE');
      const r = await c.ghep(than); la(r, 201); c.may.deviceId = r.json.device_id;
      la(await c.ghep({ ...than, public_key: taoKhoaMay().khoaCongKhai }), 403, 'BAD_CODE');
      la(await c.chao({ version: PHIEN_BAN }), 403, 'DEVICE_PENDING');
      assert.equal(await m.xacNhan(2, r.json.device_id, r.json.fingerprint), false, 'doanh nghiệp khác không xác nhận được');
      assert.equal(await m.xacNhan(1, r.json.device_id, vanTay(taoKhoaMay().khoaCongKhai)), false, 'sai vân tay');
      assert.equal(await m.xacNhan(1, r.json.device_id, r.json.fingerprint), true);
      la(await c.chao({ version: PHIEN_BAN }), 200);
    }),
    ca('ghép máy: mã hết hạn sau 10 phút; máy không được xác nhận trong 10 phút thì bỏ', async (m) => {
      const k = taoKhoaMay(); const c = taoKhach({ gui: m.gui, khoaRieng: k.khoaRieng, now: m.now });
      const than = { code: await m.taoMa(1), public_key: k.khoaCongKhai, device_name: 'A', os: 'macos', version: PHIEN_BAN };
      m.troi(600_001);
      la(await c.ghep(than), 403, 'BAD_CODE');
      const d = await ghep(m, 1, { xacNhan: false });
      m.troi(600_001);
      la(await d.chao({ version: PHIEN_BAN }), 403, 'PAIRING_EXPIRED');
      assert.equal(await m.xacNhan(1, d.may.deviceId, vanTay(d.khoa.khoaCongKhai)), false);
    }),
    ca('ghép máy: sai 5 lần thì địa chỉ đó bị chặn, kể cả khi sau đó đưa mã đúng', async (m) => {
      const k = taoKhoaMay(); const c = taoKhach({ gui: m.gui, khoaRieng: k.khoaRieng, now: m.now }); const dung = await m.taoMa(1);
      const than = { public_key: k.khoaCongKhai, device_name: 'A', os: 'linux', version: PHIEN_BAN };
      for (let i = 0; i < 5; i++) la(await c.ghep({ ...than, code: String((Number(dung) + 1 + i) % 1_000_000).padStart(6, '0') }), 403, 'BAD_CODE');
      const r = await c.ghep({ ...than, code: dung });
      la(r, 429); assert.ok(Number(r.headers['retry-after']) > 0);
    }),
    ca('chữ ký: sai khoá, đổi thân, đổi đường hoặc query, lệch giờ đều bị từ chối', async (m) => {
      const c = await ghep(m); const than = { version: PHIEN_BAN };
      const gia = taoKhach({ gui: m.gui, khoaRieng: taoKhoaMay().khoaRieng, deviceId: c.may.deviceId, now: m.now });
      la(await gia.chao(than), 401, 'BAD_SIGNATURE');
      la(await c.chao(than, { doi: (l) => ({ ...l, body: `${l.body} ` }) }), 401, 'BAD_SIGNATURE');
      la(await c.layViec(0, { doi: (l) => ({ ...l, path: l.path.replace('wait=0', 'wait=1') }) }), 401, 'BAD_SIGNATURE');
      la(await c.chao(than, { doi: (l) => ({ ...l, path: l.path.replace('/hello', '/events') }) }), 401, 'BAD_SIGNATURE');
      for (const d of [-301_000, 301_000]) { const r = await c.chao(than, { ts: new Date(m.now() + d).toISOString() }); la(r, 401, 'BAD_SIGNATURE'); assert.equal(r.json.reason, 'CLOCK_SKEW'); assert.ok(r.json.server_time); }
      for (const d of [-295_000, 295_000]) la(await c.chao(than, { ts: new Date(m.now() + d).toISOString() }), 200);
    }),
    ca('nonce: dùng lại bị từ chối, kể cả lời gọi ký trước giờ tới phút cuối còn hạn', async (m) => {
      const c = await ghep(m); const than = { version: PHIEN_BAN };
      const mot = { nonce: 'n'.repeat(24), ts: new Date(m.now() + 299_000).toISOString() };
      la(await c.chao(than, mot), 200);
      const r = await c.chao(than, mot); la(r, 401, 'BAD_SIGNATURE'); assert.equal(r.json.reason, 'NONCE_REUSED');
      m.troi(598_000); await m.baoTri();
      const r2 = await c.chao(than, mot); la(r2, 401); assert.equal(r2.json.reason, 'NONCE_REUSED');
      m.troi(3_000);
      const r3 = await c.chao(than, mot); la(r3, 401); assert.equal(r3.json.reason, 'CLOCK_SKEW');
    }),
    ca('nonce: chữ ký sai không đốt nonce của máy thật; hai máy dùng chung nonce được', async (m) => {
      const a = await ghep(m); const b = await ghep(m); const o = { nonce: 'dung-chung-nonce-0001' };
      const gia = taoKhach({ gui: m.gui, khoaRieng: taoKhoaMay().khoaRieng, deviceId: a.may.deviceId, now: m.now });
      la(await gia.chao({ version: PHIEN_BAN }, o), 401);
      la(await a.chao({ version: PHIEN_BAN }, o), 200);
      la(await b.chao({ version: PHIEN_BAN }, o), 200);
    }),
    ca('nonce: 20 lời gọi giống hệt gửi cùng lúc chỉ một lời được nhận', async (m) => {
      const c = await ghep(m); const o = { nonce: 'gui-cung-luc-nonce-01', ts: new Date(m.now()).toISOString() };
      const kq = await Promise.all(Array.from({ length: 20 }, () => c.chao({ version: PHIEN_BAN }, o)));
      assert.equal(kq.filter((r) => r.status === 200).length, 1);
      assert.equal(kq.filter((r) => r.status === 401 && r.json.reason === 'NONCE_REUSED').length, 19);
    }),
    ca('thu hồi máy: mọi đường trả DEVICE_REVOKED, quyền chạy nhả ngay cho máy khác', async (m) => {
      const a = await ghep(m); const b = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk);
      assert.equal(await m.thuHoi(2, a.may.deviceId), false, 'doanh nghiệp khác không thu hồi được');
      assert.equal(await m.thuHoi(1, a.may.deviceId), true);
      for (const r of [await a.chao({ version: PHIEN_BAN }), await a.xinQuyen(tk), await a.guiSuKien([tin(m, tk, e)]), await a.layViec(0), await a.baoKetQua([{ command_id: 'cc_1', account_id: tk, lease_epoch: e, status: 'SENT' }])]) la(r, 403, 'DEVICE_REVOKED');
      assert.equal(await coQuyen(m, b, tk), e + 1);
      assert.equal((await m.daNhan()).length, 0);
    }),
    ca('thu hồi máy đang chờ việc: lời gọi chờ trả về ngay, không giao việc xếp sau đó', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); await coQuyen(m, a, tk);
      const cho = a.layViec(25);
      await new Promise((ok) => { setTimeout(ok, 30); });
      await m.thuHoi(1, a.may.deviceId);
      const v = await m.xepViec(1, tk, guiTin);
      la(await cho, 403, 'DEVICE_REVOKED');
      assert.equal((await m.viec(v)).trangThai, 'PENDING');
    }),
    ca('quyền chạy: một nick một máy; gia hạn giữ số; đổi máy tăng số; máy cũ nhận LEASE_LOST', async (m) => {
      const a = await ghep(m); const b = await ghep(m); const tk = await m.taoTaiKhoan(1);
      const e = await coQuyen(m, a, tk);
      const r = await b.xinQuyen(tk); la(r, 409, 'LEASE_HELD'); assert.ok(Number(r.headers['retry-after']) > 0);
      m.troi(60_000); assert.equal(await coQuyen(m, a, tk), e);
      m.troi(60_000); la(await b.xinQuyen(tk), 409, 'LEASE_HELD');
      m.troi(31_000);
      const e2 = await coQuyen(m, b, tk); assert.equal(e2, e + 1);
      const mat = await a.guiSuKien([tin(m, tk, e)]); la(mat, 409, 'LEASE_LOST'); assert.deepEqual(mat.json.accounts, [tk]);
      la(await a.guiSuKien([tin(m, tk, e2)]), 409, 'LEASE_LOST');
      la(await b.guiSuKien([tin(m, tk, e2)]), 200);
      assert.equal((await m.daNhan()).length, 1);
    }),
    ca('quyền chạy: 20 máy cùng xin một nick, đúng một máy được', async (m) => {
      const ds = []; for (let i = 0; i < 20; i++) ds.push(await ghep(m));
      const tk = await m.taoTaiKhoan(1);
      const kq = await Promise.all(ds.map((c) => c.xinQuyen(tk)));
      assert.equal(kq.filter((r) => r.status === 200).length, 1);
      assert.equal(kq.filter((r) => r.status === 409).length, 19);
    }),
    ca('phạm vi: nick của doanh nghiệp khác, nick đang tắt không chạy được', async (m) => {
      const a = await ghep(m, 1); const la2 = await m.taoTaiKhoan(2); const tat = await m.taoTaiKhoan(1, false);
      la(await a.xinQuyen(la2), 403, 'ACCOUNT_FORBIDDEN');
      la(await a.xinQuyen(tat), 403, 'ACCOUNT_DISABLED');
      const r = await a.guiSuKien([tin(m, la2, 1)]); la(r, 200);
      assert.deepEqual(r.json.saved, []); assert.equal(r.json.rejected[0].code, 'ACCOUNT_FORBIDDEN');
      assert.equal((await m.daNhan()).length, 0);
      const h = await a.chao({ version: PHIEN_BAN }); assert.deepEqual(h.json.accounts, []);
      const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk);
      await m.datBat(1, tk, false);
      la(await a.guiSuKien([tin(m, tk, e)]), 409, 'LEASE_LOST');
    }),
    ca('sự kiện: gửi lại cùng event_id được xác nhận đã lưu nhưng ứng dụng chỉ nhận một lần', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk); const ev = tin(m, tk, e);
      const kq = await Promise.all(Array.from({ length: 10 }, () => a.guiSuKien([ev])));
      for (const r of kq) { la(r, 200); assert.deepEqual(r.json.saved, [ev.event_id]); }
      const trongLo = await a.guiSuKien([ev, ev]); la(trongLo, 200);
      assert.equal((await m.daNhan()).length, 1);
      const hoa = { ...tin(m, tk, e), event_id: 'AbCdEfGh12' }; const thuong = { ...tin(m, tk, e), event_id: 'abcdefgh12' };
      la(await a.guiSuKien([hoa, thuong]), 200);
      assert.equal((await m.daNhan()).length, 3, 'mã khác hoa thường là hai sự kiện');
    }),
    ca('sự kiện: máy chủ xử lý lỗi vẫn giữ tin và xử lý lại, không mất', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk); const ev = tin(m, tk, e);
      m.lamHong(1);
      const r = await a.guiSuKien([ev]); la(r, 200); assert.deepEqual(r.json.saved, [ev.event_id]);
      assert.equal((await m.daNhan()).length, 0);
      m.troi(61_000); await m.baoTri();
      assert.equal((await m.daNhan()).length, 1);
      m.troi(61_000); await m.baoTri();
      assert.equal((await m.daNhan()).length, 1);
    }),
    ca('sự kiện: xếp theo giờ gửi rồi seq; sự kiện hỏng bị trả riêng, không chặn cả lô', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk);
      const luc = (s) => new Date(m.now() - s * 1000).toISOString();
      const x = tin(m, tk, e, { occurred_at: luc(1), seq: 9 }); const y = tin(m, tk, e, { occurred_at: luc(5), seq: 8 }); const z = tin(m, tk, e, { occurred_at: luc(5), seq: 3 });
      const hong = { ...tin(m, tk, e), type: 'la-lam' };
      const r = await a.guiSuKien([x, hong, y, z]); la(r, 200);
      assert.equal(r.json.saved.length, 3); assert.deepEqual(r.json.rejected, [{ event_id: hong.event_id, code: 'UNKNOWN_TYPE' }]);
      assert.deepEqual((await m.daNhan()).map((d) => d.eventId), [z.event_id, y.event_id, x.event_id]);
    }),
    ca('sự kiện: quá 100 sự kiện hoặc quá 1 MB trả 413', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk);
      la(await a.guiSuKien(Array.from({ length: 101 }, () => tin(m, tk, e))), 413);
      la(await a.guiSuKien([{ ...tin(m, tk, e), type: 'history.batch', data: { x: 'a'.repeat(1024 * 1024) } }]), 413);
    }),
    ca('tin trễ: máy từng giữ quyền gửi lại với cờ late thì được lưu; máy chưa từng giữ thì không', async (m) => {
      const a = await ghep(m); const b = await ghep(m); const c = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk);
      m.troi(91_000); await coQuyen(m, b, tk);
      const ev = tin(m, tk, e);
      la(await a.guiSuKien([ev]), 409, 'LEASE_LOST');
      const r = await a.guiSuKien([{ ...ev, late: true }]); la(r, 200); assert.deepEqual(r.json.saved, [ev.event_id]);
      assert.deepEqual((await m.daNhan()).map((d) => d.late), [true]);
      const r2 = await c.guiSuKien([{ ...tin(m, tk, e), late: true }]); la(r2, 200); assert.equal(r2.json.rejected[0].code, 'ACCOUNT_FORBIDDEN');
    }),
    ca('việc: chỉ máy đang giữ quyền nhận; ack SENT; ack lặp không đổi kết quả', async (m) => {
      const a = await ghep(m); const b = await ghep(m); const tk = await m.taoTaiKhoan(1); const v = await m.xepViec(1, tk, guiTin);
      assert.deepEqual((await a.layViec(0)).json.commands, []);
      const e = await coQuyen(m, a, tk);
      const r = await a.layViec(0); la(r, 200); assert.equal(r.json.commands.length, 1);
      const cmd = r.json.commands[0]; assert.equal(cmd.command_id, v); assert.equal(cmd.lease_epoch, e); assert.deepEqual(cmd.payload, guiTin.payload); assert.ok(Date.parse(cmd.expires_at) > m.now());
      assert.deepEqual((await b.layViec(0)).json.commands, []);
      const ack = { command_id: v, account_id: tk, lease_epoch: e, status: 'SENT', platform_message_id: 'p1' };
      for (const s of ['SENT', 'SENT', 'FAILED']) { const k = await a.baoKetQua([{ ...ack, status: s }]); la(k, 200); assert.equal(k.json.results[0].status, 'SENT'); }
      la(await b.baoKetQua([ack]), 409, 'LEASE_LOST');
    }),
    ca('việc: hai lời lấy cùng lúc không giao đôi; mất trả lời thì giao lại đúng command_id sau 60 giây', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); await coQuyen(m, a, tk);
      for (let i = 0; i < 5; i++) await m.xepViec(1, tk, { ...guiTin, payload: { thread_id: 'k1', text: `t${i}` } });
      const kq = (await Promise.all([a.layViec(0), a.layViec(0), a.layViec(0)])).flatMap((r) => r.json.commands.map((x) => x.command_id));
      assert.equal(kq.length, 5); assert.equal(new Set(kq).size, 5);
      assert.deepEqual((await a.layViec(0)).json.commands, []);
      m.troi(61_000); await coQuyen(m, a, tk);
      assert.deepEqual((await a.layViec(0)).json.commands.map((x) => x.command_id).sort(), [...kq].sort());
    }),
    ca('UNKNOWN: không giao lại, chỉ echo hoặc ack SENT mới gỡ được', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk); const v = await m.xepViec(1, tk, guiTin);
      await a.layViec(0);
      const k = await a.baoKetQua([{ command_id: v, account_id: tk, lease_epoch: e, status: 'UNKNOWN', error: 'mất kết nối lúc gửi' }]); assert.equal(k.json.results[0].status, 'UNKNOWN');
      m.troi(61_000); await coQuyen(m, a, tk); await m.baoTri();
      assert.deepEqual((await a.layViec(0)).json.commands, []);
      assert.equal((await a.baoKetQua([{ command_id: v, account_id: tk, lease_epoch: e, status: 'FAILED' }])).json.results[0].status, 'UNKNOWN');
      const vong = tin(m, tk, e, { type: 'message.echo', data: { message: { id: 'p9', text: ' Dạ  còn ạ ' } } });
      la(await a.guiSuKien([vong]), 200);
      assert.deepEqual(await m.viec(v), { trangThai: 'SENT', maTin: 'p9' });
      assert.equal((await m.daNhan()).at(-1).commandId, v);
    }),
    ca('UNKNOWN: đổi máy khi việc đã giao mà chưa có ack thì thành UNKNOWN, máy mới không gửi lại', async (m) => {
      const a = await ghep(m); const b = await ghep(m); const tk = await m.taoTaiKhoan(1); await coQuyen(m, a, tk);
      const v = await m.xepViec(1, tk, guiTin); assert.equal((await a.layViec(0)).json.commands.length, 1);
      m.troi(91_000); await coQuyen(m, b, tk);
      assert.equal((await m.viec(v)).trangThai, 'UNKNOWN');
      assert.deepEqual((await b.layViec(0)).json.commands, []);
    }),
    ca('UNKNOWN: việc quá hạn chưa giao là EXPIRED, đã giao mà im là UNKNOWN', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); const chua = await m.xepViec(1, tk, { ...guiTin, songMs: 30_000 });
      m.troi(31_000); await coQuyen(m, a, tk);
      assert.deepEqual((await a.layViec(0)).json.commands, []);
      const roi = await m.xepViec(1, tk, { ...guiTin, songMs: 30_000 }); assert.equal((await a.layViec(0)).json.commands.length, 1);
      m.troi(91_000); await m.baoTri();
      assert.equal((await m.viec(chua)).trangThai, 'EXPIRED'); assert.equal((await m.viec(roi)).trangThai, 'UNKNOWN');
    }),
    ca('echo: hai việc trùng nội dung thì không đoán; người gõ tay không khớp việc nào', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); const e = await coQuyen(m, a, tk);
      const v1 = await m.xepViec(1, tk, guiTin); const v2 = await m.xepViec(1, tk, guiTin); await a.layViec(0);
      const vong = (them) => tin(m, tk, e, { type: 'message.echo', data: { message: { id: `p${randomBytes(4).toString('hex')}`, text: 'Dạ còn ạ' }, ...them } });
      await a.guiSuKien([vong()]);
      assert.equal((await m.daNhan()).at(-1).commandId, null);
      assert.equal((await m.viec(v1)).trangThai, 'DELIVERED');
      await a.guiSuKien([vong({ command_id: v2 })]);
      assert.equal((await m.viec(v2)).trangThai, 'SENT'); assert.equal((await m.viec(v1)).trangThai, 'DELIVERED');
      await a.guiSuKien([vong({ message: { id: 'tay1', text: 'Em gọi lại ngay' } })]);
      assert.equal((await m.daNhan()).at(-1).commandId, null);
    }),
    ca('chờ việc: việc xếp sau tới trong lúc chờ; lời chờ mới thay lời chờ cũ', async (m) => {
      const a = await ghep(m); const tk = await m.taoTaiKhoan(1); await coQuyen(m, a, tk);
      const cu = a.layViec(25); await new Promise((ok) => { setTimeout(ok, 30); });
      const moi = a.layViec(25); await new Promise((ok) => { setTimeout(ok, 30); });
      const v = await m.xepViec(1, tk, guiTin);
      const [x, y] = await Promise.all([cu, moi]);
      assert.deepEqual([...x.json.commands, ...y.json.commands].map((c) => c.command_id), [v]);
      la(await a.layViec(26), 400, 'BAD_WAIT');
    }),
    ca('phiên bản: thấp hơn mức tối thiểu trả 426', async (m) => {
      const a = await ghep(m); const r = await a.chao({ version: '0.0.1' });
      la(r, 426, 'UPGRADE_REQUIRED'); assert.ok(r.json.min_version);
      la(await a.layViec(0), 426, 'UPGRADE_REQUIRED');
      la(await a.chao({ version: PHIEN_BAN }), 200); la(await a.layViec(0), 200);
    }),
  ];
}
