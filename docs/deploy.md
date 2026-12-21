# Hướng dẫn đưa hệ thống lên mạng (deploy) từ con số 0

Dành cho người chưa từng dùng Cloudflare, Neon hay GitHub Actions. Làm lần lượt từ trên xuống. Giá, hạn mức và tên nút bấm được đối chiếu với tài liệu chính thức ngày **19/12/2026**; chỗ nào ghi **(chưa kiểm)** là chưa xác minh được. Giao diện các dịch vụ hay đổi, thấy khác thì theo tài liệu gốc ở cuối mỗi mục.

> **Chưa ai chạy thật quy trình này.** Hệ thống mới được test trên máy (DB nhúng, kho file giả lập). Lần deploy đầu nên làm khi có thời gian xử lý lỗi, và chưa giao cho học sinh ngay.

Hệ thống gồm:

| Phần | Dịch vụ | Chứa gì |
|---|---|---|
| Web + API | Cloudflare Workers (tên Worker: `ttc`) | Mã chương trình, cron 4 phút |
| Ảnh, PDF | Cloudflare R2 (bucket `ttc-assets`) | File |
| Cơ sở dữ liệu | Neon Postgres | Tài khoản, đề, bài làm |
| Nút deploy | GitHub Actions | Test, cập nhật DB, đẩy lên Cloudflare |

**Chuẩn bị:** một email riêng cho hệ thống (nên là email của thầy, vì thầy là chủ dữ liệu); thẻ Visa/Mastercard (cho R2 và nếu mua tên miền); tài khoản GitHub có quyền ghi vào repo; máy có Node ≥ 22 và pnpm. Bật xác thực 2 lớp cho Cloudflare, Neon, GitHub. Tự tay nhập mật khẩu và số thẻ, không đưa cho ai hay AI nào.

Thứ tự: 1 Cloudflare → 2 Neon → 3 GitHub secrets → 4 bấm nút deploy → 5 secrets của Worker → 6 tài khoản giáo viên → 7 tên miền → 8 kiểm tra.

## 1. Cloudflare

### 1.1. Tạo tài khoản

1. Mở https://dash.cloudflare.com/sign-up, nhập email và mật khẩu.
2. Vào hộp thư, bấm link xác nhận email.
3. Vào **Workers & Pages** một lần. Nếu được hỏi tên miền phụ `workers.dev` thì đặt một tên (ví dụ `toanthucchien`); web tạm sẽ là `https://ttc.<tên>.workers.dev`. **(chưa kiểm** tên nút chính xác)

### 1.2. Bật R2 và tạo bucket

1. **Storage & databases** → **R2** → **Overview** → hoàn tất bước đăng ký (checkout) gói R2.
2. Tài liệu Cloudflare yêu cầu qua bước "checkout" để thêm gói R2. Bước này **thường đòi thẻ thanh toán** dù dùng trong hạn mức miễn phí **(chưa kiểm** trên trang chính thức có bắt buộc thẻ hay không; cứ chuẩn bị sẵn).
3. Tạo bucket: **Create bucket** → tên **đúng** `ttc-assets` (tên này ghi trong `apps/api/wrangler.jsonc`) → vị trí để tự động hoặc Asia-Pacific **(chưa kiểm** nhãn trên giao diện) → loại **Standard**. Không bật truy cập công khai.

Hoặc tạo bằng lệnh:

```powershell
pnpm install
pnpm --filter @ttc/api exec wrangler login
pnpm --filter @ttc/api exec wrangler r2 bucket create ttc-assets
```

Tài liệu: [R2 get started](https://developers.cloudflare.com/r2/get-started/), [giá R2](https://developers.cloudflare.com/r2/pricing/).

### 1.3. Account ID

**Workers & Pages** → khung **Account Details** → nút sao chép cạnh **Account ID**. (Hoặc `Ctrl+K` → gõ "Copy account ID".) Ghi lại. [Tài liệu](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/).

### 1.4. API token cho GitHub

1. Mở https://dash.cloudflare.com/profile/api-tokens (hoặc trang **Account API tokens**) → **Create Token**.
2. Chọn mẫu **Edit Cloudflare Workers**.
3. Kiểm trong danh sách quyền phải có ít nhất:
   - Account → **Workers Scripts** → **Edit**
   - Account → **Workers R2 Storage** → **Edit**
   - Account → **Account Settings** → **Read**

   Thiếu thì bấm thêm. **(chưa kiểm** danh sách đầy đủ của mẫu; Cloudflare đang đổi cách đặt tên quyền.)
4. **Account Resources**: chỉ chọn đúng tài khoản của mình. **Zone Resources**: để mặc định của mẫu (nếu bắt chọn, chọn các zone của tài khoản).
5. **Create Token** → sao chép ngay (chỉ hiện một lần).

[Tài liệu](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/).

## 2. Neon (cơ sở dữ liệu)

1. Mở https://neon.com → **Sign up** (gói **Free**, không cần thẻ).
2. **New project**:
   - Tên: `ttc`
   - Postgres: **17**
   - Region: **AWS Asia Pacific (Singapore)** — `aws-ap-southeast-1`. **Không đổi được sau khi tạo.**
3. Cỡ compute: vào cài đặt compute của nhánh chính, đặt autoscaling **tối thiểu 0,25 CU và tối đa 0,25 CU** để tiết kiệm giờ miễn phí. **(chưa kiểm** đường bấm)
4. Lấy chuỗi kết nối: nút **Connect** trên trang project → chọn branch, database, role. Mặc định là chuỗi có **Connection pooling** (tên máy chứa `-pooler`). Lấy hai bản:
   - **Pooled** → dùng cho `DB_URL` của Worker.
   - **Tắt Connection pooling** (direct) → dùng cho `DATABASE_URL` (cập nhật cấu trúc DB, sao lưu).

   Dạng: `postgresql://<role>:<mật khẩu>@<endpoint>.ap-southeast-1.aws.neon.tech/<db>?sslmode=require`. Đây là mật khẩu DB, giữ kín.

Gói Free: **100 CU-giờ/tháng** mỗi project (ở 0,25 CU là khoảng 400 giờ DB thức), **1 GB** dung lượng, tự ngủ sau **5 phút** không dùng (không tắt được), khôi phục lịch sử trong **6 giờ**. Cron của hệ thống giữ DB thức buổi tối 18h–23h giờ Việt Nam: khoảng 150 giờ ≈ 38 CU-giờ/tháng, còn trong hạn mức.

[Giá Neon](https://neon.com/pricing), [vùng](https://neon.com/docs/introduction/regions), [chuỗi kết nối](https://neon.com/docs/connect/connection-string).

## 3. GitHub secrets

Repo trên GitHub → **Settings** → **Secrets and variables** → **Actions** → tab **Secrets** → **New repository secret**. Tạo đúng 3 cái, đúng tên (`.github/workflows/deploy.yml` đọc theo tên này):

| Tên | Giá trị |
|---|---|
| `CLOUDFLARE_API_TOKEN` | token ở mục 1.4 |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID ở mục 1.3 |
| `DATABASE_URL` | chuỗi kết nối Neon **direct** |
| `TEACHER_PASSWORD` | mật khẩu đầu tiên của thầy (xem mục 6) |

[Tài liệu](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).

## 4. Deploy bằng nút bấm

Deploy **chỉ chạy khi bấm nút**. Push hay merge vào `main` không tự đưa lên mạng (chỉ chạy CI kiểm tra).

1. Code cần deploy đã được **merge vào `main`** (nút chỉ hiện khi file `deploy.yml` nằm trên nhánh mặc định).
2. Repo → tab **Actions** → cột trái chọn **deploy** → **Run workflow** → **Branch: main** → **Run workflow**.
3. Bấm vào lượt chạy để xem. Các bước: cài đặt → typecheck → test → build web → **Migrate database** → **Backfill question search text** → **Deploy Worker**.
4. Tất cả xanh là xong. Log bước deploy in ra địa chỉ `https://ttc.<tên>.workers.dev`.

Chọn nhánh khác `main` thì job bị bỏ qua. Cần quyền ghi (write) vào repo mới thấy nút. [Tài liệu](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).

## 5. Secrets và biến của Worker

Làm **sau lượt deploy đầu** (khi đó Worker `ttc` mới tồn tại). Trước khi đặt `DB_URL`, web mở được nhưng đăng nhập sẽ lỗi.

| Tên | Bắt buộc | Loại | Giá trị |
|---|---|---|---|
| `DB_URL` | Có | **Secret** | chuỗi kết nối Neon **pooled** |
| `ZALO_URL` | Không | **Secret** | link Zalo, ví dụ `https://zalo.me/<số>` |
| `TURNSTILE_SITE_KEY` | Không | **Secret** | Site key của Turnstile (mục 5.1) |
| `TURNSTILE_SECRET` | Không | **Secret** | Secret key của Turnstile |
| `AI_KEYS_SECRET` | Không | **Secret** | chuỗi ngẫu nhiên ≥ 32 ký tự (vd `openssl rand -base64 48`); mã hoá key AI của thầy và ký URL ảnh tự luận. Thiếu thì tính năng AI chấm bài tắt hẳn, chấm tay vẫn chạy. **Đổi secret là mất các key AI đã lưu** (thầy nhập lại) |
| `PUBLIC_ORIGIN` | Không | **Secret** | địa chỉ công khai `https://<tên miền>`; AI tải ảnh bài làm từ đây. Bỏ trống thì lấy theo request |
| `BUCKET` | — | R2 binding | tự khai báo trong `wrangler.jsonc`, không cần đặt |

Bằng web: **Workers & Pages** → `ttc` → **Settings** → **Variables and Secrets** → **Add** → Type **Secret** → nhập tên, giá trị → **Deploy**. **(chưa kiểm** đường bấm)

Hoặc bằng lệnh (lệnh hỏi giá trị, dán vào rồi Enter; không gõ giá trị ngay trên dòng lệnh):

```powershell
pnpm --filter @ttc/api exec wrangler secret put DB_URL
pnpm --filter @ttc/api exec wrangler secret put ZALO_URL
pnpm --filter @ttc/api exec wrangler secret put AI_KEYS_SECRET
```

**Để không bị mất ở lần deploy sau:** phải chọn loại **Secret**. Biến thường (Text) đặt trên web **bị `wrangler deploy` ghi đè/xoá** vì file cấu hình là nguồn chuẩn; secret thì được giữ nguyên ([tài liệu](https://developers.cloudflare.com/workers/wrangler/configuration/)). Cách dễ hơn cho Zalo: thầy nhập link ngay trên web ở **Cài đặt**, không cần `ZALO_URL`.

### 5.1. Ô "không phải robot" (Turnstile, miễn phí)

Che form **đăng ký vào lớp** và form **khách làm đề**. Chỉ bật khi Worker có **đủ cả hai** secret ở bảng trên; thiếu một thì hai form chạy như thường.

1. Cloudflare → **Turnstile** → **Add widget**. **(chưa kiểm** đường bấm)
2. Hostname: địa chỉ web (ví dụ `<worker>.<subdomain>.workers.dev`, và tên miền riêng nếu có). Widget Mode: **Managed**.
3. Đặt **Site key** vào `TURNSTILE_SITE_KEY`, **Secret key** vào `TURNSTILE_SECRET`, đều loại **Secret** để lần deploy sau không xoá.
4. Deploy phiên bản code có Turnstile rồi mở `/register`: phải thấy ô xác minh.

Đổi địa chỉ web thì thêm hostname mới vào widget, nếu không khách không gửi được form. Cần tắt gấp: xoá một trong hai secret.

Thử ở máy: đặt hai biến môi trường bằng [khoá thử của Cloudflare](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) rồi chạy `pnpm --filter @ttc/api dev`.

## 6. Tài khoản giáo viên (tự tạo khi deploy)

Trước lần deploy đầu, thêm GitHub secret **`TEACHER_PASSWORD`** (cùng chỗ với mục 3): mật khẩu mạnh, ít nhất 8 ký tự, không dùng mật khẩu demo `ttc-demo-123`.

- Workflow deploy tự tạo tài khoản `thaylong` ("Thầy Long"). Muốn tên khác thì thêm GitHub **variables** `TEACHER_USERNAME`, `TEACHER_NAME`.
- Chỉ tạo khi web **chưa có giáo viên nào**. Các lần deploy sau bỏ qua, không bao giờ ghi đè mật khẩu thầy đã đổi.
- Đưa thầy tên đăng nhập và mật khẩu qua kênh riêng. Thầy đăng nhập, vào **Cài đặt** → đổi mật khẩu, rồi tự tạo tài khoản học sinh ở **Lớp & học sinh**.
- Chưa đặt secret mà web chưa có giáo viên thì workflow dừng ở bước này với thông báo rõ.

**Quên mật khẩu giáo viên** (chạy trên máy bạn, ghi đè mật khẩu):

```powershell
$env:DATABASE_URL = "postgresql://... (chuỗi Neon)"
$env:TTC_PASSWORD = "mật-khẩu-mới"
pnpm --filter @ttc/api create-teacher --username thaylong --name "Thầy Long"
Remove-Item Env:DATABASE_URL, Env:TTC_PASSWORD
```

PowerShell ghi lịch sử lệnh ra file: sau khi xong, xoá các dòng chứa mật khẩu bằng `notepad (Get-PSReadLineOption).HistorySavePath`.

## 7. Tên miền

Không bắt buộc: địa chỉ `workers.dev` đã có HTTPS và dùng được.

| Cách | Ưu | Lưu ý |
|---|---|---|
| Mua ở **Cloudflare Registrar** (`.com`, `.net`...) | Bán theo giá gốc, tự nối DNS | Cần thẻ; phải xác nhận email chủ tên miền, không xác nhận thì tên miền bị treo; **không bán `.vn`**; dùng nameserver của Cloudflare |
| Mua **`.vn`** ở nhà đăng ký trong nước | Tên miền Việt Nam | Chọn nhà đăng ký chính thức trong danh sách của [VNNIC](https://vnnic.vn); cần xác minh danh tính người đăng ký; phí cao hơn `.com` **(chưa kiểm** mức phí hiện hành) |

**Mua ở Cloudflare:** dashboard → trang **Register domains** → tìm tên → **Purchase** → chọn số năm, điền thông tin liên hệ **không dấu**, thanh toán → mở email xác nhận. [Tài liệu](https://developers.cloudflare.com/registrar/get-started/register-domain/).

**Tên miền mua nơi khác (kể cả `.vn`):**
1. Nếu nhà đăng ký đang bật DNSSEC thì tắt trước.
2. Cloudflare → **Domains** → **Onboard a domain** → nhập tên miền → gói **Free**.
3. Cloudflare cho 2 nameserver. Vào trang quản lý ở nhà đăng ký, thay nameserver cũ bằng 2 cái đó.
4. Chờ tới khi trạng thái **Active** (có thể tới 24 giờ). [Tài liệu](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/).

**Gắn vào web:** **Workers & Pages** → `ttc` → **Settings** → **Domains & Routes** → **Add** → **Custom Domain** → nhập (ví dụ `hoc.tenmien.vn`) → **Add Custom Domain**. Cloudflare tự tạo DNS và chứng chỉ HTTPS. Tên đó không được đang có sẵn bản ghi CNAME. [Tài liệu](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).

Đổi tên miền thì học sinh phải đăng nhập lại, link khách và mã QR cũ (theo địa chỉ cũ) phải gửi lại. Nên gắn tên miền **trước** khi phát link.

## 8. Kiểm tra sau deploy

1. Mở `https://<địa chỉ>/api/v1/format/schema` → thấy JSON (Worker chạy).
2. Đăng nhập tài khoản giáo viên (DB chạy).
3. Đẩy đề mẫu (xem [hướng dẫn nhập đề](huong-dan-nhap-de-bang-ai.md)) → xem trước có công thức và **hình** (R2 chạy).
4. **Tài liệu** → tải lên một PDF nhỏ và mở lại; rồi thử một PDF 40–50 MB (chưa từng đo trên Worker thật).
5. Tạo lớp, một học sinh thử, giao đề, làm trên điện thoại, xem **Bảng điểm**, **Xuất Excel**.
6. Tạo link khách, mở bằng tab ẩn danh.
7. **Workers & Pages** → `ttc` → **Metrics**: xem CPU time. Gói Free cho 10 ms mỗi request; đăng nhập và đổi mật khẩu dễ vượt.
8. Xoá đề, lớp, tài khoản thử.

Thêm các lưu ý vận hành (cron, ngân hàng câu hỏi, giới hạn đăng nhập) ở [runbook](runbook.md).

## 9. Cập nhật phiên bản

Merge thay đổi vào `main` → CI xanh → **Actions → deploy → Run workflow**. Tránh giờ học sinh đang thi. Trước khi deploy bản có đổi cấu trúc DB (thư mục `apps/api/drizzle/` có file mới): sao lưu (mục 11).

## 10. Quay lại bản cũ (rollback)

Trên web: **Workers & Pages** → `ttc` → **Deployments** → nút ba chấm cạnh bản muốn về → **Rollback**. Hoặc:

```powershell
pnpm --filter @ttc/api exec wrangler login
pnpm --filter @ttc/api exec wrangler deployments list
pnpm --filter @ttc/api exec wrangler rollback
```

> ⚠️ **Rollback chỉ quay lại mã, không quay lại cơ sở dữ liệu.** Migration đã chạy vẫn còn. Bản cũ có thể lỗi với cấu trúc mới. Riêng migration cho link khách: không thể quay về trước đó một khi đã có khách làm bài. R2 cũng giữ nguyên.

Chỉ quay lại được trong 100 bản gần nhất; bản quá cũ (hơn 30 ngày) có thể đã bị xoá. [Tài liệu](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/). Cách an toàn lâu dài: `git revert` commit lỗi, merge vào `main`, bấm deploy lại.

## 11. Sao lưu và khôi phục

**Khôi phục nhanh của Neon (Free):** chỉ trong **6 giờ** gần nhất (giới hạn 1 GB lịch sử), mục **Backup & restore** trên console; có thêm 1 snapshot thủ công. [Tài liệu](https://neon.com/docs/introduction/history-window). Vì vậy phải tự sao lưu định kỳ (nên hằng tuần và trước mỗi lần deploy).

Sao lưu bằng Docker Desktop (chuỗi **direct**). Hai lệnh dưới **(chưa kiểm** với Neon thật):

```powershell
New-Item -ItemType Directory -Force D:\ttc-backup | Out-Null
$env:DATABASE_URL = "postgresql://..."
$ten = "ttc-$(Get-Date -Format yyyyMMdd).dump"
docker run --rm -v D:\ttc-backup:/b postgres:17 pg_dump "$env:DATABASE_URL" -Fc -f /b/$ten
```

Khôi phục vào một **database hoặc branch Neon mới, rỗng** (đừng ghi đè bản đang chạy), kiểm xong mới đổi `DB_URL` và `DATABASE_URL`:

```powershell
docker run --rm -v D:\ttc-backup:/b postgres:17 pg_restore --no-owner --no-privileges -d "postgresql://<chuỗi DB mới>" /b/$ten
```

- File sao lưu chứa dữ liệu cá nhân học sinh và khách: để ngoài thư mục dự án, không commit, không gửi qua chat.
- File sao lưu DB **không gồm ảnh và PDF** trên R2. Giữ bản gốc đề (thư mục LaTeX, `bundle-out`) và PDF tài liệu trên máy.

## 12. Chi phí và khi nào nên trả tiền

| Dịch vụ | Miễn phí | Nên nâng cấp khi | Giá |
|---|---|---|---|
| Workers | 100.000 request/ngày (reset 7h sáng giờ VN), 10 ms CPU/request, 5 cron/tài khoản | Đăng nhập/upload/xuất file lỗi vượt CPU (error 1102), hoặc hết request (error 1027) | từ 5 USD/tháng |
| R2 | 10 GB, 1 triệu thao tác ghi, 10 triệu thao tác đọc/tháng; không tính phí tải ra | Web tự chặn upload ở ≈ 9,2 GB | 0,015 USD/GB-tháng |
| Neon | 100 CU-giờ, 1 GB, khôi phục 6 giờ | Hết giờ compute, DB gần 1 GB, hoặc cần khôi phục xa hơn (tới 7 ngày) | gói Launch trả theo dùng: 0,106 USD/CU-giờ, 0,35 USD/GB-tháng |
| GitHub Actions | Repo public: miễn phí; repo private: khoảng 2.000 phút Linux/tháng | Hiếm khi | — |
| Tên miền | — | — | trả hằng năm |

Quy mô hiện tại (khoảng 15–20 em làm bài cùng lúc) dự kiến nằm trong gói miễn phí **(chưa kiểm** bằng tải thật). Nếu trả tiền cho một thứ, nhiều khả năng là Workers 5 USD/tháng.

Nguồn: [giới hạn Workers](https://developers.cloudflare.com/workers/platform/limits/), [giá Workers](https://developers.cloudflare.com/workers/platform/pricing/), [giá R2](https://developers.cloudflare.com/r2/pricing/), [giá Neon](https://neon.com/pricing), [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## 13. Xử lý sự cố

Xem log trực tiếp của Worker:

```powershell
pnpm --filter @ttc/api exec wrangler tail
```

| Triệu chứng | Nguyên nhân hay gặp | Cách làm |
|---|---|---|
| Không thấy nút **Run workflow** | `deploy.yml` chưa ở `main`, hoặc thiếu quyền write | Merge vào `main`; kiểm quyền |
| Job hiện "skipped" | Chọn nhánh khác `main` | Chạy lại với `main` |
| Đỏ ở typecheck/test | Code lỗi | Sửa code, chưa có gì bị đưa lên |
| Đỏ ở **Migrate database** | `DATABASE_URL` sai, thiếu | Sửa secret GitHub (dùng chuỗi direct), chạy lại |
| Đỏ ở **Backfill** | DB tạm thời không nối được | Chạy lại (bước này chạy nhiều lần được) |
| `Authentication error` khi deploy | Token thiếu quyền hoặc sai Account ID | Mục 1.3, 1.4 |
| Lỗi về bucket `ttc-assets` | Chưa bật R2 / chưa tạo bucket / sai tên | Mục 1.2 |
| Lỗi về `workers.dev` subdomain | Chưa đặt tên miền phụ | Mục 1.1 |
| Web mở được, đăng nhập lỗi 500 | Chưa đặt `DB_URL` hoặc sai | Mục 5 |
| Sai mật khẩu giáo viên | — | Chạy `create-teacher` (mục 6) |
| "Thử quá nhiều lần" | Khoá đăng nhập tạm | Đợi (tối đa 15–60 phút) hoặc trong Neon SQL Editor: `DELETE FROM auth_throttle;` |
| Upload báo `storage_full` | Đã dùng quá 95% của 9 GB (chặn trước mức miễn phí) | Xoá tài liệu cũ |
| Mở đề đầu giờ bị chậm vài giây | Neon đang ngủ | Bình thường ngoài giờ tối; đề có giờ mở được đánh thức trước |
| Tên miền không vào được | Zone chưa **Active**, hoặc chưa gắn Custom Domain | Mục 7 |
