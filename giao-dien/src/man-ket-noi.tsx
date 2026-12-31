import { useCallback, useEffect, useState } from 'react';
import { BrandLogo, Icon } from './components/Icons';
import { Dong, HoiLai, The, useLuu, type Toast } from './components/ket-noi/khung';
import { MayCuaBan } from './components/ket-noi/may-cua-ban';
import { QrCanvas } from './components/QrCanvas';
import { addConnectorNick, getConnector, getKetNoi, nickAction, toggleConnectorNick } from './lib/crm-api';
import type { ConnectorNick, ConnectorQr } from './lib/types';

const DN = 1;
const TINH_TRANG: Record<ConnectorNick['phien']['trangThai'], readonly ['ok' | 'bad' | 'wait' | 'skip', string]> = {
  TRUC_TUYEN: ['ok', 'Đang chạy'],
  DANG_NOI: ['wait', 'Đang nối'],
  MAT_KET_NOI: ['bad', 'Mất kết nối'],
  CAN_DANG_NHAP: ['bad', 'Cần đăng nhập lại'],
  CHUA_DANG_NHAP: ['skip', 'Chưa đăng nhập'],
  NGHI_KHOA: ['bad', 'Có thể đã bị khoá'],
  NGHI_XAC_MINH: ['bad', 'Zalo đòi xác minh'],
};
const QR: Record<ConnectorQr['trangThai'], readonly [string, string]> = {
  DANG_TAO: ['Đang lấy mã từ Zalo', 'Thường mất 3 đến 10 giây.'],
  CHO_QUET: ['Quét để đăng nhập', 'Mở Zalo trên điện thoại của nick này, bấm biểu tượng quét mã rồi xác nhận.'],
  DA_QUET: ['Điện thoại đã quét mã', 'Bấm Đăng nhập trên điện thoại để hoàn tất.'],
  HET_HAN: ['Mã đã hết hạn', 'Lấy mã mới rồi quét lại.'],
  TU_CHOI: ['Điện thoại đã từ chối', 'Lấy mã mới rồi quét lại.'],
  LOI: ['Chưa đăng nhập được', 'Lấy mã mới rồi thử lại.'],
};
const dangChoQr = (n: ConnectorNick) => n.qr !== null && ['DANG_TAO', 'CHO_QUET', 'DA_QUET'].includes(n.qr.trangThai);

export function KetNoiView({ onToast }: { onToast: Toast }) {
  const [nick, setNick] = useState<ConnectorNick[] | null>(null);
  const [so, setSo] = useState(0);
  const [loi, setLoi] = useState<string | null>(null);
  const [mo, setMo] = useState<string | null>(null);
  const [nhip, setNhip] = useState(0);

  const tai = useCallback(async () => {
    try {
      const [cn, kn] = await Promise.all([getConnector(DN), getKetNoi(DN)]);
      setNick(cn.nick);
      setSo(kn.channels.find((k) => k.type === 'WEB_CHAT')?.hoiThoai7Ngay ?? 0);
      setLoi(null);
    } catch (e) {
      setLoi(e instanceof Error ? e.message : 'Chưa tải được danh sách kênh');
    }
  }, []);
  const gap = (nick ?? []).some((n) => dangChoQr(n) || (n.bat && n.phien.trangThai === 'DANG_NOI'));
  useEffect(() => {
    void tai();
    const t = setInterval(() => void tai(), gap ? 2500 : 15_000);
    return () => clearInterval(t);
  }, [tai, gap, nhip]);

  const doiMo = (khoa: string) => setMo((c) => (c === khoa ? null : khoa));
  return (
    <>
      <div className="kn-dt">
        <h1>Kết nối</h1>
        <p>Nơi khách nhắn tin cho bạn</p>
        <button type="button" className="ms-btn ms-btn--sm" onClick={() => setNhip((n) => n + 1)}>
          <Icon name="refresh" />
          <span>Làm mới</span>
        </button>
      </div>
      <div className="kn">
        <div className="kn-luoi">
          <The
            ten="Kênh"
            nut={
              <button type="button" className="ms-btn ms-btn--sm" aria-expanded={mo === 'them'} onClick={() => doiMo('them')}>
                <Icon name="plus" />
                <span>Thêm nick Zalo</span>
              </button>
            }
          >
            {mo === 'them' && (
              <div className="kn-mo">
                <ThemNick
                  onToast={onToast}
                  onXong={(id) => {
                    setMo(id);
                    void tai();
                  }}
                />
              </div>
            )}
            {loi && (
              <div className="kn-trong" role="alert">
                <b>Chưa tải được danh sách kênh</b>
                <span>{loi}</span>
                <button type="button" className="ms-btn ms-btn--sm" onClick={() => void tai()}>
                  Tải lại
                </button>
              </div>
            )}
            <ul className="kn-ds" aria-busy={!nick && !loi}>
              <Dong dau={<Icon name="globe" />} ten="Web chat" phu={`${so} hội thoại trong 7 ngày`} mau="ok" chu="Đang chạy" mo={mo === 'web'} onMo={() => doiMo('web')}>
                <p>
                  Nhắn thử ở trang <a href="/thu">/thu</a>. Khung chat trên website của bạn gọi các đường <code>/api/chat</code>; website ở tên miền khác thì khai tên miền đó trong biến <code>NGUON_CHO_PHEP</code>.
                </p>
              </Dong>
              {(nick ?? []).map((n) => (
                <DongNick key={n.id} n={n} mo={mo === n.id} onMo={() => doiMo(n.id)} onToast={onToast} onTai={() => void tai()} />
              ))}
            </ul>
          </The>
          <MayCuaBan tenantId={DN} nhip={nhip} onToast={onToast} />
        </div>
      </div>
    </>
  );
}

function ThemNick({ onToast, onXong }: { onToast: Toast; onXong: (id: string) => void }) {
  const [ten, setTen] = useState('');
  const [hieu, setHieu] = useState(false);
  const [thieu, setThieu] = useState(false);
  const { busy, luu } = useLuu(onToast, () => {});
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!hieu) return setThieu(true);
        void luu(async () => onXong((await addConnectorNick(DN, ten.trim() || 'Zalo cá nhân')).id), 'Đã thêm nick, đang tắt', 'Chưa thêm được nick');
      }}
    >
      <p>
        <b>Zalo không cho phép tự động hoá nick cá nhân và có thể hạn chế hoặc khoá tài khoản.</b> Đừng dùng nick bạn không thể mất. Nick chạy trên máy đã ghép ở mục Máy của bạn, thêm xong vẫn tắt cho tới khi bạn bật.
      </p>
      <label className="ms-field">
        <span className="ms-field__label">Tên để bạn nhận ra nick (không bắt buộc)</span>
        <input className="ms-input" value={ten} maxLength={80} placeholder="Ví dụ: Bán hàng ca ngày" onChange={(e) => setTen(e.target.value)} />
      </label>
      <label className="cn-tick">
        <input
          type="checkbox"
          checked={hieu}
          aria-invalid={thieu || undefined}
          onChange={(e) => {
            setHieu(e.target.checked);
            setThieu(false);
          }}
        />
        <span>Tôi hiểu đây không phải cách nối chính thức và Zalo có thể khoá nick này.</span>
      </label>
      {thieu && (
        <p className="kn-loi" role="alert">
          Đánh dấu ô xác nhận ở trên rồi bấm lại.
        </p>
      )}
      <div className="kn-nut">
        <button type="submit" className="ms-btn" disabled={busy}>
          Thêm nick
        </button>
      </div>
    </form>
  );
}

function DongNick({ n, mo, onMo, onToast, onTai }: { n: ConnectorNick; mo: boolean; onMo: () => void; onToast: Toast; onTai: () => void }) {
  const [hoi, setHoi] = useState(false);
  const { busy, luu } = useLuu(onToast, onTai);
  const ten = n.ten ?? 'Zalo cá nhân';
  const [mau, chu] = n.bat ? TINH_TRANG[n.phien.trangThai] : (['skip', 'Đang tắt'] as const);
  const chay = n.phien.trangThai === 'TRUC_TUYEN' || n.phien.trangThai === 'DANG_NOI';
  const lam = (viec: Parameters<typeof nickAction>[2], ok: string) => void luu(() => nickAction(DN, n.id, viec), ok, 'Chưa gửi được lệnh tới máy');
  return (
    <Dong
      dau={<BrandLogo name="zalo" />}
      ten={ten}
      phu={n.mayDangChay ? 'Zalo cá nhân, chạy trên máy của bạn' : 'Zalo cá nhân, chưa có máy chạy'}
      mau={mau}
      chu={chu}
      can={n.bat && mau === 'bad'}
      agent={
        <button type="button" className="p3-gat" role="switch" aria-checked={n.bat} aria-label={`Bật ${ten}`} disabled={busy} onClick={() => void luu(() => toggleConnectorNick(DN, n.id, !n.bat), n.bat ? `Đã tắt ${ten}` : `Đã bật ${ten}`, 'Chưa đổi được')}>
          <i />
        </button>
      }
      mo={mo}
      onMo={onMo}
    >
      {n.bat && n.phien.lyDo && <p>{n.phien.lyDo}</p>}
      {n.qr && dangChoQr(n) ? (
        <div className={n.qr.trangThai === 'CHO_QUET' && n.qr.anh ? 'kn-qr' : 'kn-qr kn-qr--chu'}>
          {n.qr.trangThai === 'CHO_QUET' && n.qr.anh && <QrCanvas dataUrl={n.qr.anh} label={`Mã QR đăng nhập Zalo của ${ten}`} />}
          <div>
            <div role="status">
              <b>{QR[n.qr.trangThai][0]}</b>
              <p>{QR[n.qr.trangThai][1]}</p>
            </div>
            <button type="button" className="ms-btn ms-btn--sm" disabled={busy} onClick={() => lam('huy-dang-nhap', '')}>
              Huỷ
            </button>
          </div>
        </div>
      ) : !n.bat ? (
        <p>Gạt công tắc để bật nick. Bật xong mới lấy được mã QR.</p>
      ) : hoi ? (
        <HoiLai cau={`Đăng xuất ${ten}? Nick ngừng nhận và gửi tin cho tới khi quét mã lại.`} dongY="Đăng xuất nick" busy={busy} onDongY={() => { setHoi(false); lam('dang-xuat', 'Đã gửi lệnh đăng xuất'); }} onThoi={() => setHoi(false)} />
      ) : chay ? (
        <button type="button" className="ms-btn ms-btn--sm ms-btn--danger" onClick={() => setHoi(true)}>
          Đăng xuất nick
        </button>
      ) : (
        <>
          {n.qr && (
            <p role="status">
              {QR[n.qr.trangThai][0]}. {n.qr.lyDo ?? QR[n.qr.trangThai][1]}
            </p>
          )}
          <button type="button" className="ms-btn ms-btn--sm" disabled={busy} onClick={() => lam('dang-nhap', '')}>
            Lấy mã QR đăng nhập
          </button>
        </>
      )}
    </Dong>
  );
}
