// Tự chạy theo người dùng, không cần quyền quản trị, không hiện cửa sổ.
//   Windows: tác vụ hẹn giờ chạy lúc đăng nhập, mỗi phút xem lại một lần và chỉ mở khi chưa chạy. Máy chặn tác vụ hẹn giờ thì dùng khoá Run.
//   macOS: LaunchAgent, launchd tự mở lại khi tiến trình chết.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { CO_NODE, MAC, WIN, goiHe } from './chung.mjs';
import { maNguoiDung } from './khoa-may.mjs';

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; const GO_CAI = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const conhost = () => join(process.env.SystemRoot, 'System32', 'conhost.exe');
const thamSoWin = (p) => ['--headless', p.node, ...CO_NODE, p.khoiDong];
const nhanMac = (ten) => `nc-connector.${ten.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
const tepMac = (ten) => join(homedir(), 'Library', 'LaunchAgents', `${nhanMac(ten)}.plist`);

export function xmlTacVu({ sid, lenh, thamSo, thuMuc }) {
  const lap = '<Repetition><Interval>PT1M</Interval></Repetition>';
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<RegistrationInfo><Description>Giữ NextCore Connector chạy nền cho tài khoản này.</Description></RegistrationInfo>
<Triggers><LogonTrigger>${lap}<UserId>${sid}</UserId></LogonTrigger><TimeTrigger>${lap}<StartBoundary>2026-01-01T00:00:00</StartBoundary></TimeTrigger></Triggers>
<Principals><Principal id="A"><UserId>${sid}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Priority>7</Priority></Settings>
<Actions Context="A"><Exec><Command>${xml(lenh)}</Command><Arguments>${xml(thamSo)}</Arguments><WorkingDirectory>${xml(thuMuc)}</WorkingDirectory></Exec></Actions>
</Task>`;
}
export function plist({ nhan, thamSo, thuMuc }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${xml(nhan)}</string>
<key>ProgramArguments</key><array>${thamSo.map((x) => `<string>${xml(x)}</string>`).join('')}</array>
<key>WorkingDirectory</key><string>${xml(thuMuc)}</string>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>10</integer>
<key>ProcessType</key><string>Background</string>
<key>Umask</key><integer>63</integer>
</dict></plist>
`;
}

const mienMac = () => `gui/${userInfo().uid}`;
/** Trả cách đã đăng ký: TAC_VU · RUN · LAUNCHD. */
export function dangKy({ ten, p, cach = null }) {
  if (MAC) {
    const f = tepMac(ten); mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, plist({ nhan: nhanMac(ten), thamSo: [p.node, ...CO_NODE, p.khoiDong], thuMuc: p.goc }), { mode: 0o644 });
    return 'LAUNCHD';
  }
  if (!WIN) throw new Error('TU_CHAY: chỉ hỗ trợ Windows và macOS');
  const thamSo = thamSoWin(p).map((x, i) => (i === 1 || i === 2 + CO_NODE.length ? `"${x}"` : x)).join(' ');
  if (cach !== 'RUN') {
    const f = join(p.duLieu, 'tac-vu.xml');
    writeFileSync(f, Buffer.from(`\ufeff${xmlTacVu({ sid: maNguoiDung(), lenh: conhost(), thamSo, thuMuc: p.goc })}`, 'utf16le'));
    try { if (goiHe('schtasks.exe', ['/create', '/tn', ten, '/xml', f, '/f']).ma === 0) return 'TAC_VU'; } finally { rmSync(f, { force: true }); }
  }
  const r = goiHe('reg.exe', ['add', RUN, '/v', ten, '/t', 'REG_SZ', '/d', `"${conhost()}" ${thamSo}`, '/f']);
  if (r.ma !== 0) throw new Error(`TU_CHAY: không đăng ký được (mã ${r.ma})`);
  return 'RUN';
}

export function dangKyGoCai({ ten, p, ban }) {
  if (!WIN) return;
  const khoa = `${GO_CAI}\\${ten}`; const dat = (k, v, kieu = 'REG_SZ') => goiHe('reg.exe', ['add', khoa, '/v', k, '/t', kieu, '/d', String(v), '/f']);
  dat('DisplayName', ten); dat('DisplayVersion', ban); dat('Publisher', 'NextCore'); dat('InstallLocation', p.goc); dat('NoModify', 1, 'REG_DWORD'); dat('NoRepair', 1, 'REG_DWORD');
  dat('UninstallString', `"${join(process.env.SystemRoot, 'System32', 'cmd.exe')}" /c ""${p.lenh}" go --hoi"`);
}

export function chayNen({ ten, p, cach }) {
  if (cach === 'LAUNCHD') {
    if (goiHe('/bin/launchctl', ['print', `${mienMac()}/${nhanMac(ten)}`]).ma === 0) return goiHe('/bin/launchctl', ['kickstart', `${mienMac()}/${nhanMac(ten)}`]).ma === 0;
    return goiHe('/bin/launchctl', ['bootstrap', mienMac(), tepMac(ten)]).ma === 0;
  }
  if (cach === 'TAC_VU') return goiHe('schtasks.exe', ['/run', '/tn', ten]).ma === 0;
  spawn(conhost(), thamSoWin(p), { detached: true, stdio: 'ignore', windowsHide: true, cwd: p.goc }).unref();
  return true;
}

/** Còn mục tự chạy nào mang tên này không. */
export function coDangKy(ten) {
  if (MAC) return existsSync(tepMac(ten)) ? 'LAUNCHD' : null;
  if (goiHe('schtasks.exe', ['/query', '/tn', ten]).ma === 0) return 'TAC_VU';
  return goiHe('reg.exe', ['query', RUN, '/v', ten]).ma === 0 ? 'RUN' : null;
}
export function goDangKy(ten) {
  if (MAC) { goiHe('/bin/launchctl', ['bootout', `${mienMac()}/${nhanMac(ten)}`]); rmSync(tepMac(ten), { force: true }); return; }
  if (!WIN) return;
  goiHe('schtasks.exe', ['/delete', '/tn', ten, '/f']); goiHe('reg.exe', ['delete', RUN, '/v', ten, '/f']); goiHe('reg.exe', ['delete', `${GO_CAI}\\${ten}`, '/f']);
  if (coDangKy(ten)) throw new Error('TU_CHAY: chưa gỡ được mục tự chạy');
}
