# nextcore-agent-public

[English](README.en.md)

CRM hội thoại chạy trên máy của bạn: khách nhắn qua web chat, Agent trả lời theo luật, bảng sản phẩm và tài liệu của bạn, chỗ không chắc thì gọi người. Nhân viên xem và trả lời trong hộp thư. Một doanh nghiệp mỗi máy chủ, dữ liệu nằm trong một tệp SQLite.

## Chạy thử

Cần Docker có Compose.

```
docker compose up -d --build --wait
bash cong-cu/thu-compose.sh
```

Mở `http://127.0.0.1:8080`, đăng nhập bằng khoá quản trị được tạo ở lần chạy đầu:

```
docker compose exec crm node may-chu/chay.mjs khoa
```

Nhắn thử với vai khách ở `http://127.0.0.1:8080/thu`, tin hiện ngay trong hộp thư. Lần đầu máy chủ nạp dữ liệu mẫu của một tiệm cà phê trong `mau/`. Không dùng Docker thì cài Node.js 24, dựng giao diện bằng `npm ci --prefix giao-dien && npm run build --prefix giao-dien`, rồi chạy `npm start`.

| Mục | Việc |
|---|---|
| Hộp thư | Đọc và trả lời, tiếp quản hoặc trả lại cho Agent, thẻ, việc cần làm, ghi chú nội bộ, xem vì sao Agent trả lời như vậy |
| Kết nối | Web chat, ghép máy chạy Connector, nick Zalo cá nhân |
| Quy trình | Luật Khi / Và / Thì, quy trình hỏi nhiều bước, chạy thử trước khi lưu, quay lại bản cũ |
| Dữ liệu | Bảng sản phẩm, nhập CSV, tài liệu và hỏi đáp |
| LLM | Nhà cung cấp, tên mô hình, khoá |

Chưa đặt mô hình thì Agent trả lời theo luật và bảng sản phẩm, câu khác thì gọi người. Muốn Agent trả lời từ tài liệu, vào mục LLM chọn nhà cung cấp và nhập khoá; máy chủ gọi thử mô hình rồi mới lưu, khoá được mã hoá trong tệp dữ liệu. Mô hình phải có API kiểu OpenAI và hỗ trợ gọi công cụ, chạy trên máy của bạn cũng được. Cũng có thể đặt `LLM_URL`, `LLM_KEY`, `LLM_MODEL` trong `.env`, xem `.env.example`. Khi đó nội dung chat của khách được gửi tới dịch vụ bạn chọn.

## Đưa dữ liệu vào bằng API

Mọi việc dưới đây cũng làm được trên giao diện.

```
KHOA=$(docker compose exec -T crm node may-chu/chay.mjs khoa)
curl -X PUT  -H "Authorization: Bearer $KHOA" --data-binary @san-pham.csv  http://127.0.0.1:8080/api/quan-tri/cau-hinh/san-pham
curl -X PUT  -H "Authorization: Bearer $KHOA" --data-binary @luat.json     http://127.0.0.1:8080/api/quan-tri/cau-hinh/luat
curl -X POST -H "Authorization: Bearer $KHOA" -d '{"kind":"SITEMAP","uri":"https://shop.example/sitemap.xml"}' http://127.0.0.1:8080/api/quan-tri/tri-thuc
```

| Đường dẫn dưới `/api/quan-tri/` | Việc |
|---|---|
| `GET hoi-thoai` · `GET hoi-thoai/<số>` | Danh sách, hội thoại chờ người đứng đầu · chi tiết |
| `POST hoi-thoai/<số>/tin` `{"chu"}` | Người trả lời; Agent dừng ở hội thoại đó |
| `POST hoi-thoai/<số>/che-do` `{"cheDo"}` | `AUTO` trả lại cho Agent · `HUMAN` · `PAUSED` |
| `GET` `PUT` `cau-hinh/<tên>` | `chung` · `giong` · `luat` · `san-pham` (CSV) · `tra-loi-nhanh`. Mẫu trong `mau/` |
| `GET` `POST` `tri-thuc` | Nguồn tài liệu. `kind`: `URL` · `SITEMAP` · `GSHEET` · `CSV` |
| `GET khach` | Khách để lại liên hệ |
| `connector/…` | Mã ghép máy, xác nhận vân tay, thu hồi, bật tắt tài khoản |

Khung chat của riêng bạn gọi `POST /api/chat/phien`, `POST /api/chat/tin`, `GET /api/chat/tin?sau=<mã>&cho=20`. Trang ở tên miền khác thì khai tên miền đó trong `NGUON_CHO_PHEP`. Trước khi mở ra internet, đặt máy chủ sau một reverse proxy có HTTPS.

## Agent làm gì với một tin

1. Xét luật từ trên xuống, luật khớp đầu tiên thắng. Luật có thể gửi câu cố định, gắn nhãn, gọi người hoặc im lặng mà không gọi mô hình.
2. Tra bảng sản phẩm bằng chữ khách gõ, rồi cho mô hình tra tài liệu.
3. Kiểm câu trả lời: giá phải khớp dòng đã tra, link và số điện thoại phải có trong tài liệu, ý phải dẫn được nguồn. Sai thì bắt viết lại một lần, vẫn sai thì đọc thẳng dòng trong bảng hoặc nói chưa có thông tin.
4. Chỉ gửi khi chưa có người tiếp quản.

Các bước này bớt sai chứ không loại hết sai. Hãy đọc hội thoại trong những ngày đầu.

## NextCore Connector

`connector/` là chương trình chạy trên máy của bạn, giữ phiên nền tảng ở đó và chỉ gọi ra máy chủ CRM. Repo có giao thức, lõi, bộ cài, bộ kiểm tuân thủ và hai bộ nối: Zalo cá nhân, và cơ sở dữ liệu chỉ đọc (MySQL/MariaDB, PostgreSQL). Bộ cài và `cai.sh` không có địa chỉ máy chủ mặc định: truyền `--may-chu https://…` hoặc đặt `NC_MAY_CHU`. Xem [connector/README.md](connector/README.md).

**Zalo không cho phép tự động hoá nick cá nhân, và có thể hạn chế hoặc khoá tài khoản.** Vì vậy bộ nối nằm riêng ở `connector/bo-noi-zalo/`, không có trong bộ cài, cài xong vẫn tắt và phải đồng ý rủi ro mới bật được. Tài khoản tạo trên máy chủ này cũng luôn bắt đầu ở trạng thái tắt. Chỉ hai thư mục bộ nối và `giao-dien/` dùng gói npm. Dựng bộ nối Zalo:

```bash
openssl genpkey -algorithm ed25519 -out khoa.pem                 # giữ kín, không đưa vào git
openssl pkey -in khoa.pem -pubout -out connector/khoa-cap-nhat.pub
npm ci --prefix connector/bo-noi-zalo
node connector/bo-noi-zalo/dung.mjs --khoa khoa.pem --ra ra      # ra/bo-noi-zalo.ncgoi
```

Bộ cài và bộ nối phải ký cùng một khoá. Ghép máy ở mục Kết nối, thêm nick, bật nick rồi quét mã QR ngay trên trang.

Bộ nối cơ sở dữ liệu dựng y như vậy, thay `bo-noi-zalo` bằng `bo-noi-csdl`. Nó chỉ chạy `SELECT` và giữ mật khẩu trên máy của bạn. Máy chủ mẫu chưa lưu sản phẩm mà bộ nối này gửi lên.

## Chưa có

- Khung chat nhúng dựng sẵn cho website. Hiện có API và một trang thử.
- Bộ nối Telegram, Fanpage, Zalo OA, TikTok.
- Nhiều doanh nghiệp, nhiều nhân viên, phân quyền.
- Gửi và nhận tệp đính kèm.

## Thử và đóng góp

```
npm test          # máy chủ và Connector, Node.js 24, không cần cài gói nào; chạy trong container thì thêm --init cho docker run
npm run quet      # quét khoá, mật khẩu, địa chỉ máy trước khi đẩy mã
```

Báo lỗ hổng bảo mật qua mục Security của repo, đừng mở issue công khai.

Giấy phép [Apache 2.0](LICENSE). Tên và logo NextCore không nằm trong giấy phép, xem [NOTICE](NOTICE).
