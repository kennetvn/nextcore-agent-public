import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DuLieuView, type SubTab } from './components/DuLieuView';
import { HopThuView } from './components/HopThuView';
import { Icon } from './components/Icons';
import { LlmView } from './components/LlmView';
import { QuyTrinhView } from './components/QuyTrinhView';
import { goiApi, LoiApi } from './lib/api';
import { conversationFromUrl } from './lib/deep-link';
import { followInbox, PRESENCE_EVENT } from './lib/live';
import type { TabAgent, ToastMsg } from './lib/types';
import { KetNoiView } from './man-ket-noi';

const MUC = [
  ['hop-thu', 'inbox', 'Hộp thư', '/'],
  ['ket-noi', 'plug', 'Kết nối', '/ket-noi'],
  ['quy-trinh', 'workflow', 'Quy trình', '/quy-trinh'],
  ['du-lieu', 'database', 'Dữ liệu', '/du-lieu'],
  ['llm', 'cpu', 'LLM', '/llm'],
] as const;
const DN = 1;
const KHOA_NEN = 'giao-dien';

type Phien = 'dang-kiem' | 'khach' | 'da-vao' | 'mat-noi';
type Nen = 'dark' | 'light';

const mucTuDuong = (duong: string): TabAgent => MUC.find(([, , , d]) => d === duong.replace(/(.)\/$/, '$1'))?.[0] ?? 'hop-thu';
const laDienThoai = () => matchMedia('(max-width: 720px)').matches;

function nenDaChon(): Nen {
  try {
    return localStorage.getItem(KHOA_NEN) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function App() {
  const [phien, setPhien] = useState<Phien>('dang-kiem');
  const [nen, setNen] = useState<Nen>(nenDaChon);

  const kiem = useCallback(async () => {
    try {
      await goiApi('/api/tk/me');
      setPhien('da-vao');
    } catch (e) {
      if (e instanceof LoiApi && e.status === 401) setPhien('khach');
      else setPhien((p) => (p === 'da-vao' ? p : 'mat-noi'));
    }
  }, []);

  useEffect(() => {
    void kiem();
    const khiHien = () => document.visibilityState === 'visible' && void kiem();
    document.addEventListener('visibilitychange', khiHien);
    return () => document.removeEventListener('visibilitychange', khiHien);
  }, [kiem]);

  useEffect(() => {
    document.documentElement.dataset.theme = nen;
    try {
      localStorage.setItem(KHOA_NEN, nen);
    } catch {
      /* trình duyệt chặn lưu thì lần sau về nền tối */
    }
  }, [nen]);

  if (phien === 'da-vao') return <Vo nen={nen} onDoiNen={() => setNen(nen === 'dark' ? 'light' : 'dark')} onRa={() => setPhien('khach')} />;
  return (
    <main className="ag-gate">
      <div className="ag-gate__card">
        <div className="ag-gate__brand">
          <Icon name="inbox" md />
          <h1 className="ag-gate__title">Hộp thư khách hàng</h1>
        </div>
        {phien === 'khach' ? (
          <DangNhap onVao={() => setPhien('da-vao')} />
        ) : (
          <>
            <p className="ag-status" role="status">
              {phien === 'dang-kiem' ? 'Đang kiểm tra phiên đăng nhập' : 'Chưa nối được máy chủ.'}
            </p>
            {phien === 'mat-noi' && (
              <div className="ag-gate__actions">
                <button type="button" className="ms-btn ms-btn--primary" onClick={() => void kiem()}>
                  Thử lại
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function DangNhap({ onVao }: { onVao: () => void }) {
  const [khoa, setKhoa] = useState('');
  const [loi, setLoi] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const vao = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setLoi(null);
    try {
      await goiApi('/api/tk/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ khoa }) });
      onVao();
    } catch (err) {
      setLoi(err instanceof Error ? err.message : 'Chưa đăng nhập được');
      setBusy(false);
    }
  };
  return (
    <form className="vo-dn" onSubmit={(e) => void vao(e)}>
      <p className="ag-gate__desc">
        Khoá quản trị được tạo ở lần chạy đầu. Xem khoá: <code>docker compose exec crm node may-chu/chay.mjs khoa</code>
      </p>
      <label className="ms-field">
        <span className="ms-field__label">Khoá quản trị</span>
        <input className="ms-input" type="password" value={khoa} onChange={(e) => setKhoa(e.target.value)} autoComplete="current-password" aria-invalid={loi ? true : undefined} required />
      </label>
      {loi && (
        <p className="ag-alert" role="alert">
          {loi}
        </p>
      )}
      <div className="ag-gate__actions">
        <button type="submit" className="ms-btn ms-btn--primary" disabled={busy || !khoa.trim()}>
          Đăng nhập
        </button>
      </div>
    </form>
  );
}

function Vo({ nen, onDoiNen, onRa }: { nen: Nen; onDoiNen: () => void; onRa: () => void }) {
  const [tab, setTab] = useState<TabAgent>(() => mucTuDuong(location.pathname));
  const [mucDuLieu, setMucDuLieu] = useState<SubTab>('san-pham');
  const [hoiThoai, setHoiThoai] = useState<number | null>(() => conversationFromUrl(location));
  const [nhip, setNhip] = useState(0);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const bao = useCallback((loai: ToastMsg['loai'], chu: string, nut?: ToastMsg['nut']) => {
    const id = Date.now() + Math.random();
    setToasts((ds) => [...ds.slice(-3), { id, loai, chu, nut }]);
    setTimeout(() => setToasts((ds) => ds.filter((t) => t.id !== id)), nut ? 8000 : 4000);
  }, []);
  const dongBao = (id: number) => setToasts((ds) => ds.filter((t) => t.id !== id));

  useEffect(
    () =>
      followInbox({
        onInbox: () => setNhip((n) => n + 1),
        onPresence: (id) => window.dispatchEvent(new CustomEvent(PRESENCE_EVENT, { detail: id })),
      }),
    [],
  );

  useEffect(() => {
    const khiLui = () => {
      setTab(mucTuDuong(location.pathname));
      setHoiThoai(conversationFromUrl(location));
    };
    window.addEventListener('popstate', khiLui);
    return () => window.removeEventListener('popstate', khiLui);
  }, []);

  const moHoiThoai = (id: number) => {
    const url = `/?hoi-thoai=${id}`;
    if (!laDienThoai() || conversationFromUrl(location)) history.replaceState(history.state, '', url);
    else history.pushState({ tuDanhSach: location.pathname === '/' }, '', url);
    setTab('hop-thu');
    setHoiThoai(id);
  };
  const dongHoiThoai = () => {
    if (history.state?.tuDanhSach) history.back();
    else {
      history.replaceState(null, '', '/');
      setHoiThoai(null);
    }
  };
  const sang = (toi: TabAgent, muc: SubTab = 'san-pham') => {
    if (toi === 'hop-thu' && tab === 'hop-thu') {
      if (hoiThoai !== null && laDienThoai()) dongHoiThoai();
      return;
    }
    setTab(toi);
    setMucDuLieu(muc);
    setHoiThoai(null);
    const duong = MUC.find(([ma]) => ma === toi)?.[3] ?? '/';
    if (location.pathname !== duong) history.pushState(null, '', duong);
  };
  const ra = async () => {
    try {
      await goiApi('/api/tk/logout', { method: 'POST' });
      onRa();
    } catch (e) {
      bao('bad', e instanceof Error ? e.message : 'Chưa đăng xuất được');
    }
  };
  const nutNen = (lop = '') => (
    <button type="button" className={`ms-btn ms-btn--ghost ag-vuong ${lop}`.trim()} aria-label="Đổi giao diện sáng/tối" onClick={onDoiNen}>
      <Icon name={nen === 'dark' ? 'sun' : 'moon'} />
    </button>
  );

  return (
    <>
      <a className="ag-skip" href="#ag-main">
        Bỏ qua tới nội dung
      </a>
      <div className="ag-shell">
        <aside className="ag-rail" aria-label="Điều hướng">
          <nav className="ag-nav" aria-label="Mục chính">
            {MUC.map(([ma, icon, chu]) => (
              <button key={ma} type="button" className="ag-rail__btn" aria-current={tab === ma ? 'page' : undefined} onClick={() => sang(ma)}>
                <Icon name={icon} md />
                <span>{chu}</span>
              </button>
            ))}
          </nav>
          <div className="ag-rail__foot">{nutNen()}</div>
        </aside>
        <header className="ag-top">
          <span>Hộp thư khách hàng</span>
          <div className="ag-top__right">
            <a className="ms-btn ms-btn--ghost ms-btn--sm" href="/thu" target="_blank" rel="noreferrer">
              <Icon name="globe" />
              <span>Nhắn thử</span>
            </a>
            {nutNen('ag-btn-mob-theme')}
            <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" aria-label="Đăng xuất" onClick={() => void ra()}>
              <Icon name="logout" />
              <span className="ag-mobile-hide">Đăng xuất</span>
            </button>
          </div>
        </header>
        <main className={`ag-main${tab === 'hop-thu' ? ' ag-main--inbox' : ''}`} id="ag-main" tabIndex={-1}>
          {tab === 'hop-thu' && (
            <HopThuView tenantId={DN} refreshKey={nhip} linkedConvId={hoiThoai} onLinkedTenant={() => {}} onOpenConv={moHoiThoai} onCloseConv={dongHoiThoai} onNavigate={sang} onToast={bao} />
          )}
          {tab === 'ket-noi' && <KetNoiView onToast={bao} />}
          {tab === 'quy-trinh' && <QuyTrinhView tenantId={DN} onToast={bao} />}
          {tab === 'du-lieu' && <DuLieuView tenantId={DN} initialTab={mucDuLieu} onToast={bao} />}
          {tab === 'llm' && <LlmView tenantId={DN} onNavigate={sang} onToast={bao} />}
        </main>
      </div>
      {toasts.length > 0 && (
        <div className="ag-toast-wrap" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`ms-toast ms-toast--${t.loai}`}>
              <Icon name={t.loai === 'ok' ? 'check' : 'warn'} />
              <span>{t.chu}</span>
              {t.nut && (
                <button
                  type="button"
                  className="ms-btn ms-btn--sm ag-toast-close"
                  onClick={() => {
                    dongBao(t.id);
                    t.nut?.lam();
                  }}
                >
                  {t.nut.chu}
                </button>
              )}
              <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm ag-toast-close" aria-label="Đóng thông báo" onClick={() => dongBao(t.id)}>
                <Icon name="x" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
