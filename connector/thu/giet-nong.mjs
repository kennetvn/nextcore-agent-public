// Tắt nóng (SIGKILL) tiến trình Connector thật nhiều lần trong lúc tin vào và việc gửi đang chạy, rồi đếm mất và đôi.
//   node connector/thu/giet-nong.mjs [số vòng] [--quen]     --quen = ĐỐI CHỨNG: sau mỗi lần chết trả sổ về lúc mới ghép
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as cho } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { moMayChuGia } from './may-chu-gia.mjs';

const CHAY = fileURLToPath(new URL('../chay.mjs', import.meta.url));

export async function chayGietNong({ vong = 4, quen = false } = {}) {
  const goc = mkdtempSync(join(tmpdir(), 'nc-giet-')); const duLieu = join(goc, 'd'); const khoa = join(goc, 'khoa'); writeFileSync(khoa, randomBytes(32).toString('hex'));
  const mc = await moMayChuGia(); let con = null;
  const env = { ...process.env, NC_DU_LIEU: duLieu, NC_KHOA_TEP: khoa, NC_BO_NOI_GIA: mc.urlNt, NC_CHO_HTTP: '1', NC_MAY_CHU: mc.url };
  const goi = (...a) => { const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', CHAY, ...a], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); p.ra = ''; p.stdout.on('data', (d) => { p.ra += d; }); p.stderr.on('data', (d) => { p.ra += d; }); p.het = new Promise((ok) => { p.on('exit', ok); }); return p; };
  try {
    const g = goi('ghep', await mc.taoMa(), '--ten', 'thu'); if ((await g.het) !== 0) throw new Error(g.ra);
    await mc.xacNhan(g.ra); await mc.batNick(); const banDau = join(goc, 'ban-dau'); cpSync(duLieu, banDau, { recursive: true });
    mc.batBom({ tranViec: vong * 15 });
    for (let i = 0; i < vong; i++) {
      con = goi('chay'); await cho(900 + Math.random() * 700);
      con.kill('SIGKILL'); await con.het;
      if (quen) { rmSync(duLieu, { recursive: true, force: true }); cpSync(banDau, duLieu, { recursive: true }); }
    }
    await mc.ngungBom(); con = goi('chay');
    return { vong, ...(await mc.demHet()) };
  } finally {
    if (con && con.exitCode === null) { con.kill('SIGKILL'); await con.het; }
    await mc.dong(); rmSync(goc, { recursive: true, force: true });
  }
}

if (existsSync(process.argv[1] ?? '') && import.meta.filename === realpathSync(process.argv[1])) console.log(JSON.stringify(await chayGietNong({ vong: Number(process.argv[2] ?? 4), quen: process.argv.includes('--quen') })));
