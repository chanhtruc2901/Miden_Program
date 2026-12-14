# Miden Fit — Lịch Tập Đa Khách Hàng & Autoregulation PWA

Ứng dụng theo dõi lịch tập, tính toán tải trọng theo ma trận **RPE / Est. 1RM**, đếm giờ nghỉ có thông báo nền trên iPhone và đồng bộ 2 chiều với Google Sheets dành cho Coach Aiden & học viên.

## Điểm mới

- **Quản lý đa khách hàng (Multi-client):** Chạm chip tên học viên dưới tiêu đề `MIDEN FIT` (`👤 Bé Mi ▾`) để chuyển nhanh, thêm khách mới (tạo giáo án trống, sao chép giáo án sẵn có và xóa log cũ, hoặc quét từ tab Google Sheet), chỉnh sửa hoặc xóa khách trên máy.
  - **Bé Mi** (khách mặc định) giữ nguyên toàn bộ dữ liệu cũ (`App_State_DB!A1` và `App_Workout_Logs`).
  - **Khách mới** có thể dùng **chung file Google Sheet hiện tại** (tự động tách lưu ở tab `App_Clients_DB` và nhật ký ở tab `Logs - <Tên khách>`), dùng **Google Sheet / Apps Script riêng**, hoặc **chỉ lưu trên máy**. Khi quét Smart Scanner, mỗi khách chỉ quét đúng tên tab đã khai báo — không bao giờ quét nhầm giáo án của Bé Mi.
  - Có lớp bảo vệ tự động: App sẽ không đẩy dữ liệu của khách mới lên Sheet nếu Google Apps Script chưa được cập nhật lên bản đa khách (`BRIDGE_VERSION = 6`).
- **Báo hết giờ nghỉ khi thoát app / khóa màn hình (iPhone via `ntfy`):** Safari trên iOS tự tạm dừng JavaScript khi thoát app hoặc khóa máy, nên App tích hợp dịch vụ đẩy thông báo miễn phí **ntfy.sh**.
  - Khi bấm đếm giờ nghỉ (≥ 10 giây), App tự hẹn thông báo qua kênh riêng; bấm **+15s / -15s** sẽ dời giờ báo; bấm **✕** hủy giữa chừng sẽ hủy thông báo đang chờ; khi quay lại app, đồng hồ tự khôi phục mốc thời gian thực từ `localStorage`.
- **Hiệu năng & Offline 100%:** Vanilla CSS chuẩn bảng màu **Pantone Warm Neutrals** (`#E6DCCC` / `#3A2819`), **Web Audio API** thuần (không CDN), `manifest.json`, `sw.js`, icon Retina chữ `M` nâu Mocha thuần khiết trên nền trắng, cỡ chữ nhập liệu ≥ `16px` chống zoom trên iPhone Safari.
- **Sửa triệt để bộ quét Google Sheets (`google_apps_script_bridge.js`):** Loại bỏ cột ghi chú Coach Note (`2x7`, `3x6`) bị quét nhầm thành buổi tập ảo, chuẩn hóa ngày tháng US/VN (`12/11` → `Thứ 6 11/12`), sửa phân loại nhóm cơ `REAR DELT` và quét lịch sử `Plus Set Log`.

## Cách cài đặt trên iPhone (PWA)

1. Mở đường dẫn GitHub Pages của repo bằng **Safari** trên iPhone.
2. Chạm nút **Chia sẻ (Share)** ở thanh dưới → chọn **Thêm vào MH chính (Add to Home Screen)**.
3. Mở biểu tượng chữ **M** từ màn hình chính để chạy toàn màn hình như ứng dụng riêng.

## Cách bật báo hết giờ nghỉ khi thoát app (ntfy)

1. Cài ứng dụng miễn phí **ntfy** từ App Store trên iPhone và cho phép **Thông báo (Notifications)**.
2. Trong Miden Fit, chạm biểu tượng chuông **🔕** cạnh nút `⏱ 90s` → sao chép **Tên kênh** ngẫu nhiên có sẵn (mỗi người nên giữ bí mật tên kênh này như mật khẩu).
3. Mở app **ntfy** → bấm **+** → dán tên kênh → **Subscribe**.
4. Quay lại Miden Fit, bật công tắc **Bật báo hết giờ nghỉ qua ntfy** → bấm **Lưu cài đặt** → có thể bấm **Thử sau 15 giây** rồi khóa màn hình để kiểm tra. *(Lưu ý: `ntfy.sh` hỗ trợ hẹn trễ tối thiểu **10 giây**, nên các mức nghỉ dưới 10 giây chỉ kêu trong app.)*

## Cách cập nhật Google Apps Script (`Code.gs`)

> [!IMPORTANT]
> Bắt buộc dán nội dung tệp `google_apps_script_bridge.js` (bản `BRIDGE_VERSION = 6`) lên Google Apps Script và **triển khai phiên bản mới** thì tính năng đa khách hàng dùng chung Sheet mới đồng bộ được (và để sửa lỗi ngày `12/11` / buổi ảo ở Sheet hiện tại).

1. Mở file Google Sheet **Lịch tập bé Mi** (hoặc file Sheet riêng của khách nếu dùng Sheet riêng) → vào **Tiện ích mở rộng (Extensions)** → **Apps Script**.
2. Thay thế toàn bộ mã trong tệp `Code.gs` bằng nội dung tệp `google_apps_script_bridge.js` trong repo này và bấm **Lưu (Save)**.
3. Chọn **Triển khai (Deploy)** → **Quản lý nội dung triển khai (Manage deployments)** → bấm biểu tượng bút chì ✏️ ở bản triển khai hiện tại → mục *Phiên bản (Version)* chọn **Phiên bản mới (New version)** → bấm **Triển khai (Deploy)** (giữ nguyên URL cũ, không cần sửa URL trong App).

