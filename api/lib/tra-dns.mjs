// Phân giải tên miền do người ngoài nhập (công cụ HTTP của Agent, nạp tri thức, xem trước link). Không tự chặn IP: nơi gọi kiểm rồi mới nối.
// Không dùng dns.lookup: getaddrinfo không huỷ được và chỉ có hai luồng cho cả tiến trình, nên vài tên miền có DNS im lặng là mọi lần phân giải
// khác (gọi mô hình, gửi tin) phải xếp hàng tới 20 giây. c-ares không đọc /etc/hosts, mà máy chủ khai tên miền của mình ở đó, nên đọc trước ở đây.
import { Resolver } from 'node:dns';
import { readFile } from 'node:fs';
import { isIP } from 'node:net';

const HAN_DNS_MS = 2_500;

/** Địa chỉ của `host` trong nội dung tệp hosts. Thuần. */
export function docHosts(chu, host) {
  const ten = String(host).toLowerCase().replace(/\.$/, ''); const ra = [];
  for (const dong of String(chu).split('\n')) {
    const [ip, ...ds] = dong.replace(/#.*/, '').trim().split(/\s+/);
    if (isIP(ip) && ds.some((x) => x.toLowerCase() === ten)) ra.push({ address: ip, family: isIP(ip) });
  }
  return ra;
}

/** Cùng dạng dns.lookup với all: true, IPv4 trước. Mỗi máy chủ DNS được một phần tư hạn rồi hỏi máy kế; hết `hanMs` thì huỷ câu hỏi. */
export function traDns(host, _opts, xong, { mayChu = null, hanMs = HAN_DNS_MS, hosts = '/etc/hosts' } = {}) {
  const tra = (ds) => xong(null, ds.sort((a, b) => a.family - b.family));
  readFile(hosts, 'utf8', (loiTep, chu) => {
    const co = loiTep ? [] : docHosts(chu, host); if (co.length) return tra(co);
    const r = new Resolver({ timeout: Math.ceil(hanMs / 4), tries: 2 }); if (mayChu) r.setServers(mayChu);
    const hen = setTimeout(() => r.cancel(), hanMs); const ra = []; let con = 2; let loi = null;
    const nhan = (family) => (err, ds) => {
      if (err) loi ??= err; else ra.push(...ds.map((address) => ({ address, family })));
      if (--con) return; clearTimeout(hen);
      if (ra.length) tra(ra); else xong(loi ?? Object.assign(new Error('Không có địa chỉ'), { code: 'ENOTFOUND' }));
    };
    r.resolve4(host, nhan(4)); r.resolve6(host, nhan(6));
  });
}
