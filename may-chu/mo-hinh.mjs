// Gọi mô hình qua API kiểu OpenAI (/chat/completions có công cụ): OpenAI, OpenRouter, vLLM, Ollama… Khoá lấy từ biến môi trường hoặc trang LLM.
import { lamSach, luatDuLieu } from '../api/lib/agent/rao-noi-dung.mjs';

const TRAN_BUOC = 6;
const PHAN_LOAI = { type: 'function', function: { name: 'phan_loai', description: 'Ghi các ý mà tin của khách đang nói tới', parameters: { type: 'object', properties: { so: { type: 'array', items: { type: 'integer' }, description: 'số thứ tự các ý khớp, rỗng khi không ý nào khớp' } }, required: ['so'] } } };
const docThamSo = (s) => { try { return JSON.parse(s || '{}') ?? {}; } catch { return {}; } };

/** them = tham số đè vào thân lời gọi; giá trị null thì bỏ tham số đó (vài mô hình không nhận temperature hoặc max_tokens). */
export function taoMoHinh({ url, khoa = '', ten, them = {}, fetchFn = fetch, hanMs = 40_000 }) {
  if (!url || !ten) return null;
  const dich = `${url.replace(/\/+$/, '')}/chat/completions`;
  async function goi(body) {
    const than = Object.fromEntries(Object.entries({ model: ten, temperature: 0.4, max_tokens: 800, ...body, ...them }).filter(([, v]) => v !== null));
    const r = await fetchFn(dich, { method: 'POST', headers: { 'content-type': 'application/json', ...(khoa ? { authorization: `Bearer ${khoa}` } : {}) }, body: JSON.stringify(than), signal: AbortSignal.timeout(hanMs) });
    if (!r.ok) { const t = await r.text().catch(() => ''); throw Object.assign(new Error(`MO_HINH: HTTP ${r.status} ${(khoa ? t.replaceAll(khoa, '***') : t).slice(0, 200)}`), { status: r.status }); }
    const m = (await r.json())?.choices?.[0]?.message; if (!m) throw new Error('MO_HINH: phản hồi không có message');
    return m;
  }
  return {
    ten,
    /** Gọi thử một lần có công cụ. Ném lỗi khi không gọi được; false khi mô hình không gọi được công cụ. */
    async thu() {
      const m = await goi({ messages: [{ role: 'user', content: 'Khách nhắn: «còn hàng không». Gọi công cụ phan_loai với so = [1].' }], tools: [PHAN_LOAI], tool_choice: { type: 'function', function: { name: 'phan_loai' } }, temperature: 0, max_tokens: 200 });
      return !!m.tool_calls?.some((t) => t?.function?.name === 'phan_loai');
    },
    /** Vòng công cụ: khuôn vào ra là khuôn goiMoHinh của traLoiChung. */
    async hoi({ system, messages, tools, exec, buocDau }) {
      const msgs = [{ role: 'system', content: system }, ...messages]; const buoc = []; const congCu = [];
      const ds = Object.entries(tools).map(([name, t]) => ({ type: 'function', function: { name, description: t.description, parameters: t.parameters } }));
      for (let i = 0; i < TRAN_BUOC; i++) {
        const m = await goi({ messages: msgs, tools: ds, tool_choice: i === 0 && buocDau ? { type: 'function', function: { name: buocDau } } : 'auto' });
        const text = typeof m.content === 'string' ? m.content.trim() : ''; if (text) buoc.push(text);
        const calls = (Array.isArray(m.tool_calls) ? m.tool_calls : []).filter((c) => c?.function?.name);
        if (!calls.length) return { text, buoc, congCu };
        msgs.push({ role: 'assistant', content: m.content ?? null, tool_calls: calls });
        for (const c of calls) {
          congCu.push(c.function.name);
          let kq; try { kq = await exec(c.function.name, docThamSo(c.function.arguments)); } catch (e) { if (e?.dungLuot) throw e; kq = { ok: false, loi: 'Công cụ lỗi, gọi chuyen_nhan_vien.' }; }
          msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(kq ?? null).slice(0, 8000) });
        }
      }
      return { text: '', buoc, congCu };
    },
    /** ds = [{ i, ten }]. Trả các chỉ số i mà tin của khách đang nói tới. */
    async phanLoai({ cau, ds, ma }) {
      const system = `Bạn phân loại tin nhắn của khách. Chọn mọi ý mà tin đang nói tới, theo nghĩa, không cần trùng chữ; không chắc thì không chọn.\n\nCÁC Ý\n${ds.map(({ ten: t }, n) => `${n + 1}. ${JSON.stringify(t)}`).join('\n')}\n\n${luatDuLieu(ma)}`;
      const m = await goi({ messages: [{ role: 'system', content: system }, { role: 'user', content: lamSach(cau).slice(0, 2000) }], tools: [PHAN_LOAI], tool_choice: { type: 'function', function: { name: 'phan_loai' } }, temperature: 0, max_tokens: 200 });
      const { so } = docThamSo(m.tool_calls?.find((t) => t?.function?.name === 'phan_loai')?.function.arguments);
      return Array.isArray(so) ? ds.filter((_, n) => so.includes(n + 1)).map((d) => d.i) : [];
    },
  };
}
