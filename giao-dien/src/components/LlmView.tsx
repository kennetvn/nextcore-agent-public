import { useCallback, useEffect, useState } from 'react';
import { BAN } from '../lib/ban';
import { deleteLlm, getConnector, getLlm, rotateLlm, saveLlm, testLlm } from '../lib/crm-api';
import { nhanHeDieuHanh } from '../lib/nhan';
import type { ConnectorMay, LlmKhoaInfo, LlmProviderOption, TabAgent } from '../lib/types';
import { Icon } from './Icons';

interface Props {
  tenantId: number;
  onNavigate: (tab: TabAgent) => void;
  onToast: (loai: 'ok' | 'bad' | 'wait', chu: string) => void;
}

const DEFAULT_PROVIDERS: LlmProviderOption[] = [
  { ma: 'OPENAI', ten: 'OpenAI', diaChi: 'https://api.openai.com/v1' },
  { ma: 'GEMINI', ten: 'Google Gemini', diaChi: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { ma: 'ANTHROPIC', ten: 'Anthropic Claude', diaChi: 'https://api.anthropic.com/v1' },
  { ma: 'DEEPSEEK', ten: 'DeepSeek', diaChi: 'https://api.deepseek.com/v1' },
  { ma: 'OPENROUTER', ten: 'OpenRouter', diaChi: 'https://openrouter.ai/api/v1' },
  { ma: 'GROQ', ten: 'Groq', diaChi: 'https://api.groq.com/openai/v1' },
  { ma: 'TU_CHON', ten: 'Địa chỉ kiểu OpenAI', diaChi: null },
  { ma: 'CONNECTOR', ten: 'Mô hình tự chạy qua Connector', diaChi: null },
];

function providerName(ma: string, list: LlmProviderOption[]): string {
  return list.find((p) => p.ma === ma)?.ten ?? ma;
}

export function LlmView({ tenantId, onNavigate, onToast }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [duocSua, setDuocSua] = useState(false);
  const [providers, setProviders] = useState<LlmProviderOption[]>(DEFAULT_PROVIDERS);
  const [khoa, setKhoa] = useState<LlmKhoaInfo | null>(null);
  const [macDinh, setMacDinh] = useState<string | null>(null);
  const [machines, setMachines] = useState<ConnectorMay[]>([]);

  // Form state
  const [nhaCungCap, setNhaCungCap] = useState('OPENAI');
  const [moHinh, setMoHinh] = useState('');
  const [diaChi, setDiaChi] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Rotate / Delete inline controls
  const [showRotate, setShowRotate] = useState(false);
  const [rotateKey, setRotateKey] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [llmRes, connRes] = await Promise.all([
        getLlm(tenantId),
        BAN.llmQuaConnector ? getConnector(tenantId).catch(() => null) : null,
      ]);
      setDuocSua(Boolean(llmRes.duocSua));
      setProviders(llmRes.nhaCungCap?.length ? llmRes.nhaCungCap : DEFAULT_PROVIDERS);
      setKhoa(llmRes.khoa ?? null);
      setMacDinh(llmRes.macDinh ?? null);
      if (llmRes.khoa) {
        setNhaCungCap(llmRes.khoa.nhaCungCap);
        setMoHinh(llmRes.khoa.moHinh);
        setDiaChi(llmRes.khoa.nhaCungCap === 'TU_CHON' ? llmRes.khoa.diaChi ?? '' : '');
      } else {
        setNhaCungCap('OPENAI');
        setMoHinh('');
        setDiaChi('');
      }
      setApiKey('');
      setShowRotate(false);
      setConfirmDelete(false);
      setMachines((connRes?.may ?? []).filter((m) => m.trangThai === 'ACTIVE'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được cấu hình LLM');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const readyMachines = machines.filter((m) => m.llm?.sanSang);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duocSua || busy) return;
    setBusy(true);
    setTestResult(null);
    try {
      const res = await saveLlm({
        tenant: tenantId,
        nhaCungCap,
        moHinh: moHinh.trim(),
        ...(nhaCungCap === 'TU_CHON' ? { diaChi: diaChi.trim() } : {}),
        ...(nhaCungCap !== 'CONNECTOR' && apiKey.trim() ? { khoa: apiKey.trim() } : {}),
        capNhat: khoa?.capNhat ?? null,
      });
      setKhoa(res.khoa);
      setApiKey('');
      setTestResult({ ok: true, text: 'Đã kiểm kết nối và lưu cấu hình LLM.' });
      onToast('ok', 'Đã lưu cấu hình LLM');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không lưu được cấu hình LLM';
      setTestResult({ ok: false, text: msg });
      onToast('bad', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleTestDraft = async () => {
    if (!duocSua || busy) return;
    setBusy(true);
    setTestResult(null);
    try {
      const res = await testLlm({
        tenant: tenantId,
        nhaCungCap,
        moHinh: moHinh.trim(),
        ...(nhaCungCap === 'TU_CHON' ? { diaChi: diaChi.trim() } : {}),
        ...(nhaCungCap !== 'CONNECTOR' && apiKey.trim() ? { khoa: apiKey.trim() } : {}),
      });
      if (res.kq.ok) {
        setTestResult({ ok: true, text: 'Kết nối thử thành công. Bạn có thể bấm «Kiểm và lưu».' });
        onToast('ok', 'Kiểm thử LLM thành công');
      } else {
        const msg = res.kq.loi || res.kq.ma || 'Nhà cung cấp từ chối kết nối';
        setTestResult({ ok: false, text: msg });
        onToast('bad', msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kiểm thử thất bại';
      setTestResult({ ok: false, text: msg });
      onToast('bad', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleTestSaved = async () => {
    if (!duocSua || !khoa || busy) return;
    setBusy(true);
    setTestResult(null);
    try {
      const res = await testLlm({ tenant: tenantId });
      if (res.kq.ok) {
        setTestResult({ ok: true, text: 'Khoá / mô hình đang lưu hoạt động bình thường.' });
        onToast('ok', 'Kết nối LLM đang hoạt động tốt');
        await load();
      } else {
        const msg = res.kq.loi || res.kq.ma || 'Kết nối LLM lỗi';
        setTestResult({ ok: false, text: msg });
        onToast('bad', msg);
        await load();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không kiểm được kết nối';
      setTestResult({ ok: false, text: msg });
      onToast('bad', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRotate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duocSua || !khoa || !rotateKey.trim() || busy) return;
    setBusy(true);
    setTestResult(null);
    try {
      const res = await rotateLlm({ tenant: tenantId, khoa: rotateKey.trim(), capNhat: khoa.capNhat });
      setKhoa(res.khoa);
      setRotateKey('');
      setShowRotate(false);
      setTestResult({ ok: true, text: 'Đã xoay khoá API mới thành công.' });
      onToast('ok', 'Đã xoay khoá API');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không xoay được khoá';
      setTestResult({ ok: false, text: msg });
      onToast('bad', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!duocSua || !khoa || busy) return;
    setBusy(true);
    setTestResult(null);
    try {
      await deleteLlm({ tenant: tenantId, capNhat: khoa.capNhat });
      setKhoa(null);
      setConfirmDelete(false);
      setApiKey('');
      setMoHinh('');
      setDiaChi('');
      setTestResult({ ok: true, text: BAN.khoaChung ? 'Đã xoá khoá riêng. Workspace quay về dùng khoá chung của NextCore.' : 'Đã xoá khoá.' });
      onToast('ok', 'Đã xoá khoá LLM riêng');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không xoá được khoá';
      setTestResult({ ok: false, text: msg });
      onToast('bad', msg);
    } finally {
      setBusy(false);
    }
  };

  const pickConnectorModel = (model: string) => {
    setNhaCungCap('CONNECTOR');
    setMoHinh(model);
    setDiaChi('');
    setApiKey('');
  };

  const statusPill = () => {
    if (!khoa) return <span className="ms-pill ms-pill--skip">{BAN.khoaChung ? 'Mặc định NextCore' : macDinh ? 'Theo biến môi trường' : 'Chưa đặt'}</span>;
    if (khoa.loi) return <span className="ms-pill ms-pill--bad">Đang lỗi</span>;
    if (khoa.nhaCungCap === 'CONNECTOR') return <span className="ms-pill ms-pill--ok">Tự chạy qua Connector</span>;
    return <span className="ms-pill ms-pill--ok">Đang dùng khoá riêng</span>;
  };

  return (
    <>
      <div className="ag-head">
        <h1>Mô hình LLM</h1>
        <span className="ag-head__sub">
          {BAN.llmQuaConnector ? 'Dùng khoá API riêng của workspace hoặc mô hình tự chạy qua Connector trên máy bạn.' : 'Mô hình Agent dùng để trả lời khách.'}
        </span>
        <div className="ag-head__right">
          <button type="button" className="ms-btn ms-btn--sm" onClick={() => void load()} disabled={loading}>
            <Icon name="refresh" />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="ms-state ms-state--bad">
          <Icon name="warn" md />
          <div className="ms-state__title">Không tải được cấu hình LLM</div>
          <p className="ms-state__body">{error}</p>
          <button type="button" className="ms-btn ms-btn--sm" onClick={() => void load()}>
            Thử lại
          </button>
        </div>
      )}

      {!error && (
        <div className="ws-grid">
          <section className="op-the" aria-label="Cấu hình LLM">
            <header>
              <span className="p3-kn__t">
                <Icon name="cpu" />
                <h3>Nguồn mô hình</h3>
              </span>
              <span className="p3-kn__p">{statusPill()}</span>
            </header>
            <div className="p3-kn__b">
              {loading ? (
                <div className="ag-skel-row">
                  <span className="ms-skel ag-skel-w40" />
                  <span className="ms-skel ag-skel-w90" />
                  <span className="ms-skel ag-skel-w70" />
                </div>
              ) : (
                <>
                  {khoa ? (
                    <div className="ag-kv-box">
                      <dl className="op-kv ag-kv-wide">
                        <dt>Nhà cung cấp</dt>
                        <dd>{providerName(khoa.nhaCungCap, providers)}</dd>
                        <dt>Mô hình</dt>
                        <dd className="ms-mono">{khoa.moHinh}</dd>
                        {khoa.diaChi && (
                          <>
                            <dt>Địa chỉ gốc</dt>
                            <dd className="ms-mono">{khoa.diaChi}</dd>
                          </>
                        )}
                        <dt>Khoá API</dt>
                        <dd>
                          {khoa.nhaCungCap === 'CONNECTOR'
                            ? 'Chạy cục bộ qua Connector (không lưu khoá API)'
                            : 'Đã mã hoá AES-256-GCM (không hiển thị lại)'}
                        </dd>
                      </dl>
                      {khoa.loi && (
                        <p className="ag-alert" role="alert">
                          {khoa.loi.chu || khoa.loi.ma} — Agent đang tạm chuyển nhân viên cho tới khi khoá hoạt động lại.
                        </p>
                      )}
                      {duocSua && (
                        <div className="p3-nut">
                          <button type="button" className="ms-btn ms-btn--sm" onClick={() => void handleTestSaved()} disabled={busy}>
                            Kiểm kết nối
                          </button>
                          {khoa.nhaCungCap !== 'CONNECTOR' && (
                            <button
                              type="button"
                              className="ms-btn ms-btn--sm"
                              onClick={() => {
                                setShowRotate((v) => !v);
                                setConfirmDelete(false);
                              }}
                              disabled={busy}
                            >
                              Xoay khoá
                            </button>
                          )}
                          <button
                            type="button"
                            className="ms-btn ms-btn--sm ms-btn--ghost cn-nguy"
                            onClick={() => {
                              setConfirmDelete((v) => !v);
                              setShowRotate(false);
                            }}
                            disabled={busy}
                          >
                            Xoá khoá riêng
                          </button>
                        </div>
                      )}
                      {showRotate && khoa.nhaCungCap !== 'CONNECTOR' && (
                        <form className="p3-form p3-form--hang" onSubmit={(e) => void handleRotate(e)}>
                          <label className="ms-field">
                            <span className="ms-field__label">Khoá API mới</span>
                            <input
                              className="ms-input"
                              type="password"
                              value={rotateKey}
                              onChange={(e) => setRotateKey(e.target.value)}
                              placeholder="Nhập khoá mới…"
                            />
                          </label>
                          <button type="submit" className="ms-btn ms-btn--primary" disabled={busy || !rotateKey.trim()}>
                            Lưu khoá mới
                          </button>
                        </form>
                      )}
                      {confirmDelete && (
                        <div className="cn-hoi">
                          <p>{BAN.khoaChung
                            ? 'Xoá khoá riêng của workspace? Agent sẽ quay lại dùng khoá chung của NextCore (tính lượt theo ví).'
                            : macDinh
                              ? `Xoá khoá này? Agent quay lại dùng mô hình ${macDinh} khai trong biến môi trường.`
                              : 'Xoá khoá này? Agent chỉ còn trả lời theo luật và bảng sản phẩm.'}</p>
                          <div className="p3-nut">
                            <button type="button" className="ms-btn ms-btn--sm ms-btn--danger" onClick={() => void handleDelete()} disabled={busy}>
                              Xác nhận xoá
                            </button>
                            <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" onClick={() => setConfirmDelete(false)}>
                              Huỷ
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="p3-ghi">
                      {BAN.khoaChung
                        ? 'Workspace đang dùng khoá chung của NextCore. Nhập khoá API riêng hoặc chọn mô hình tự chạy qua Connector để chuyển toàn bộ lượt trả lời sang nguồn riêng.'
                        : macDinh
                          ? `Agent đang dùng mô hình ${macDinh} khai trong biến môi trường. Cấu hình lưu ở đây được ưu tiên hơn.`
                          : 'Chưa đặt mô hình nên Agent chỉ trả lời theo luật và bảng sản phẩm, câu khác thì gọi người.'}
                    </p>
                  )}

                  {testResult && (
                    <p className={testResult.ok ? 'ag-ok-box' : 'ag-alert'} role={testResult.ok ? 'status' : 'alert'}>
                      {testResult.text}
                    </p>
                  )}

                  <form className="p3-form" onSubmit={(e) => void handleSave(e)}>
                    <label className="ms-field">
                      <span className="ms-field__label">Nhà cung cấp</span>
                      <select
                        className="ms-select"
                        value={nhaCungCap}
                        onChange={(e) => setNhaCungCap(e.target.value)}
                        disabled={!duocSua || busy}
                      >
                        {providers.map((p) => (
                          <option key={p.ma} value={p.ma}>
                            {p.ten}
                          </option>
                        ))}
                      </select>
                    </label>

                    {nhaCungCap === 'TU_CHON' && (
                      <label className="ms-field">
                        <span className="ms-field__label">Địa chỉ gốc kiểu OpenAI ({BAN.llmNoiBo ? 'http://…/v1 hoặc https://…/v1' : 'https://…/v1'})</span>
                        <input
                          className="ms-input ms-mono"
                          value={diaChi}
                          onChange={(e) => setDiaChi(e.target.value)}
                          placeholder="https://api.example.com/v1"
                          disabled={!duocSua || busy}
                        />
                        <span className="ms-field__hint">
                          {BAN.llmNoiBo
                            ? 'Nhận cả mô hình chạy trên máy này hoặc trong mạng nội bộ, ví dụ Ollama. Mô hình không cần khoá thì để trống ô khoá.'
                            : 'Chỉ nhận HTTPS cổng 443 tên miền công khai; địa chỉ nội bộ và chuyển hướng bị chặn.'}
                        </span>
                      </label>
                    )}

                    <label className="ms-field">
                      <span className="ms-field__label">Tên mô hình</span>
                      <input
                        className="ms-input"
                        value={moHinh}
                        onChange={(e) => setMoHinh(e.target.value)}
                        placeholder={nhaCungCap === 'CONNECTOR' ? 'qwen2.5-7b-instruct' : 'gpt-4o-mini'}
                        disabled={!duocSua || busy}
                      />
                    </label>

                    {nhaCungCap !== 'CONNECTOR' && (
                      <label className="ms-field">
                        <span className="ms-field__label">Khoá API (để trống nếu giữ khoá cũ cùng tên miền)</span>
                        <input
                          className="ms-input"
                          type="password"
                          value={apiKey}
                          onChange={(e) => setApiKey(e.target.value)}
                          placeholder="sk-…"
                          autoComplete="new-password"
                          disabled={!duocSua || busy}
                        />
                      </label>
                    )}

                    <div className="p3-nut">
                      <button
                        type="submit"
                        className="ms-btn ms-btn--primary"
                        disabled={!duocSua || busy || !moHinh.trim()}
                        aria-busy={busy ? 'true' : undefined}
                      >
                        <Icon name="key" />
                        <span>Kiểm và lưu</span>
                      </button>
                      <button
                        type="button"
                        className="ms-btn"
                        onClick={() => void handleTestDraft()}
                        disabled={!duocSua || busy || !moHinh.trim()}
                      >
                        Kiểm thử trước
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </section>

          {BAN.llmQuaConnector && <section className="op-the" aria-label="Mô hình tự chạy qua Connector">
            <header>
              <span className="p3-kn__t">
                <Icon name="pc" />
                <h3>LLM tự chạy qua Connector</h3>
              </span>
              <span className="p3-kn__p">
                {readyMachines.length > 0 ? (
                  <span className="ms-pill ms-pill--ok">{readyMachines.length} máy sẵn sàng</span>
                ) : (
                  <span className="ms-pill ms-pill--skip">Chưa có máy sẵn sàng</span>
                )}
              </span>
            </header>
            <div className="p3-kn__b">
              <p className="p3-ghi">
                Chạy Ollama, LM Studio, vLLM hoặc mlx_lm.server trên máy cá nhân mà không mở cổng ra ngoài. Nếu máy tắt, Agent sẽ chuyển nhân viên thay vì trả lời bịa.
              </p>

              {machines.length > 0 ? (
                <ul className="cn-ds">
                  {machines.map((m) => (
                    <li key={m.id} className="cn-hang">
                      <span className="cn-av">
                        <Icon name="pc" />
                      </span>
                      <div className="cn-chu">
                        <b>{m.ten}</b>
                        <small>
                          {nhanHeDieuHanh(m.os)} · bản {m.phienBan}
                          {m.llm
                            ? ` · đang chạy ${m.llm.dangChay}/${m.llm.songSongToiDa} lượt song song`
                            : ' · chưa khai báo mô hình cục bộ'}
                        </small>
                      </div>
                      {m.llm?.sanSang ? (
                        <span className="ms-pill ms-pill--ok">Sẵn sàng</span>
                      ) : (
                        <span className="ms-pill ms-pill--skip">Chưa bật LLM</span>
                      )}
                      <div className="cn-lam">
                        {m.llm?.moHinh?.length ? (
                          <button
                            type="button"
                            className="ms-btn ms-btn--sm"
                            onClick={() => pickConnectorModel(m.llm!.moHinh[0] ?? '')}
                            disabled={!duocSua}
                          >
                            Chọn máy này
                          </button>
                        ) : null}
                      </div>
                      {m.llm?.moHinh && m.llm.moHinh.length > 0 && (
                        <div className="cn-lenh">
                          <div className="ag-chips">
                            {m.llm.moHinh.map((mod) => (
                              <button
                                key={mod}
                                type="button"
                                className="ag-chip-btn"
                                aria-pressed={nhaCungCap === 'CONNECTOR' && moHinh === mod ? 'true' : undefined}
                                onClick={() => pickConnectorModel(mod)}
                                disabled={!duocSua}
                              >
                                {mod}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {m.llm?.loi && <p className="cn-bao">{m.llm.loi}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="p3-nut">
                  <button type="button" className="ms-btn ms-btn--sm" onClick={() => onNavigate('ket-noi')}>
                    <Icon name="plug" />
                    <span>Ghép máy Connector ở mục Kết nối</span>
                  </button>
                </div>
              )}

              <div className="cn-lenh">
                <p className="cn-phu">Khai báo mô hình cục bộ trên máy đã ghép Connector:</p>
                <pre>
                  <code>nc-connector llm dat --dia-chi http://127.0.0.1:18431/v1 --mo-hinh qwen2.5-7b-instruct</code>
                </pre>
              </div>

              <div className="ag-kv-box">
                <dl className="op-kv ag-kv-wide">
                  <dt>Tính phí</dt>
                  <dd>Dùng khoá riêng hoặc Connector không trừ ví NextCore.</dd>
                  <dt>Khi gặp lỗi</dt>
                  <dd>Dừng trợ lý và chuyển nhân viên, không tự rơi về khoá chung.</dd>
                  <dt>An toàn mạng</dt>
                  <dd>Chặn địa chỉ nội bộ và chuyển hướng trên máy chủ.</dd>
                </dl>
              </div>
            </div>
          </section>}
        </div>
      )}
    </>
  );
}
