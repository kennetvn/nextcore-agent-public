# Connector v1

Chương trình chạy trên máy của khách, giữ phiên nick cá nhân và nói chuyện với máy chủ CRM theo giao thức `api/lib/connector/giao-thuc.mjs`. Máy chỉ gọi ra, không mở cổng nào.

Máy ghép xong chỉ có lõi. Muốn chạy nick Zalo cá nhân thì cài thêm bộ nối Zalo, là một gói riêng, cài xong vẫn tắt.

## Bộ nối Zalo cá nhân

**Zalo không cho phép cách nối này.** Zalo có thể hạn chế hoặc khoá tài khoản. Nên dùng tài khoản phụ, không nhắn hàng loạt cho người lạ. Đang mở Zalo Web hoặc Zalo PC ở nơi khác thì hai bên giành nhau phiên; điện thoại không ảnh hưởng.

1. Trên máy đã ghép: `nc-connector bo-noi them zalo` (tải gói từ máy chủ, kiểm chữ ký).
2. `nc-connector bo-noi bat zalo`, đọc cảnh báo, gõ «dong y». Không có màn hình để gõ thì thêm `--chap-nhan-rui-ro`.
3. Trên web, thêm nick rồi quét mã QR bằng ứng dụng Zalo.

| Việc | Lệnh |
|---|---|
| Xem bộ nối đã cài | `nc-connector bo-noi ds` |
| Tạm tắt | `nc-connector bo-noi tat zalo` |
| Gỡ | `nc-connector bo-noi bo zalo` |

Chạy bằng Docker thì thay `nc-connector` bằng `docker exec -it nc-connector node connector/chay.mjs`, xong `docker restart nc-connector`.

- Phiên đăng nhập nằm trên máy khách, mã hoá AES-256-GCM. Máy chủ chỉ biết trạng thái, mã tài khoản, tên và mã QR trong lúc chờ quét (tối đa 3 phút).
- Mất mạng hoặc khởi động lại thì dùng lại phiên cũ, không quét lại. Zalo từ chối ba lần liên tiếp mới báo cần đăng nhập lại.
- Bản này gửi được chữ, nhận chữ, ảnh, tệp, thoại, nhãn dán của cuộc chat một với một. Tin nhóm không rời máy khách.
- Tin gửi cách nhau 1,5 đến 3 giây. Nhắn trước cho khách im quá 24 giờ có trần mỗi ngày theo tuổi nick: 20, 40 rồi 80 tin.
- Thu hồi máy trên web thì phiên trên máy đó bị xoá ngay lần nối kế tiếp.

Thư viện `@softtynet/zca-js` (MIT) và 29 thư viện nó kéo theo đều nằm trong gói; dựng gói thì giấy phép từng cái được kiểm.

## Bộ nối CSDL chỉ đọc (MySQL/MariaDB, PostgreSQL)

Gói cài riêng `bo-noi-csdl`, tắt sẵn. Chỉ đọc bảng sản phẩm để gửi phần thay đổi lên máy chủ CRM; **không nhận SQL từ máy chủ, không ghi ngược vào CSDL khách**.

1. Cài và bật trên máy đã ghép: `nc-connector bo-noi them csdl` rồi `nc-connector bo-noi bat csdl --chap-nhan-rui-ro`.
2. Nhập thông tin kết nối cục bộ qua stdin (mật khẩu chỉ lưu mã hoá AES-256-GCM trên máy này, không gửi lên máy chủ, không ghi log):
   `nc-connector csdl dat ca_<id> --tep cau-hinh.json`, xong thì xoá tệp đó. Connector dừng vài giây rồi tự chạy lại.
3. Xem siêu dữ liệu (không in mật khẩu, user hay host): `nc-connector csdl xem ca_<id>`.
4. Bản Docker không có `nc-connector`: `docker stop nc-connector`, chạy lại đúng lệnh `docker run --rm -i …` với volume và tệp khoá cũ, lệnh cuối là `csdl-cau-hinh ca_<id> < cau-hinh.json`, rồi `docker start nc-connector`.

Dùng tài khoản CSDL **chỉ có quyền đọc (`SELECT`)**. Bộ nối mở giao dịch `READ ONLY`, chỉ dựng `SELECT` từ bảng/cột đã đối chiếu `information_schema`, và từ chối mọi lệnh ghi hoặc trường `sql`/`query`/`statement`.

```
npm ci --prefix connector/bo-noi-csdl
node connector/bo-noi-csdl/dung.mjs --khoa <tệp> --ra <thư mục>
```

## Ghép trên VPS Linux có Docker

1. Trên web, tạo mã ghép 6 số (sống 10 phút).
2. Trên VPS: `sudo NC_MAY_CHU=https://dia-chi-crm bash connector/cai.sh <mã> "Tên máy"`
3. So vân tay lệnh in ra với vân tay trên web rồi bấm xác nhận.

`cai.sh` tạo khoá mã hoá ở `/etc/nc-connector/khoa`, ghép, rồi chạy container `nc-connector` (người dùng 10001, hệ tệp chỉ đọc, bỏ mọi capability, một volume `nc-connector`). Máy chưa có image thì script tải từ `/connector/` trên máy chủ và kiểm băm. Dựng image tại chỗ: `dung-image.sh`.

| Việc | Lệnh |
|---|---|
| Xem nhật ký | `docker logs -f nc-connector` |
| Xem trạng thái | `docker exec nc-connector node connector/chay.mjs kiem` |
| Gỡ hẳn | thu hồi máy trên web, rồi `docker rm -f nc-connector && docker volume rm nc-connector` |

Mất tệp khoá thì dữ liệu trong volume không mở được. Khi đó gỡ hẳn rồi ghép lại.

## Máy Windows và macOS

Bộ cài kèm sẵn Node, máy không cần có gì trước. Cài cho riêng tài khoản đang đăng nhập, không đòi quyền quản trị, không mở cổng, không hiện cửa sổ khi chạy nền.

| | Windows 10, 11 (x64) | macOS |
|---|---|---|
| Tệp tải về | `NextCore-Connector-<bản>-win-x64.exe`, khoảng 35 MB | `NextCore-Connector-<bản>-mac-arm64.sh` hoặc `-x64.sh`, khoảng 40 MB |
| Cách cài | Bấm đúp, nhập mã 6 số, so vân tay trên web | Mở Terminal, gõ `bash ` rồi kéo tệp vào, Enter, nhập mã 6 số |
| Sau khi cài | 91 MB ở `%LOCALAPPDATA%\NextCore Connector` | `~/Library/Application Support/NextCore Connector` |
| Tự chạy | Tác vụ hẹn giờ của tài khoản: chạy lúc đăng nhập, mỗi phút xem lại. Bị chặn thì dùng khoá Run | LaunchAgent |
| Khoá mã hoá dữ liệu | DPAPI, gắn với tài khoản Windows | Keychain |
| Gỡ | Cài đặt > Ứng dụng > NextCore Connector | `nc-connector go` |

Lệnh trong thư mục cài: `nc-connector trang-thai | dung | chay | cap-nhat <tệp> | bo-noi … | llm … | csdl … | go`.

Tự chạy nghĩa là chạy khi chủ máy **đăng nhập**. Máy khởi động lại mà chưa ai đăng nhập thì Connector chưa chạy.

**Bộ cài chưa ký mã.** Windows hiện «Windows protected your PC», phải bấm More info rồi Run anyway; máy bật Smart App Control thì chặn hẳn, không có nút bỏ qua. macOS không chặn khi chạy bằng `bash` trong Terminal như trên, bấm đúp thì không chạy.

Quản trị viên đặt lại mật khẩu Windows của tài khoản thì DPAPI không mở được khoá cũ: thu hồi máy trên web, gỡ rồi cài lại.

### Tự cập nhật

Khoảng 6 giờ một lần, giám sát hỏi `<máy chủ>/connector/cap-nhat.json` (`{"ban":"0.2.0","boNoi":{"zalo":"1.0.1"}}`), có bản mới thì tải `/connector/nc-connector-0.2.0.ncgoi` và `/connector/bo-noi-zalo.ncgoi` cạnh đó. Bộ nối thay bản mới vẫn giữ nguyên bật hay tắt. Máy không ra được mạng thì `nc-connector cap-nhat <tệp>`.

1. Kiểm chữ ký Ed25519 bằng khoá công khai nằm trong bộ cài; bản không mới hơn thì từ chối.
2. Xả vào thư mục bản mới, mời lõi cũ dừng (làm nốt việc đang gửi), mở lõi mới. Dữ liệu ở thư mục riêng nên không đụng tới.
3. Lõi mới chết hai lần, hoặc trong 60 giây không nối lại được máy chủ, thì về bản cũ. Một bản được thử tối đa 3 lần.

Lược đồ `connector.db` chỉ được thêm, không đổi cột cũ, vì bản cũ phải mở lại được sau khi lùi. Gói cập nhật không thay Node và `khoi-dong.mjs`; hai thứ đó cần bộ cài mới, cài đè lên là được, không phải ghép lại.

### Dựng

```
node connector/bo-cai/dong-goi.mjs tao-khoa <tệp>                    # một lần, cất ngoài git
node connector/bo-cai/dong-goi.mjs win mac-arm64 mac-x64 goi --khoa <tệp> --ra <thư mục>
npm ci --prefix connector/bo-noi-zalo
node connector/bo-noi-zalo/dung.mjs --khoa <tệp> --ra <thư mục>
npm ci --prefix connector/bo-noi-csdl
node connector/bo-noi-csdl/dung.mjs --khoa <tệp> --ra <thư mục>
bash connector/dung-image.sh                                          # Linux; docker save rồi gzip thành nc-connector-image-<bản>.tgz
cp connector/cai.sh <thư mục>
```

Node tải từ nodejs.org, băm phải khớp cả `SHASUMS256.txt` lẫn `bo-cai/node.json`. Bản `win` cần dựng trên Windows. Bộ cài và gói phải cùng một khoá: đổi khoá thì máy đã cài không nhận gói mới. Nửa công khai nằm ở `connector/khoa-cap-nhat.pub`; ký bằng khoá khác thì lệnh dừng, dựng thử thì thêm `--thu`.

## Cam kết

- Tin vào được ghi xuống đĩa trước khi báo nền tảng là đã nhận, và chỉ xoá khi máy chủ trả đúng `event_id` trong `saved`.
- `command_id` được ghi trước khi gửi. Mất kết nối, quá 30 giây hoặc tiến trình chết giữa lúc gửi thì báo `UNKNOWN` và không tự gửi lại.
- Quyền chạy nick dài 90 giây, gia hạn mỗi 30 giây, tính từ lúc gửi lời xin và đo bằng cả đồng hồ tường lẫn đồng hồ đơn điệu. Hết quyền thì ngừng gửi; tin nhận trong lúc đó mang cờ `late`.
- Nội dung tin và khoá riêng nằm trên đĩa dưới dạng mã hoá AES-256-GCM. Nhật ký chỉ có mã và số.

## Viết bộ nối

Một bộ nối là hàm `tao({ accountId, nhan, log, kho })` trả về `{ mo(), dong(), lam(loai, payload, { signal }), trangThai() }`. `kho.doc()` và `kho.ghi(v)` là chỗ cất phiên đăng nhập của đúng nick đó, mã hoá sẵn.

- Báo trạng thái bằng `account.status` (`ONLINE`, `CONNECTING`, `OFFLINE`, `NEED_LOGIN`, `LOGGED_OUT`, `SUSPECTED_BAN`, `CHALLENGE`; `since` là lúc phiên bắt đầu) và mã đăng nhập bằng `login.qr`.
- `await nhan(tin)` xong nghĩa là tin đã nằm trên đĩa. Chỉ báo nền tảng «đã nhận» sau mốc này. Gọi lại với cùng `message.id` không tạo tin thứ hai.
- `lam()` ném `LoiChuaGui` khi chắc chắn chưa gửi. Mọi lỗi khác được coi là không rõ kết quả.

Mã trong `connector/chay.mjs`, `connector/lib/` và `connector/may-khach/` chỉ được import `node:` và hai tệp `giao-thuc.mjs`, `khach.mjs` của giao thức (có bài thử giữ luật này).

## Thử

- `node --test api/lib/connector-may.test.mjs`: 30 phút mất mạng bằng đồng hồ giả, tắt nóng tiến trình thật, kèm đối chứng.
- `node connector/thu/giet-nong.mjs 20` và thêm `--quen` cho bản đối chứng.
- `node --test api/lib/connector-may-khach.test.mjs`: gói ký số, giám sát thật, cập nhật và lùi bản.
- `node --test api/lib/connector-zalo.test.mjs`: bộ nối Zalo với Zalo giả, gói có chữ ký, đi qua lõi thật.
- `connector/thu/cai-windows.mjs <bộ cài> <khoá> [--run]`: bộ cài Windows thật dưới tên riêng, tự gỡ sạch.
- `connector/thu/cai-mac.mjs [--tep <bộ cài đã phát hành>]`: bộ cài macOS thật, LaunchAgent và Keychain thật, tự gỡ sạch.
- macOS: đã thử trên máy Mac thật ngày 26/12/2026 (macOS 27.0.1, chip Apple M6, máy chủ giả trên cùng máy). Cài, ghép và nối xong sau 2,7 giây với bộ cài 0.1.0 đã phát hành, 2,8 giây với bộ cài dựng tại chỗ. Giết lõi thì lên lại sau 1,9 giây, giết giám sát thì sau 7,1 giây. Gỡ xong không còn mục nào trong launchd, `~/Library/LaunchAgents` và Keychain. Chưa thử trên chip Intel, chưa khởi động lại máy thật.
