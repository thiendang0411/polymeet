> **Điền khóa API:** mở `/admin` → mục **Khóa API** (đăng nhập quản trị; trên máy chạy server thì vào thẳng). Khóa được lưu lại và áp dụng ngay, không cần khởi động lại.

# PolyMeet — Họp & chat quốc tế, phiên dịch tức thì, giọng đọc AI

Mỗi người chọn **ngôn ngữ của mình** ngay khi mở link mời. Toàn bộ giao diện, tin nhắn, phụ đề và giọng đọc đều theo ngôn ngữ đó.

## Chạy
```
npm install
npm start
```
Mở http://localhost:3000 → **Tạo phòng họp** → **Sao chép link mời** gửi cho đối tác.

## Khóa API (quyết định tốc độ và chất lượng)
Không có khóa, app vẫn chạy bằng nguồn dịch miễn phí (Google Translate công khai, MyMemory) và giọng đọc của trình duyệt. Muốn dùng cho họp thật với đối tác, nên đặt:

| Biến môi trường | Dùng cho | Ghi chú |
|---|---|---|
| `GOOGLE_TRANSLATE_API_KEY` | Phụ đề **tức thì** khi đang nói (~0,1–0,2 giây) | Google Cloud Translation v2 |
| `ANTHROPIC_API_KEY` | Bản dịch **chuẩn** cho câu hoàn chỉnh và chat, hiểu ngữ cảnh/thuật ngữ, dịch giao diện chất lượng cao | Mặc định model `claude-haiku-5-5` (`TRANSLATE_MODEL`) |
| `DEEPL_API_KEY` | Thay thế/dự phòng cho Google (các cặp châu Âu, Nhật, Hàn, Trung) | Khóa `:fx` tự dùng gói Free |
| `ELEVENLABS_API_KEY` | **Giọng AI tự nhiên**, đọc liền mạch (ưu tiên) | Model `eleven_flash_v2_5`, stream |
| `OPENAI_API_KEY` | Giọng AI thay thế (`gpt-4o-mini-tts`) | Dùng khi không có ElevenLabs |

```powershell
$env:GOOGLE_TRANSLATE_API_KEY="..."; $env:ANTHROPIC_API_KEY="sk-ant-..."; $env:ELEVENLABS_API_KEY="..."; npm start
```

Tuỳ chọn khác:
- `TRANSLATE_FAST_ORDER` / `TRANSLATE_QUALITY_ORDER`: thứ tự nhà cung cấp, vd. `google,deepl,gfree,claude,mymemory`
- `TRANSLATE_FREE_GOOGLE=0`: tắt nguồn Google Translate công khai (không chính thức)
- `ELEVENLABS_VOICES_FEMALE` / `ELEVENLABS_VOICES_MALE`, `OPENAI_VOICES_FEMALE` / `OPENAI_VOICES_MALE`: danh sách voice id, cách nhau bởi dấu phẩy
- `I18N_PREWARM=0`: không dịch sẵn giao diện lúc khởi động (chỉ chạy khi có khóa trả phí)
- `MYMEMORY_EMAIL`, `MAX_FILE_MB` (mặc định 50), `PORT`

## Tính năng
- **Link mời → chọn ngôn ngữ trước tiên**, giao diện tự hiển thị theo ngôn ngữ đó (18 ngôn ngữ; tiếng Anh/Việt có sẵn, ngôn ngữ khác server dịch một lần rồi lưu)
- **Phòng chờ**: chủ phòng duyệt / từ chối / cho vào tất cả; khách đã duyệt quay lại không phải chờ
- **Quyền chủ phòng**: tắt mic (kèm khoá không cho tự bật), tắt camera, dừng chia sẻ màn hình, hạ tay, tắt mic tất cả, mời ra (cấm vào lại), đặt đồng chủ phòng, khoá phòng, bật/tắt quyền chia sẻ màn hình, kết thúc họp cho mọi người
- **Bối cảnh & thuật ngữ cuộc họp**: chủ phòng nhập tên công ty, sản phẩm, từ chuyên ngành để bản dịch dùng đúng thuật ngữ (dùng khi có Claude)
- **Phiên dịch giọng nói**: câu đang nói được dịch nhanh mỗi ~250ms, câu hoàn chỉnh được dịch lại bản chuẩn (streaming)
- **Giọng đọc AI liền mạch**: đọc cả câu, tải trước câu kế tiếp, tự tăng tốc nhẹ khi tồn câu, mỗi người nói một giọng; giọng gốc tự hạ âm lượng như phiên dịch cabin
- **Trình chiếu**: chia sẻ màn hình tự chuyển mọi người sang chế độ sân khấu, ghim người, toàn màn hình, hình-trong-hình
- Chat tự dịch (xem bản gốc), trả lời, ghim, thả cảm xúc, @nhắc tên, tìm kiếm, gửi file/ảnh/tin nhắn thoại
- **Biên bản AI** (tab Biên bản): Claude tóm tắt nội dung chat và lời nói, rút ra kết luận, phân công việc cho từng thành viên (người thực hiện, thời hạn, mức ưu tiên); tải file **Word** theo thể thức văn bản hành chính (A4, lề 2/2/3/1,5 cm, Times New Roman, quốc hiệu, bảng phân công, chữ ký). Model mặc định `claude-opus-5-5` (`MINUTES_MODEL`)
- **Gửi biên bản qua email**: khi rời phòng hoặc khi chủ phòng bấm *Kết thúc cuộc họp cho mọi người*, mỗi người được hỏi có muốn nhận biên bản qua email; biên bản (kèm file Word, theo ngôn ngữ của người nhận) được gửi khi cuộc họp kết thúc
- **Trang quản trị** (`/admin`): tài khoản gốc `admin`/`admin` **bắt buộc đổi mật khẩu ngay lần đầu**. Thanh menu bên trái gồm:
  - **Tổng quan**: số cuộc họp đang diễn ra, số người, người đang chờ duyệt, các việc cần chú ý; tạo phòng họp mới.
  - **Cuộc họp** → **Quản lý** từng phòng: đồng hồ và thời lượng (gia hạn +15/+30/+60′, đặt tổng thời lượng); **người tham gia** (tắt/khóa mic, tắt camera, dừng chia sẻ, ghim, đồng chủ phòng, mời ra, chặn theo thiết bị/IP/tên); **phòng chờ** (duyệt, từ chối, chặn); **trò chuyện** kể cả tin riêng, xóa tin; **lời nói** đã nhận dạng; **thành viên**; **cài đặt phòng** (tên, bối cảnh dịch, 7 quyền). Gửi thông báo hiện lên màn hình mọi người, vào phòng với quyền chủ phòng, khóa, kết thúc, xóa phòng. Người trong phòng không thấy quản trị đang xem (chỉ dùng đúng quy định pháp luật về quyền riêng tư).
  - **Lịch sử họp**: toàn bộ chat (cả tin riêng), lời nói và biên bản của các cuộc họp đã kết thúc; tìm theo nội dung, ngày; tải Word / .txt; xóa.
  - **Thống kê**: số cuộc họp, biên bản AI, email đã gửi theo 7/30/90 ngày.
  - **Chặn & giới hạn**: thời lượng mặc định, báo trước khi hết giờ, số người tối đa mỗi phòng, số cuộc họp cùng lúc; danh sách chặn theo tên / thiết bị / IP.
  - **Email & thông báo**: email nhận thông báo khi cuộc họp bắt đầu / kết thúc / hết giờ / có người bị mời ra / bị chặn; gửi thử; hướng dẫn gửi bằng Gmail.
  - **Khóa API**: đủ 10 khóa chia nhóm (dịch thuật, giọng đọc, email, lưu trữ), có nút kiểm tra.
  - **Tài khoản**: đổi tên đăng nhập, mật khẩu, đăng xuất.
- **Chủ phòng gửi lịch họp qua email**: nút *Gửi lịch họp qua email* trong phòng — gửi cho thành viên liên kết phòng kèm tệp lịch `.ics` (nhắc trước 10 phút).
- **Lưu cuộc họp về email**: đặt email nhận ở mục *Email & thông báo* (hoặc biến `ADMIN_EMAIL`) để mỗi cuộc họp kết thúc được gửi bản lưu (Word + .txt + .json)
- Số tin chưa đọc hiện trên tiêu đề và biểu tượng tab trình duyệt
- Giao diện Glassmorphism, tab trượt, hiệu ứng chuyển màn hình
- **Vào trễ**: người vào sau hơn 2 phút được AI tóm tắt nhanh những gì đã bàn.
- **Hỏi AI** (tab Biên bản): hỏi về nội dung các cuộc họp của phòng, AI chỉ trả lời theo dữ liệu đã ghi.
- **Việc cần làm**: AI lấy việc từ biên bản kèm người phụ trách và hạn; tự nhắc qua email/Zalo trước hạn 1 ngày và khi quá hạn.
- **Bảng trắng PDF**: AI rà tài liệu và đề xuất góp ý; *Xuất bản đã sửa* tạo bản PDF mới áp dụng các đề xuất được chấp nhận, kèm trang tổng hợp; nút *So sánh* xem trước/sau. Khung chat nhóm hiện bên phải khi mở bảng trắng (bật/tắt, kéo mép để chỉnh độ rộng); có nút thu nhỏ bảng trắng thành thẻ góc màn hình.
- **Sửa chung Word / Excel**: file .docx, .xlsx, .csv gửi trong chat có nút *Mở để sửa cùng*. Excel: bảng tính có công thức (SUM, AVERAGE, IF, VLOOKUP, SUMIF…), sao chép/dán từ Excel, nhiều trang tính; giữ nguyên định dạng file gốc. Word: gõ chữ, tiêu đề, đậm/nghiêng/gạch, danh sách, căn lề, bảng. Mọi người thấy thay đổi và vị trí của nhau ngay; *Tải xuống* hoặc *Lưu bản mới* (gửi vào chat). Bản Word lưu lại không giữ ảnh và định dạng phức tạp của file gốc.
- **Giao diện**: `public/skin.css` (phòng họp) và `admin/assets/skin.css` (quản trị) là lớp chất liệu sứ, phím bấm, kính lỏng; cảnh 3D Three.js ở `public/scene/studio.js` (máy không có WebGL tự dùng nền tĩnh).
- **Vẽ lên màn hình đang chia sẻ**: bút, mũi tên, khung, bút tự mờ; người chia sẻ bật/tắt quyền vẽ và mở được cửa sổ nổi để thấy nét vẽ khi ở ứng dụng khác (Chrome/Edge). Nét vẽ không lưu lại khi dừng chia sẻ (`public/screenpen.js`).
- **Bình chọn**: nút biểu đồ cạnh ô chat và trên thanh cuộc gọi (điện thoại: nút kẹp giấy hoặc menu thêm). Chọn một hoặc nhiều phương án, thanh kết quả đầy dần theo lượt chọn, ai cũng thấy ai đã chọn gì.
- **Bài thi trắc nghiệm**: chủ phòng và điều phối viên tạo; hỏi từng câu trong chat hoặc cả bài trên một trang, có thời gian làm bài, điểm từng câu và điểm đạt. Giờ tính từ lúc thành viên bấm Bắt đầu; hết giờ máy chủ tự nộp. Đáp án chỉ nằm ở máy chủ (`cards.js`), không gửi cho người đang làm bài. Nội dung bình chọn và bài thi được dịch theo ngôn ngữ từng người (`public/polls.js`).
- **Phông nền ảo và làm đẹp khuôn mặt**: lần đầu bấm camera hiện màn hình xem trước; chọn làm mờ, 6 phông có sẵn (văn phòng, phòng họp, quán cà phê, thư viện, phòng khách, sân vườn) hoặc ảnh riêng; chỉnh mịn da, sáng mặt, ấm màu; đổi được khi đang họp. Xử lý ngay trên máy người dùng, không gửi hình thô lên máy chủ (`public/camfx.js`, `public/camfx-worker.js`; mô hình MediaPipe Selfie Segmentation chạy bằng TensorFlow Lite trong luồng riêng, chỉ dùng bộ xử lý, xem `public/seg/README.md`). Hiệu ứng hỏng khi đang dùng phông nền thì camera tự tắt để không lộ phòng thật.
- **File chung khi đang họp video**: mở bảng trắng hoặc Word/Excel thì khung hình mọi người và nút mic, camera thu xuống dải dưới cùng; người trong cuộc gọi nhận lời mời *Xem theo*.
- **Nói thay gõ** và tin thoại kèm chữ (Chrome/Edge), **chia sẻ màn hình một chạm**, giữ phím cách để nói.
- **Trang giới thiệu** (`/`): tự hiện theo ngôn ngữ của khách, có phim 45 giây (`public/site/film.js`, chữ trong phim đổi theo ngôn ngữ). Ứng dụng nằm ở `/app`.
- **Ngôn ngữ theo quốc gia**: chưa tự chọn thì mỗi lần mở đều theo quốc gia của địa chỉ IP (`geo.js`, tra ngay trên máy chủ); đã tự chọn thì giữ nguyên.
- **Tạo cuộc họp**: tên cuộc họp bắt buộc; công ty, người tổ chức, mô tả tùy chọn, khách thấy trước khi vào phòng.
- **Cài thành ứng dụng**: nút *Cài ứng dụng PolyMeet* ở trang chủ và trong Cài đặt (iPad/iPhone qua Safari, Android và máy tính qua Chrome/Edge); mất mạng thì hiện trang báo và tự mở lại.
- **Cuộc họp của tôi**: cột bên phải liệt kê các cuộc họp đang diễn ra mà mình tham gia (tổ chức hoặc được mời), báo đỏ khi có người nhắc tên hoặc nhắn riêng lúc mình không xem phòng đó. Cuộc họp mới chỉ tạo được từ trang chủ.
- **Giữ chỗ khi mất kết nối**: chuyển ứng dụng, khóa màn hình hoặc rớt mạng thì vẫn ở trong phòng (*tạm vắng*, tối đa 10 phút; đang ở cuộc họp khác thì giữ lâu hơn), quay lại là vào thẳng và tin gõ dở được gửi bù. Có Supabase thì chat còn nguyên khi máy chủ khởi động lại; file đính kèm trên gói Render Free thì không.
- **Rê chuột vào tên người** (ô video, danh sách thành viên, tin nhắn) để mở nhanh nhắn riêng, gắn thẻ hoặc các thao tác khác.
- **Từ điển thuật ngữ** (trang quản trị): thuật ngữ công ty dùng chung cho mọi bản dịch AI.
- **Zalo**: mời họp, nhắc lịch, nhắc việc qua Zalo ZNS. Cần Zalo Official Account đã xác thực, đăng ký ZNS và mẫu tin được duyệt (tham số đặt tên `name`, `title`, `time`, `link`, `task`, `deadline`); nhập token và mã mẫu ở trang quản trị → Khóa API.

## Cuộc gọi qua mọi mạng (TURN)

Hai người ở hai mạng khác nhau (4G, Wi-Fi công ty) có thể không thấy hình, không nghe tiếng nếu chỉ có STUN. Vào trang quản trị, mục Khóa API, nhóm "Cuộc gọi video qua mọi mạng": dán Key ID và API token TURN của Cloudflare (gói miễn phí), hoặc địa chỉ máy chủ TURN riêng (`TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`). Chỉ người đã vào phòng mới nhận được mật khẩu TURN tạm (qua kết nối Socket.IO, sự kiện `ice`).

## Lưu ý khi dùng thật
- Micro/camera cần **HTTPS**: dùng `cloudflared tunnel --url http://localhost:3000` hoặc deploy lên VPS/Render/Railway.
- Nhận dạng giọng nói cần **Chrome hoặc Edge**. Không có khóa giọng AI thì nên dùng **Edge** (giọng "Natural" của Microsoft nghe tự nhiên hơn hẳn).
- Lệnh của chủ phòng với mic/camera được thực thi ở máy người nhận và server (media đi trực tiếp giữa các máy, WebRTC mesh), phù hợp ~2–6 người; đông hơn nên dùng SFU (LiveKit, mediasoup).
- Mạng công ty/4G khắt khe có thể cần **TURN server**: thêm vào `ICE` trong `public/app.js`.
- Phòng, tin nhắn, ghim lưu trong `data/rooms`; file trong `uploads/`; bản dịch giao diện trong `data/i18n`.

## Gửi email biên bản
| Biến | Ý nghĩa |
|---|---|
| `GMAIL_SCRIPT_URL` | **Dễ nhất**: gửi bằng chính Gmail của bạn qua Google Apps Script, không cần đăng ký dịch vụ email (~100 thư/ngày). Script và 5 bước hướng dẫn có sẵn ở trang `/admin` |
| `BREVO_API_KEY` | Khuyên dùng: miễn phí 300 thư/ngày, chỉ cần xác minh 1 địa chỉ gửi (Gmail cũng được). Chạy được trên Render Free |
| `RESEND_API_KEY` | Thay thế; cần xác minh tên miền để gửi cho người khác |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Máy chủ SMTP riêng (Render Free chặn cổng SMTP) |
| `MAIL_FROM` | Địa chỉ người gửi đã xác minh, ví dụ `ten@gmail.com` |
| `ADMIN_EMAIL` | Nhận bản lưu mỗi cuộc họp (Word + toàn bộ chat) |
| `MEETING_END_GRACE_SEC` | Số giây chờ sau khi người cuối cùng rời phòng mới chốt cuộc họp (mặc định 120) |

## Đưa lên mạng miễn phí (Render Free)

1. Đưa repo này lên GitHub.
2. Vào https://dashboard.render.com → **New → Blueprint** → chọn repo → **Apply**. Render đọc `render.yaml` và tự cấu hình.
3. Điền khóa API ở tab **Environment** của dịch vụ `polymeet` (có thể để trống, app vẫn chạy bằng dịch miễn phí).
4. Link app có dạng `https://polymeet-xxxx.onrender.com`.

Giới hạn gói Free: ngủ sau 15 phút không ai dùng (lần mở đầu tiên chờ khoảng 1 phút); khi khởi động lại thì file đã gửi và cài đặt phòng trên đĩa bị xóa. Link mời và quyền chủ phòng **vẫn giữ nguyên** nhờ `ROOM_SECRET`.

## Lưu trữ bền vững bằng Supabase (miễn phí, khuyên dùng)

Gói Render Free mất ổ đĩa khi khởi động lại. Bật Supabase để **tài khoản quản trị, cài đặt, khóa API đã nhập ở `/admin` và lịch sử cuộc họp** không bị mất:

1. Tạo project miễn phí ở https://supabase.com (hoặc dùng project sẵn có).
2. Chạy migration trong thư mục [`supabase/`](supabase/) (SQL Editor → dán file `polymeet_storage.sql` → Run) để tạo schema `polymeet` và các hàm `pm_*`.
3. Vào **Project Settings → API**, lấy **Project URL** và **publishable key** (`sb_publishable_...`).
4. Trên Render, đặt `SUPABASE_URL` và `SUPABASE_KEY` ở tab **Environment**, rồi deploy lại.

Dữ liệu nằm trong schema riêng `polymeet`, chỉ truy cập được qua các hàm `pm_*` có kiểm tra một mã bí mật suy ra từ `ROOM_SECRET` của chính máy chủ (publishable key là khóa công khai nên để lộ cũng không đọc được dữ liệu). Khóa API lưu trong Supabase được **mã hoá AES-256-GCM** bằng khóa dẫn xuất từ `ROOM_SECRET`. Project Supabase Free tạm dừng sau 7 ngày không hoạt động — mở lại trong bảng điều khiển Supabase.
