import { useCallback, useEffect, useState } from 'react';
import { BAN } from '../../lib/ban';
import { confirmDevice, createPairingCode, getConnector, revokeDevice } from '../../lib/crm-api';
import { nhanHeDieuHanh } from '../../lib/nhan';
import type { ConnectorMay, ConnectorRes, ConnectorTaiVe } from '../../lib/types';
import { fmtConLai, fmtLuc } from '../../lib/zalo-nick';
import { BrandLogo, Icon } from '../Icons';
import { Dong, HoiLai, The, useLuu, type Toast } from './khung';

const MAT_LIEN_LAC = 120_000;
const songMay = (m: ConnectorMay, bayGio: number) => Boolean(m.nhipLuc) && bayGio - (m.nhipLuc ?? 0) < MAT_LIEN_LAC;

export function MayCuaBan({ tenantId, nhip, onToast }: { tenantId: number; nhip: number; onToast: Toast }) {
  const [cn, setCn] = useState<ConnectorRes | null>(null);
  const [loi, setLoi] = useState<string | null>(null);
  const [mo, setMo] = useState<string | null>(null);
  const [ghep, setGhep] = useState<{ ma: string; hetHan: number } | null>(null);
  const [bayGio, setBayGio] = useState(Date.now());

  const tai = useCallback(async () => {
    try {
      setCn(await getConnector(tenantId));
      setLoi(null);
    } catch (e) {
      setLoi(e instanceof Error ? e.message : 'Chưa tải được danh sách máy');
    }
    setBayGio(Date.now());
  }, [tenantId]);

  useEffect(() => {
    setCn(null);
    setMo(null);
    setGhep(null);
  }, [tenantId]);
  useEffect(() => void tai(), [tai, nhip]);

  const may = (cn?.may ?? []).filter((m) => m.trangThai !== 'REVOKED');
  const cho = may.filter((m) => m.trangThai === 'PENDING');
  const daGhep = may.filter((m) => m.trangThai === 'ACTIVE');
  const canTheoDoi = Boolean(ghep) || cho.length > 0;

  useEffect(() => {
    if (!canTheoDoi) return;
    const dem = setInterval(() => setBayGio(Date.now()), 1000);
    const doc = setInterval(() => void tai(), 3000);
    return () => {
      clearInterval(dem);
      clearInterval(doc);
    };
  }, [canTheoDoi, tai]);

  const { busy, luu } = useLuu(onToast, () => void tai());
  const layMa = () =>
    void luu(
      async () => {
        const r = await createPairingCode(tenantId);
        setGhep({ ma: r.ma, hetHan: r.hetHan });
      },
      '',
      'Không tạo được mã ghép',
    );
  const xacNhan = async (m: ConnectorMay) => {
    if (await luu(() => confirmDevice(tenantId, m.id, m.vanTay), `Đã xác nhận máy ${m.ten}`, 'Chưa xác nhận được máy')) {
      setGhep(null);
      setMo(null);
    }
  };
  const thuHoi = (m: ConnectorMay, ok: string) => void luu(() => revokeDevice(tenantId, m.id), ok, 'Chưa thu hồi được máy');

  const them = mo === 'them';
  const conLai = ghep ? Math.max(0, Math.round((ghep.hetHan - bayGio) / 1000)) : 0;

  return (
    <The
      ten="Máy của bạn"
      phu={BAN.phuMay}
      nut={
        !loi && cn && (
          <button type="button" className="ms-btn ms-btn--sm" aria-expanded={them} onClick={() => setMo(them ? null : 'them')}>
            <Icon name="plus" />
            <span>Thêm máy</span>
          </button>
        )
      }
    >
      {loi ? (
        <div className="kn-trong" role="alert">
          <b>Chưa tải được danh sách máy</b>
          <span>{loi}</span>
          <button type="button" className="ms-btn ms-btn--sm" onClick={() => void tai()}>
            Tải lại
          </button>
        </div>
      ) : !cn ? (
        <div className="kn-trong" aria-busy="true">
          <span className="ms-skel ag-skel-w40" />
          <span className="ms-skel ag-skel-w70" />
        </div>
      ) : (
        <>
          {them && (
            <div className="kn-mo">
              {cn.taiVe && <TaiVe tv={cn.taiVe} />}
              {ghep && conLai > 0 ? (
                <>
                  <p>Nhập mã này trong Connector, dùng một lần.</p>
                  <output className="kn-so" aria-label={`Mã ghép ${ghep.ma.split('').join(' ')}`}>
                    {ghep.ma.slice(0, 3)} {ghep.ma.slice(3)}
                  </output>
                  <p>
                    Đang chờ máy của bạn, còn <span className="ms-mono">{fmtConLai(conLai)}</span>
                  </p>
                </>
              ) : (
                <p>{ghep ? 'Mã vừa rồi đã hết hạn.' : 'Cài Connector theo connector/README.md và trỏ về địa chỉ máy chủ này, rồi lấy mã ghép.'}</p>
              )}
              <button type="button" className="ms-btn ms-btn--sm" disabled={busy} onClick={layMa}>
                <Icon name={ghep ? 'refresh' : 'key'} />
                <span>{ghep ? 'Tạo mã mới' : 'Lấy mã ghép'}</span>
              </button>
            </div>
          )}
          {may.length > 0 ? (
            <ul className="kn-ds">
              {cho.map((m) => (
                <Dong key={m.id} dau={<Icon name="pc" />} ten={m.ten} phu={`${nhanHeDieuHanh(m.os)}, muốn ghép vào máy chủ này`} mau="wait" chu="Chờ xác nhận" nut={<span />} mo onMo={() => {}}>
                  <p>Chỉ xác nhận khi dãy này trùng với dãy đang hiện trên máy đó.</p>
                  <output className="cn-vt" aria-label={`Vân tay của ${m.ten}`}>
                    {m.vanTay.split(/\s+/).map((c, i) => (
                      <span key={i}>{c}</span>
                    ))}
                  </output>
                  <div className="kn-nut">
                    <button type="button" className="ms-btn ms-btn--sm" disabled={busy} onClick={() => void xacNhan(m)}>
                      Dãy trùng, xác nhận
                    </button>
                    <button type="button" className="ms-btn ms-btn--sm ms-btn--danger" disabled={busy} onClick={() => thuHoi(m, `Đã từ chối máy ${m.ten}`)}>
                      Từ chối
                    </button>
                  </div>
                </Dong>
              ))}
              {daGhep.map((m) => {
                const song = songMay(m, bayGio);
                return (
                  <Dong
                    key={m.id}
                    dau={<Icon name="pc" />}
                    ten={m.ten}
                    phu={[nhanHeDieuHanh(m.os), `bản ${m.phienBan}`].filter(Boolean).join(', ')}
                    mau={song ? 'ok' : 'bad'}
                    chu={song ? 'Đang chạy' : 'Mất liên lạc'}
                    mo={mo === m.id}
                    onMo={() => setMo(mo === m.id ? null : m.id)}
                  >
                    <ChiTietMay m={m} song={song} busy={busy} onThuHoi={() => thuHoi(m, `Đã thu hồi máy ${m.ten}`)} />
                  </Dong>
                );
              })}
            </ul>
          ) : (
            !them && (
              <div className="kn-trong">
                <b>Chưa có máy nào</b>
                <span>Cài Connector trên máy tính hoặc VPS bật cả ngày.</span>
              </div>
            )
          )}
        </>
      )}
    </The>
  );
}

function ChiTietMay({ m, song, busy, onThuHoi }: { m: ConnectorMay; song: boolean; busy: boolean; onThuHoi: () => void }) {
  const [hoi, setHoi] = useState(false);
  const luc = fmtLuc(m.nhipLuc);
  return (
    <>
      <p>{song ? 'Máy vừa báo về.' : luc ? `Lần cuối báo về ${luc}. Mở máy và Connector để chạy lại.` : 'Máy chưa báo về lần nào.'}</p>
      {hoi ? (
        <HoiLai cau={`Thu hồi ${m.ten}? Nick trên máy này ngừng nhận và gửi tin.`} dongY="Thu hồi máy" busy={busy} onDongY={onThuHoi} onThoi={() => setHoi(false)} />
      ) : (
        <button type="button" className="ms-btn ms-btn--sm ms-btn--danger" onClick={() => setHoi(true)}>
          Thu hồi máy
        </button>
      )}
    </>
  );
}

function TaiVe({ tv }: { tv: ConnectorTaiVe }) {
  return (
    <>
      <p>Cài Connector trên máy tính hoặc VPS bật cả ngày, bản {tv.ban}.</p>
      <div className="kn-nut">
        {tv.win && (
          <a className="ms-btn ms-btn--sm" href={tv.win} download>
            <BrandLogo name="windows" />
            <span>Windows</span>
          </a>
        )}
        {tv.macArm && (
          <a className="ms-btn ms-btn--sm" href={tv.macArm} download>
            <BrandLogo name="apple" dark />
            <span>Mac chip Apple</span>
          </a>
        )}
        {tv.macX64 && (
          <a className="ms-btn ms-btn--sm" href={tv.macX64} download>
            <BrandLogo name="apple" dark />
            <span>Mac chip Intel</span>
          </a>
        )}
      </div>
    </>
  );
}
