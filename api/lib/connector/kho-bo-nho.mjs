// Kho trong bộ nhớ: bản tham chiếu của hợp đồng kho, dùng cho test và chạy thử. Mọi hàm chạy đồng bộ bên trong nên mỗi lời gọi là một giao dịch.
import { CHO_ACK_MS, CHO_XAC_NHAN_MS, CUA_SO_VONG_MS, GIAO_LAI_MS, LLM_GIAO_LAI_MS, MAY_LLM_SONG_MS, NONCE_SONG_MS, chuanChu, trangThaiSauAck, vanTay } from './giao-thuc.mjs';

export const TOI_DA_LAN_THU = 10;
export const GIU_XU_LY_MS = 60_000;

export function taoKhoBoNho({ tenantHoatDong = () => true, giaoLaiMs = GIAO_LAI_MS } = {}) {
  let so = 0; const id = () => (so += 1);
  const ma = []; const may = new Map(); const nonce = new Map(); const tk = new Map(); const quyen = []; const suKien = []; const viec = new Map(); const viecLlm = new Map(); const tep = new Map();
  const cuaDn = (accountId, tenantId) => { const t = tk.get(accountId); return t && t.tenantId === tenantId ? t : null; };
  const moiHon = (cu, epoch, seq) => !cu || epoch > cu[0] || (epoch === cu[0] && seq > cu[1]);
  const dangGiu = (t, deviceId, epoch) => t.deviceId === deviceId && t.epoch === epoch;
  const boQuyen = (t) => {
    t.deviceId = null; t.hetHan = 0;
    for (const v of viec.values()) if (v.accountId === t.id && v.trangThai === 'DELIVERED') v.trangThai = 'UNKNOWN';
  };

  return {
    async taoMaGhep({ tenantId, userId, bamMa, now, hetHan }) {
      if (ma.some((m) => m.bamMa === bamMa && !m.dungLuc && m.hetHan > now)) return false;
      for (const m of ma) if (m.tenantId === tenantId && m.userId === userId && !m.dungLuc) m.hetHan = Math.min(m.hetHan, now);
      ma.push({ tenantId, userId, bamMa, hetHan, dungLuc: null });
      return true;
    },
    async ghepMay({ bamMa, now, may: m }) {
      const c = ma.find((x) => x.bamMa === bamMa && !x.dungLuc && x.hetHan > now);
      if (!c) return { loi: 'BAD_CODE' };
      if ([...may.values()].some((x) => x.khoaCongKhai === m.khoaCongKhai)) return { loi: 'DEVICE_EXISTS' };
      c.dungLuc = now;
      const d = { id: id(), tenantId: c.tenantId, ...m, trangThai: 'PENDING', taoLuc: now, nhipLuc: null, khaNang: [] };
      may.set(d.id, d);
      return { deviceId: d.id };
    },
    async xacNhanMay({ tenantId, deviceId, vanTay: vt, now }) {
      const d = may.get(deviceId);
      if (!d || d.tenantId !== tenantId || d.trangThai !== 'PENDING' || now - d.taoLuc > CHO_XAC_NHAN_MS || vanTay(d.khoaCongKhai) !== vt) return false;
      d.trangThai = 'ACTIVE';
      return true;
    },
    async thuHoiMay({ tenantId, deviceId }) {
      const d = may.get(deviceId);
      if (!d || d.tenantId !== tenantId || d.trangThai === 'REVOKED') return false;
      d.trangThai = 'REVOKED';
      for (const t of tk.values()) if (t.deviceId === deviceId) boQuyen(t);
      for (const j of viecLlm.values()) if (j.deviceId === deviceId && (j.status === 'PENDING' || j.status === 'DELIVERED')) Object.assign(j, { status: 'FAILED', errorCode: 'DEVICE_REVOKED', error: 'Máy đã bị thu hồi' });
      return true;
    },
    async dsMay(tenantId) { return [...may.values()].filter((d) => d.tenantId === tenantId).map((d) => ({ ...d })); },
    async docMay(deviceId) { const d = may.get(deviceId); return d ? { ...d, tenantHoatDong: tenantHoatDong(d.tenantId) } : null; },
    async dungNonce({ deviceId, nonce: n, now, hetHan }) {
      const k = `${deviceId}:${n}`;
      if ((nonce.get(k) ?? 0) > now) return false;
      nonce.set(k, hetHan);
      return true;
    },
    /** Máy có gửi lượt gọi đã ký nào từ `sau` trở đi không (mỗi lượt để lại một nonce sống NONCE_SONG_MS). */
    async mayConGoi({ deviceId, sau }) { return [...nonce].some(([k, h]) => k.startsWith(`${deviceId}:`) && h >= sau + NONCE_SONG_MS); },
    async ghiNhip({ deviceId, phienBan, khaNang, llm, now }) {
      const d = may.get(deviceId);
      Object.assign(d, { phienBan, khaNang, nhipLuc: now, ...(llm !== undefined ? { llm } : {}) });
    },

    async taoTaiKhoan({ tenantId, channelId = null, nenTang, ten = null }) {
      const t = { id: id(), tenantId, channelId, nenTang, ten, bat: false, deviceId: null, epoch: 0, hetHan: 0, phien: null, qr: null };
      tk.set(t.id, t);
      return t.id;
    },
    async datBat({ tenantId, accountId, bat }) {
      const t = cuaDn(accountId, tenantId); if (!t) return false;
      if (t.bat && !bat) { boQuyen(t); t.epoch += 1; }
      t.bat = bat;
      return true;
    },
    async dsTaiKhoan(tenantId) { return [...tk.values()].filter((t) => t.tenantId === tenantId).map((t) => ({ ...t })); },
    /** Báo cáo tới muộn không đè báo cáo mới: so (lease_epoch, seq). */
    async ghiPhien({ accountId, epoch, seq, phien }) { const t = tk.get(accountId); if (t && moiHon(t.phienThuTu, epoch, seq)) Object.assign(t, { phien, phienThuTu: [epoch, seq] }); },
    async ghiQr({ accountId, epoch, seq, qr }) { const t = tk.get(accountId); if (t && moiHon(t.qrThuTu, epoch, seq)) Object.assign(t, { qr, qrThuTu: [epoch, seq] }); },
    async choQr({ tenantId, accountId, luc }) { const t = cuaDn(accountId, tenantId); if (t) t.qr = { ma: 'PREPARING', luc }; },
    async xinQuyen({ deviceId, tenantId, accountId, now, hetHan }) {
      if (may.get(deviceId)?.trangThai !== 'ACTIVE') return { loi: 'DEVICE_REVOKED' };
      const t = cuaDn(accountId, tenantId);
      if (!t) return { loi: 'NOT_FOUND' };
      if (!t.bat) return { loi: 'DISABLED' };
      if (t.deviceId && t.deviceId !== deviceId && t.hetHan > now) return { loi: 'LEASE_HELD', hetHan: t.hetHan };
      if (t.deviceId !== deviceId) {
        boQuyen(t); t.epoch += 1; t.deviceId = deviceId;
        quyen.push({ accountId, epoch: t.epoch, deviceId });
      }
      t.hetHan = hetHan;
      return { epoch: t.epoch };
    },

    async luuSuKien({ deviceId, tenantId, ds, now }) {
      const mat = new Set(); const la = [];
      for (const e of ds) {
        const t = cuaDn(e.accountId, tenantId);
        if (!t) la.push(e.eventId);
        else if (e.late ? !quyen.some((q) => q.accountId === t.id && q.epoch === e.epoch && q.deviceId === deviceId) : !dangGiu(t, deviceId, e.epoch)) { if (e.late) la.push(e.eventId); else mat.add(t.id); }
      }
      if (mat.size) return { mat: [...mat] };
      const luu = [];
      for (const e of ds) {
        if (la.includes(e.eventId)) continue;
        const cu = suKien.find((x) => x.sk.accountId === e.accountId && x.sk.eventId === e.eventId);
        if (cu) { luu.push({ id: cu.id, eventId: e.eventId, moi: false }); continue; }
        const h = { id: id(), sk: e, xong: false, lanThu: 0, giuDen: 0, luc: now };
        suKien.push(h); luu.push({ id: h.id, eventId: e.eventId, moi: true });
      }
      return { luu, la };
    },
    async nhanXuLy({ ids, now }) {
      const ra = suKien.filter((h) => !h.xong && h.lanThu < TOI_DA_LAN_THU && h.giuDen <= now && (!ids || ids.includes(h.id)));
      for (const h of ra) { h.giuDen = now + GIU_XU_LY_MS; h.lanThu += 1; }
      return ra.map((h) => ({ id: h.id, sk: h.sk, taiKhoan: { ...tk.get(h.sk.accountId) } }));
    },
    async xongXuLy(i) { suKien.find((h) => h.id === i).xong = true; },
    async loiXuLy({ id: i, now }) { const h = suKien.find((x) => x.id === i); h.giuDen = now + 30_000 * h.lanThu; },

    async xepViec({ tenantId, accountId, type, payload, hetHan, khoa }) {
      if (!cuaDn(accountId, tenantId)) return null;
      const cu = [...viec.values()].find((v) => v.khoa === khoa); if (cu) return cu.id;
      const v = { id: id(), tenantId, accountId, type, payload, hetHan, khoa, trangThai: 'PENDING', epoch: null, giaoLuc: null, maTin: null, loi: null };
      viec.set(v.id, v);
      return v.id;
    },
    async docViec(i) { const v = viec.get(i); return v ? { ...v } : null; },
    async layViec({ deviceId, tenantId, now, toiDa }) {
      if (may.get(deviceId)?.trangThai !== 'ACTIVE') return { thuHoi: true, viec: [] };
      const ra = [];
      for (const v of [...viec.values()].sort((a, b) => a.id - b.id)) {
        const t = cuaDn(v.accountId, tenantId);
        if (ra.length >= toiDa) break;
        if (!t || !t.bat || t.deviceId !== deviceId || t.hetHan <= now || v.hetHan <= now) continue;
        if (v.trangThai === 'PENDING' || (v.trangThai === 'DELIVERED' && v.epoch === t.epoch && v.giaoLuc <= now - giaoLaiMs)) {
          v.lanDauLuc ??= now;
          Object.assign(v, { trangThai: 'DELIVERED', epoch: t.epoch, giaoLuc: now });
          ra.push({ id: v.id, accountId: v.accountId, epoch: v.epoch, type: v.type, payload: v.payload, hetHan: v.hetHan });
        }
      }
      return { viec: ra };
    },
    async nhanKetQua({ deviceId, tenantId, ds }) {
      const mat = new Set();
      for (const a of ds) { const t = cuaDn(a.accountId, tenantId); if (!t || !dangGiu(t, deviceId, a.epoch)) mat.add(a.accountId); }
      if (mat.size) return { mat: [...mat] };
      return {
        ketQua: ds.map((a) => {
          const v = viec.get(a.commandId);
          if (!v || v.accountId !== a.accountId || v.epoch !== a.epoch) return { commandId: a.commandId, status: 'NOT_FOUND' };
          const moi = trangThaiSauAck(v.trangThai, a.status);
          if (moi) Object.assign(v, { trangThai: moi, maTin: a.maTin ?? v.maTin, loi: a.loi });
          return { commandId: v.id, status: v.trangThai };
        }),
      };
    },
    async khopVong({ accountId, commandId, threadId, text, maTin, luc }) {
      const ds = [...viec.values()].filter((v) => v.accountId === accountId && v.type === 'message.send');
      const theoMa = ds.find((v) => v.maTin === maTin); if (theoMa) return theoMa.id;
      const mo = ds.filter((v) => ['DELIVERED', 'UNKNOWN'].includes(v.trangThai));
      const chu = chuanChu(text);
      const hop = commandId ? mo.filter((v) => v.id === commandId)
        : chu ? mo.filter((v) => v.payload.thread_id === threadId && chuanChu(v.payload.text) === chu && luc >= v.lanDauLuc - 5000 && luc <= v.giaoLuc + CUA_SO_VONG_MS) : [];
      if (hop.length !== 1) return null;
      Object.assign(hop[0], { trangThai: 'SENT', maTin });
      return hop[0].id;
    },

    /** Theo doanh nghiệp, hoặc đúng một máy (deviceId). Không nêu cái nào ⇒ null. */
    async chonMayLlm({ tenantId = null, deviceId = null, model = null, now }) {
      if (tenantId == null && deviceId == null) return null;
      const ungVien = [...may.values()]
        .filter((d) => (tenantId == null || d.tenantId === tenantId) && (deviceId == null || d.id === deviceId) && d.trangThai === 'ACTIVE' && d.nhipLuc != null && now - d.nhipLuc < MAY_LLM_SONG_MS && d.khaNang?.includes('llm.chat') && d.llm?.ready === true)
        .filter((d) => !model || !d.llm.models?.length || d.llm.models.includes(model))
        .sort((a, b) => (a.llm.active ?? 0) - (b.llm.active ?? 0) || b.nhipLuc - a.nhipLuc);
      const d = ungVien[0];
      return d ? { id: d.id, tenantId: d.tenantId, llm: d.llm } : null;
    },
    async xepViecLlm({ tenantId, deviceId, payload, hetHan, khoa }) {
      const d = may.get(deviceId);
      if (!d || d.tenantId !== tenantId || d.trangThai !== 'ACTIVE') return null;
      const cu = [...viecLlm.values()].find((j) => j.khoa === khoa);
      if (cu) return cu.id;
      const j = { id: id(), tenantId, deviceId, khoa, payload, hetHan, status: 'PENDING', response: null, errorCode: null, error: null, latencyMs: null, deliveredAt: null, finishedAt: null };
      viecLlm.set(j.id, j);
      return j.id;
    },
    async docViecLlm(i) { const j = viecLlm.get(i); return j ? { ...j } : null; },
    /** Rút việc còn đúng trạng thái đã thấy. false = máy vừa nhận hoặc vừa trả lời. */
    async huyViecLlm({ id: i, tuTrangThai, now }) {
      const j = viecLlm.get(i);
      if (!j || j.status !== tuTrangThai) return false;
      Object.assign(j, { status: 'EXPIRED', errorCode: 'OFFLINE', finishedAt: now });
      return true;
    },
    async layViecLlm({ deviceId, tenantId, now, toiDa = 8 }) {
      if (may.get(deviceId)?.trangThai !== 'ACTIVE') return { thuHoi: true, viec: [] };
      const ra = [];
      for (const j of [...viecLlm.values()].sort((a, b) => a.id - b.id)) {
        if (ra.length >= toiDa) break;
        if (j.tenantId !== tenantId || j.deviceId !== deviceId || j.hetHan <= now) continue;
        if (j.status !== 'PENDING' && !(j.status === 'DELIVERED' && j.deliveredAt <= now - LLM_GIAO_LAI_MS)) continue;
        j.status = 'DELIVERED'; j.deliveredAt = now;
        ra.push({ id: j.id, payload: j.payload, hetHan: j.hetHan });
      }
      return { viec: ra };
    },
    async nhanKetQuaLlm({ deviceId, tenantId, kq, now }) {
      const j = viecLlm.get(kq.jobId);
      if (!j || j.tenantId !== tenantId || j.deviceId !== deviceId) return null;
      if (j.status === 'DELIVERED') {
        Object.assign(j, { status: kq.status, response: kq.response, errorCode: kq.errorCode, error: kq.error, latencyMs: kq.latencyMs, finishedAt: now });
      }
      return { ...j };
    },

    async luuTep(t) { tep.set(t.ma, t); },
    async docTep({ ma: m, tenantId, now }) { const t = tep.get(m); return t && t.tenantId === tenantId && t.hetHan > now ? t.url : null; },
    async don(now) {
      for (const [k, h] of nonce) if (h <= now) nonce.delete(k);
      for (const [k, t] of tep) if (t.hetHan <= now) tep.delete(k);
      for (const v of viec.values()) {
        if (v.trangThai === 'PENDING' && v.hetHan <= now) v.trangThai = 'EXPIRED';
        if (v.trangThai === 'DELIVERED' && v.hetHan + CHO_ACK_MS <= now) v.trangThai = 'UNKNOWN';
      }
      for (const j of viecLlm.values()) {
        if (j.status === 'PENDING' && j.hetHan <= now) j.status = 'EXPIRED';
        if (j.status === 'DELIVERED' && j.hetHan <= now) Object.assign(j, { status: 'FAILED', errorCode: 'TIMEOUT', error: 'Quá hạn chờ phản hồi mô hình', finishedAt: now });
      }
    },
    demSuKien: async () => suKien.length,
  };
}
