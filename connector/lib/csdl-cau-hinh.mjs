// Cấu hình kết nối CSDL của một nick, nằm trong kho mã hoá trên máy khách. Dùng chung cho Docker (chay.mjs) và bản cài (nc-connector).
// Không bao giờ in mật khẩu, user hay host.

export function kiemMaNick(accountId) {
  if (!/^ca_[1-9]\d{0,14}$/.test(accountId ?? '')) throw new Error('MA_NICK: cần mã dạng ca_<số>');
  return accountId;
}

/** Chữ JSON → cấu hình đã kiểm. Gọi trước khi mở sổ, để nhập sai thì Connector không phải dừng. */
export function docCauHinhCsdl(tho) {
  let v; try { v = JSON.parse(String(tho).replace(/^\ufeff/, '').trim()); } catch { throw new Error('CAU_HINH_SAI: không phải JSON hợp lệ'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('CAU_HINH_SAI: cần đối tượng JSON');
  if (['sql', 'query', 'statement'].some((k) => k in v)) throw new Error('CHI_DOC_TU_CHOI: không chấp nhận trường SQL');
  const loai = String(v.loai ?? '').toLowerCase();
  if (!['mysql', 'postgres'].includes(loai)) throw new Error('CAU_HINH_SAI: loai phải là mysql hoặc postgres');
  if (!v.host || !v.user || !v.database) throw new Error('CAU_HINH_SAI: cần host, user, database');
  return { ...v, loai };
}

/** Đổi nguồn hoặc bảng thì bỏ ảnh chụp lần trước, để lần đồng bộ kế gửi lại từ đầu. */
export function ghiCauHinhCsdl(so, accountId, v) {
  const kho = so.khoNick(accountId); const cu = kho.doc() ?? {}; const truoc = cu.cauHinh;
  const doiNguon = truoc?.loai !== v.loai || truoc?.database !== v.database || truoc?.bang !== v.bang || JSON.stringify(truoc?.ghepCot ?? null) !== JSON.stringify(v.ghepCot ?? null);
  kho.ghi({ ...cu, cauHinh: v, ...(doiNguon ? { anhDaGui: {} } : {}) });
  return { ok: true, accountId, loai: v.loai, database: v.database, bang: v.bang ?? null, coMatKhau: !!v.password };
}

export function xemCauHinhCsdl(so, accountId) {
  const nho = so.khoNick(accountId).doc() ?? {}; const ch = nho.cauHinh;
  return ch ? { loai: ch.loai, database: ch.database, schema: ch.schema ?? null, bang: ch.bang ?? null, ghepCot: ch.ghepCot ?? null, lichPhut: ch.lichPhut ?? 15, coMatKhau: !!ch.password, lastSyncAt: nho.lastSyncAt ?? null, lastSyncCount: nho.lastSyncCount ?? 0 } : { chuaCauHinh: true };
}
