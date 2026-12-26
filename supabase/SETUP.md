# Hướng dẫn Thiết lập Supabase Free cho MiTrack v9 (3 bước — ~5 phút)

## Bước 1 — Tạo project Supabase miễn phí (Region Singapore)
1. Vào [https://supabase.com](https://supabase.com) → **Start your project** → đăng nhập GitHub.
2. Bấm **New project**:
   - **Name:** `mitrack-db`
   - **Database Password:** tự chọn mật khẩu mạnh (lưu lại ở nơi an toàn).
   - **Region:** chọn **Southeast Asia (Singapore) — `ap-southeast-1`** (nhanh nhất từ Việt Nam).
   - **Pricing Plan:** **Free (\$0/month)**.
3. Đợi ~1 phút để project khởi tạo xong.

## Bước 2 — Tạo bảng, bật RLS & đặt App Access Token
1. Mở menu **SQL Editor → New query**.
2. Dán toàn bộ nội dung file [`001_init_mitrack.sql`](./migrations/001_init_mitrack.sql).
3. Tìm dòng:
   ```sql
   values (1, 'REPLACE_WITH_YOUR_SECRET_MITRACK_TOKEN')
   ```
   và **thay bằng 1 chuỗi bí mật riêng của 2 bạn** (ví dụ ≥ 16 ký tự, không dấu cách).
4. Bấm **Run** → thấy thông báo `Success. No rows returned`.
5. Vào **Project Settings → API** (hoặc **Connect**) copy lại 2 giá trị:
   - **Project URL** (`https://xxxxx.supabase.co`)
   - **anon public key** (`eyJhbGci...`)

## Bước 3 — Nạp dữ liệu Bé Mi + Bật Keep-Alive + Kết nối 2 iPhone
1. **(Tùy chọn kiểm tra trước):**
   ```bash
   node supabase/seed_from_sheet.mjs --dry-run
   ```
2. **Đẩy toàn bộ lịch tập & 1RM sạch (đã bỏ rác 200kg) lên Supabase:**
   ```bash
   SUPABASE_URL="https://xxxxx.supabase.co" \
   SUPABASE_ANON_KEY="eyJhbGci..." \
   MITRACK_TOKEN="mat-khau-bi-mat-cua-ban" \
   node supabase/seed_from_sheet.mjs
   ```
3. **Chống tự ngủ đông 7 ngày (Free Tier):**
   Trên GitHub Repo → **Settings → Secrets and variables → Actions → New repository secret**, thêm 3 secret:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `MITRACK_TOKEN`
   Workflow `.github/workflows/keepalive.yml` sẽ tự động ping mỗi **4 ngày/lần**.
4. **Kết nối trên 2 máy iPhone:**
   - Máy 1: Mở MiTrack → bấm nút **Sync** ở header → dán **URL**, **Anon Key**, **App Access Token** → bấm **Save & Test**.
   - Bấm **📋 Copy Config** → gửi chuỗi `MITRACKCFG1:...` qua Zalo/iMessage sang máy bé Mi.
   - Máy 2: Mở MiTrack → bấm **Sync** → bấm **📥 Paste & Connect** là tự động kết nối & đồng bộ 2 chiều!

## Bước 4 — Bật AI Chụp Ảnh Ước Lượng Khẩu Phần (Tùy chọn, 2 lệnh)
Tính năng **Scan Plate** trong tab *Nutrition* dùng **Gemini 2.5 Flash Vision** qua Supabase Edge Function (`zero-storage`: không lưu ảnh gốc lên server, xác thực bằng chính `x-mitrack-token` hiện có).
1. Lấy API key miễn phí tại Google AI Studio (`GEMINI_API_KEY`).
2. Chạy 2 lệnh sau với Supabase CLI (đã login & `supabase link` vào project):
   ```bash
   supabase secrets set GEMINI_API_KEY="your-gemini-api-key"
   supabase functions deploy estimate-meal-portions --no-verify-jwt
   ```
3. Mở MiTrack → tab **Nutrition** → bấm **Scan Plate** trên bất kỳ bữa ăn nào để chụp và tự quy đổi phần ăn bàn tay! *(Nếu chưa deploy vẫn có nút **Try Demo Preview** để xem trước toàn bộ luồng).*

