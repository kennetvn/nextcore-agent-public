// Kho SQLite phải qua đúng bộ kiểm tuân thủ giao thức mà kho trong bộ nhớ qua, và giữ được dữ liệu qua lần mở lại.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { kiemTuanThu } from '../api/lib/connector/kiem-tuan-thu.mjs';
import { taoMoiTruong } from '../api/lib/connector/moi-truong-thu.mjs';
import { taoKhoConnector } from './kho-connector.mjs';

for (const c of kiemTuanThu(() => { const db = new DatabaseSync(':memory:'); return taoMoiTruong({ kho: taoKhoConnector(db), dong: async () => db.close() }); })) test(`SQLite · ${c.ten}`, c.chay);

test('mở lại tệp: sự kiện cũ vẫn khử trùng, nội dung đã xử lý không còn trên đĩa, lỗi giữa chừng không ghi dở', async () => {
  const d = mkdtempSync(join(tmpdir(), 'kho-cn-')); const duong = join(d, 'x.db');
  try {
    let db = new DatabaseSync(duong); let k = taoKhoConnector(db);
    await k.taoMaGhep({ tenantId: 1, userId: 'u', bamMa: 'b', now: 1, hetHan: 100 });
    const { deviceId } = await k.ghepMay({ bamMa: 'b', now: 2, may: { khoaCongKhai: 'k', ten: 't', os: 'linux', phienBan: '1.0.0' } });
    db.prepare("UPDATE cn_may SET trang_thai = 'ACTIVE'").run();
    const tk = await k.taoTaiKhoan({ tenantId: 1, nenTang: 'ZALO_PERSONAL' }); await k.datBat({ tenantId: 1, accountId: tk, bat: true });
    const { epoch } = await k.xinQuyen({ deviceId, tenantId: 1, accountId: tk, now: 3, hetHan: 1000 });
    const sk = { eventId: 'ev_1', accountId: tk, epoch, seq: 1, luc: 3, type: 'message.received', late: false, data: { message: { text: 'noi-dung-rieng' } } };
    const gui = (ds) => k.luuSuKien({ deviceId, tenantId: 1, ds, now: 4 });
    const [h] = (await gui([sk])).luu; assert.equal(h.moi, true); await k.xongXuLy(h.id);
    await assert.rejects(gui([{ ...sk, eventId: 'ev_2' }, { ...sk, eventId: 'ev_3', data: { x: 1n } }])); assert.equal(await k.demSuKien(), 1);
    db.close(); db = new DatabaseSync(duong); k = taoKhoConnector(db);
    assert.deepEqual((await gui([sk])).luu, [{ id: h.id, eventId: 'ev_1', moi: false }]); assert.equal(db.prepare('SELECT count(*) n FROM cn_su_kien WHERE sk IS NOT NULL').get().n, 0);
    db.close();
  } finally { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); }
});
