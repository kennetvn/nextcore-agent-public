// Cửa vào của gói bộ nối Zalo: ghép thư viện thật với zalo.mjs. Tệp này được dựng thành một tệp duy nhất, xem dung.mjs.
import { CloseReason, LoginQRCallbackEventType, ThreadType, Zalo } from '@softtynet/zca-js';
import { taoBoNoiZalo } from './zalo.mjs';

export const boNoi = taoBoNoiZalo({ Zalo, QR: LoginQRCallbackEventType, ThreadType, CloseReason });
