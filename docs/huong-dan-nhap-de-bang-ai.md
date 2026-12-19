# Hướng dẫn nhập đề bằng AI chạy trên máy (dành cho thầy và AI của thầy)

Tài liệu này để AI chạy trên máy thầy (hoặc chính thầy) làm được trọn việc: **chuyển đề → kiểm → đẩy lên hệ thống**. Đề đẩy lên **luôn là bản nháp**; thầy xem trước, sửa đáp án, rồi mới bấm **Xuất bản**.

```
LaTeX (gói dethi) ──ttc convert──┐
                                 ├─► thư mục bundle (exam.json + images/) ──ttc push──► bản NHÁP ──thầy xem, xuất bản──► giao cho học sinh
Word/PDF/ảnh ──AI soạn JSON──────┘
```

Mọi lệnh dưới đây chạy trong **PowerShell**, đứng ở **thư mục gốc của dự án**.

## 1. Cài đặt máy (làm một lần)

| Phần mềm | Bắt buộc? | Cài trên Windows |
|---|---|---|
| Git | Có | `winget install Git.Git` |
| Node.js ≥ 22 | Có | `winget install OpenJS.NodeJS.LTS` |
| pnpm 11.20.0 | Có | `npm install -g pnpm@11.20.0` |
| XeLaTeX (MiKTeX hoặc TeX Live) | Chỉ khi đề có hình TikZ hoặc bảng lồng nhau | `winget install MiKTeX.MiKTeX` |
| poppler (`pdftocairo`, `pdfinfo`) | Khi cắt hình từ sách (`\hinh`), hình là file PDF, hoặc hình TikZ | `scoop install poppler` |

Đóng và mở lại PowerShell sau khi cài. Nếu PowerShell chặn `pnpm` ("running scripts is disabled"), chạy một lần: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

```powershell
git clone https://github.com/ductai202/MathForge.git
cd MathForge
pnpm install
node --version
node tools/ttc-cli/bin/ttc.mjs --help
```

Lệnh cuối phải in ra hai lệnh con `convert` và `push`.

> Hình **ảnh có sẵn** (`\includegraphics` trỏ tới file PNG/JPG) không cần XeLaTeX hay poppler. Phần gọi XeLaTeX và poppler mới được kiểm bằng lệnh giả trong test, **chưa chạy thật** với XeLaTeX. Nếu thiếu công cụ, `ttc` không dừng: nó thay hình bằng ảnh trắng 1×1 và in `cảnh báo: ... dùng ảnh giữ chỗ`. Phải đọc cảnh báo trước khi đẩy.

## 2. Tạo khoá API trên web

1. Đăng nhập web bằng tài khoản giáo viên.
2. Menu trái → **Khoá API**.
3. Ô **Tên gợi nhớ**: ví dụ `AI trên laptop` → **Tạo khoá**.
4. Sao chép khoá (dạng `ttc_...`). Khoá **chỉ hiện một lần**.

Đặt vào biến môi trường (chỉ có hiệu lực trong cửa sổ PowerShell đang mở):

```powershell
$env:TTC_API_KEY = "ttc_DÁN_KHOÁ_VÀO_ĐÂY"
```

Giữ khoá như mật khẩu: ai có khoá đều đẩy được đề nháp. Không ghi khoá vào file trong dự án, không gửi qua chat. Lộ khoá thì vào **Khoá API** → **Thu hồi** rồi tạo khoá mới. Khoá API chỉ dùng được để tải ảnh và nhập đề; không xuất bản, không xoá, không đọc danh sách học sinh.

## 3. Đường chính: từ file LaTeX `.tex` lên web

Công cụ chỉ hiểu dự án LaTeX theo gói **`dethi`** (đúng bộ thầy đang dùng: `main.tex`, `config.tex`, `dethi.sty`, `chapters/`). Nó **đọc mã nguồn `.tex`**, không biên dịch cả sách.

### 3.1. Cấu trúc thư mục cần có

```
bo-de/
  main.tex               (không bắt buộc; nếu có, chỉ chương nào \input ở đây mới được đọc)
  config.tex             \renewcommand{\bodetitle}{TÊN BỘ ĐỀ}
  dethi.sty              file của thầy (công cụ lấy macro toán, màu cho hình TikZ)
  chapters/
    ch01.tex             danh sách đề: \input{chapters/ch01-de01} ...
    ch01-de01.tex        mỗi đề một file
    dapan.tex            bảng đáp án
  images/                ảnh cho \includegraphics, \hinhpng
  src/book.pdf           chỉ khi có \hinh (cắt hình từ sách scan)
```

Mẫu chép được: [`docs/examples/dethi-mau/`](examples/dethi-mau/) (nội dung bịa). Khi dùng cho đề thật, **chép `dethi.sty` của thầy đè lên** bản rút gọn trong mẫu (bản mẫu chỉ đủ cho công cụ đọc, không in ra PDF được).

### 3.2. Lệnh và cú pháp công cụ hiểu được

| Trong `.tex` | Thành gì trên web |
|---|---|
| `\de{1}{}` | Đề số 01, mã `<prefix>-de01` |
| `\demh{Đề minh họa}` | Đề minh họa, mã `<prefix>-demh` |
| `\phan{1}{...}` | Bỏ qua (số câu đánh liên tục từ 1) |
| `\cau{Nội dung}` | Một câu; số câu tự đếm theo thứ tự `\cau` |
| `\begin{chon}[4] \task ... \end{chon}` | Trắc nghiệm, **đúng 4** `\task` (A–D) |
| `\begin{ds}[1] \task ... \end{ds}` | Đúng/sai, **đúng 4** `\task` |
| `\hsaO` hoặc `\KQ` (đặt sau `\cau`) | Trả lời ngắn |
| "... từ câu X đến câu Y" nằm **giữa hai câu**, hoặc `\textit{Dựa vào ... từ X đến Y}` đầu `\cau{}` | Đoạn dẫn chung cho câu X–Y |
| `\includegraphics[width=0.45\linewidth]{images/a.png}`, `\hinhpng[0.5\linewidth]{images/a.png}` | Hình từ file (png, jpg, webp; pdf thì cần poppler) |
| `\hinh{trang}{l b r t}`, `\hinhto{trang}{trim}{0.8\linewidth}`, `\hinhopt{trang}{trim}` | Cắt hình từ `src/book.pdf` (cần poppler, **không** cần XeLaTeX) |
| `\begin{tikzpicture}...\end{tikzpicture}` | Vẽ thành ảnh bằng XeLaTeX + poppler |
| `\begin{tabular}` (kể cả `\multicolumn`, `\multirow`) | Bảng; bảng lồng nhau thì dựng thành ảnh |
| `\loigiai{...}` hoặc `\begin{loigiai}...\end{loigiai}` (trước hoặc sau phương án) | Lời giải của câu đó (`solution`) |
| `\dapso{5}` | Đáp án câu trả lời ngắn nếu `dapan.tex` không có; câu trắc nghiệm, đúng/sai hoặc đáp số phức tạp thì ghi vào lời giải. Không vào đề bài |
| `$...$`, `$$...$$`, `\(...\)`, `\[...\]` | Công thức |
| `\R \N \Z \Q \imp \sqq \st \sd \vect{} \abs{} \heva{} \hoac{} \degree` | Tự đổi sang LaTeX chuẩn |
| `\textbf`, `\textit`, `\emph`, `\underline`, `\\`, `\par` | Đậm, nghiêng, xuống dòng, đoạn mới |
| Lệnh dàn trang (`\vspace`, `\noindent`, `\needspace`, cỡ chữ, `center`...) | Bỏ qua |

Đoạn dẫn chỉ được nhận khi **đoạn đầu tiên** của nó ghi rõ khoảng câu ("từ câu X đến câu Y") và không có dòng nào mở đầu bằng "Lời giải", "Đáp án", "Đáp số". Chữ khác nằm giữa hai câu **không** thành đoạn dẫn: nó được chuyển vào lời giải của câu trước (trước câu 1 thì bị bỏ), các câu liên quan bị gắn `can-kiem-tra`.

Hình đứng ngay sau `\end{chon}` hoặc `\hsaO` (trước mọi chữ) thuộc về câu ngay trước nó.

**Đáp án lấy từ `chapters/dapan.tex`** (riêng câu trả lời ngắn thiếu trong bảng thì lấy `\dapso`; hai nơi khác nhau thì giữ theo bảng và gắn nhãn):

```latex
\dapansub{Đáp án Đề số 01}          % hoặc {Đáp án Đề minh họa}
\begin{tabular}{|c|c|c|c|}
Câu 01 & C & Câu 02 & ĐSĐS\\       % chữ cái; 4 chữ Đ/S
Câu 03 & 5 & Câu 04 & $\dfrac{5}{7}$\\   % giá trị cho trả lời ngắn
\end{tabular}
```

### 3.3. Công cụ KHÔNG hiểu (đọc kỹ)

| Viết thế này | Hậu quả | Phải làm |
|---|---|---|
| Đánh dấu đáp án trong câu (`\True`, `\dung`, gạch chân...) | Không đọc (`\True` báo cảnh báo) | Ghi vào `dapan.tex` |
| Gói `ex_test` (`\begin{ex}`, `\choice{}{}{}{}`, `\choiceTF`, `\shortans`) | Phương án bị dồn vào đề bài | Đổi sang `\cau` + `chon`/`ds`/`\hsaO` |
| `chon`, `ds` có khác 4 `\task` | Thừa bị cắt, thiếu bị thêm ô **trống**; có cảnh báo và nhãn `can-kiem-tra` | Sửa `.tex` |
| `itemize`, `enumerate` | Thành các dòng chữ (cảnh báo) | Kiểm lại ở màn xem trước |
| Lệnh tự định nghĩa khác | `lệnh TeX chưa hỗ trợ: \x`, chỉ giữ chữ bên trong | Thay bằng LaTeX chuẩn |
| Macro riêng bên trong công thức ngoài danh sách ở 3.2 | Không cảnh báo, hiện **chữ đỏ** trên web | Thay bằng LaTeX chuẩn |
| TikZ cần `\usetikzlibrary`, `pgfplots` hoặc macro vẽ riêng | Dựng hình lỗi, thành ảnh giữ chỗ | Tự xuất hình ra PNG rồi dùng `\includegraphics` |
| Video, chuyên đề, mức độ, thời gian | `.tex` không mang theo | Thêm vào `exam.json` (mục 5) hoặc sửa trên web |

Vì vậy **luôn đọc hết cảnh báo**: không phải cảnh báo nào cũng kèm nhãn `can-kiem-tra`.

### 3.4. Chuyển cả thư mục

Thử với mẫu:

```powershell
node tools/ttc-cli/bin/ttc.mjs convert docs/examples/dethi-mau -o bundle-out --prefix vidu
```

Trên máy **không có XeLaTeX** (máy dùng để kiểm tài liệu này), kết quả là:

```
cảnh báo: [vidu-de02] hình de02-c01-1: không tìm thấy công cụ "xelatex" (cần cài XeLaTeX và poppler); dùng ảnh giữ chỗ
Đã chuyển 2 đề, 6 câu, 1 cảnh báo.
```

Có XeLaTeX thì phải ra 0 cảnh báo **(chưa kiểm: việc dựng TikZ chưa từng chạy với XeLaTeX thật; thầy xem kỹ hình)**.

Đề thật:

```powershell
node tools/ttc-cli/bin/ttc.mjs convert "D:\De\21-de-hsa" -o bundle-out --prefix hsa21
```

- Đề dạng zip thì giải nén trước: `Expand-Archive "D:\De\bo-de.zip" -DestinationPath "D:\De\bo-de"`.
- Đề có `\hinh`: đặt **sách gốc** (đúng file dùng để đo trang, không phải `main.pdf` thầy biên dịch ra) ở `src\book.pdf`, hoặc thêm `--book "D:\De\sach-goc.pdf"`. Thiếu file này thì mọi hình `\hinh` thành ảnh trắng.
- `--prefix`: chỉ `a-z`, `0-9`, `-`. `-o`: thư mục xuất (`bundle-out/` không bị commit). `--skip-figures`: bỏ dựng hình.
- Nên xoá `bundle-out` trước khi chuyển bộ khác, để không đẩy nhầm đề cũ: `Remove-Item -Recurse -Force bundle-out`.

### 3.5. Chuyển một file `.tex` lẻ

Chưa có lệnh chuyển thẳng một file. Cách làm: dựng một thư mục tạm từ mẫu.

```powershell
Copy-Item -Recurse docs/examples/dethi-mau bundle-out/mot-de
Copy-Item docs/examples/dethi-mau/chapters/ch01-de01.tex bundle-out/mot-de/chapters/ch01-de01.tex -Force
Set-Content -Encoding ascii bundle-out/mot-de/chapters/ch01.tex '\input{chapters/ch01-de01}'
node tools/ttc-cli/bin/ttc.mjs convert bundle-out/mot-de -o bundle-out/mot-de-ket-qua --prefix le
```

Khi làm thật, thay file ở dòng `Copy-Item` thứ hai bằng file đề của thầy, chép cả `dethi.sty`, `config.tex`, `images/` của thầy, và sửa `chapters/dapan.tex` cho khớp (tiêu đề `Đáp án Đề số 01` ứng với `\de{1}`). Bảng thừa của đề khác chỉ sinh cảnh báo `có bảng đáp án "02" nhưng không có đề tương ứng`.

### 3.6. Đọc kết quả

Mỗi đề là một thư mục `bundle-out/<mã>/` gồm `exam.json` và `images/`. Kiểm trước khi đẩy:

1. Số đề, số câu khớp bản gốc.
2. Đọc hết dòng `cảnh báo`. Dòng `[mã] câu N` chỉ đúng câu cần xem.
3. Tìm câu bị gắn nhãn (đáp án thiếu hoặc lệch, đang để đáp án tạm `A`, `S,S,S,S` hoặc `?`; số phương án khác 4; chữ lạ giữa hai câu):
   ```powershell
   Get-ChildItem bundle-out -Recurse -Filter exam.json | Select-String 'can-kiem-tra'
   ```
4. Ảnh giữ chỗ là file cỡ dưới 200 byte:
   ```powershell
   Get-ChildItem bundle-out -Recurse -Filter *.webp | Where-Object Length -lt 200
   ```
5. Sau khi đẩy, xem màn **Xem trước**: công thức chữ đỏ, hình trắng, phương án trống.

Tham khảo: chuyển thử bộ mẫu thật của thầy (21 đề, 1.050 câu) **không có** `src/book.pdf`: 115 cảnh báo, trong đó 114 là hình `\hinh` thiếu sách gốc và 1 câu trắc nghiệm có đáp án trong bảng không phải chữ cái.

### 3.7. Khi file không chuyển được

| Dấu hiệu | Nguyên nhân hay gặp |
|---|---|
| `Đã chuyển 0 đề` + `không tìm thấy \input{chapters/...}` | Sai thư mục, hoặc `ch01.tex` không `\input` đề nào |
| `LỖI bundle không hợp lệ`, `Có N đề ... chưa được ghi` | Đề rỗng, quá 200 câu... đọc đường dẫn lỗi |
| `không thấy \de{..} hoặc \demh{..}` | File đề thiếu dòng đầu |
| `không xác định loại` | Câu thiếu `chon`/`ds`/`\hsaO` |
| `ngoặc ... không cân bằng`, `thiếu \end{...}` | Lỗi cú pháp `.tex`, sửa đúng câu được nêu |
| `thiếu đáp án câu N`, `thừa đáp án câu N` | Số câu trong `dapan.tex` lệch, thường do thiếu hoặc thừa một `\cau` |

Cách xử lý: sửa **bản sao** của `.tex` rồi chạy lại `convert` (ưu tiên, vì lần sau vẫn dùng được); chỗ `.tex` không diễn đạt được (video, mức độ) thì sửa `exam.json` **sau** khi chuyển (chạy lại `convert` sẽ ghi đè). **Không bao giờ tự nghĩ ra đáp án**: không chắc thì để nhãn `can-kiem-tra`.

## 4. Đẩy lên web

`convert` không đặt thời gian, mức độ hay chuyên đề theo câu. Thời gian thầy nhập trên web. Muốn có thống kê theo chuyên đề thì thêm `tags`, `level` vào `exam.json` (mục 5) trước khi đẩy.

### 4.1. Kiểm trước khi đẩy

**Chưa có lệnh `validate` riêng.** `ttc push` tự kiểm `exam.json` trên máy trước; bundle sai thì **không gửi gì** và in từng lỗi. Bundle đúng thì được đẩy lên thành bản nháp ngay (sai thì sửa rồi đẩy lại với `--replace`, hoặc xoá nháp trên web).

Muốn thử mà không chạm web thật: chạy server thử trên máy (`pnpm --filter @ttc/web build` rồi `pnpm --filter @ttc/api dev`), tạo khoá ở đó và đẩy vào `http://localhost:8787`.

`ttc` cũng **không** kiểm công thức LaTeX có hiển thị được không. Công thức sai chỉ thấy (chữ đỏ) ở màn **Xem trước**.

### 4.2. Đẩy lên

Đặt địa chỉ web một lần (thay bằng địa chỉ thật của thầy; chạy thử trên máy thì là `http://localhost:8787`):

```powershell
$api = "http://localhost:8787"
```

```powershell
node tools/ttc-cli/bin/ttc.mjs push bundle-out --api $api
node tools/ttc-cli/bin/ttc.mjs push docs/examples/bundle-mau --api $api
```

Kết quả đúng (mỗi đề một dòng `✓`):

```
✓ vidu-de01: 5 câu, đề nháp <id>
✓ vidu-de02: 1 câu, đề nháp <id>
Xong: 2/2 đề đã đẩy lên.
```

- Đối số là một thư mục đề (có `exam.json`) hoặc thư mục cha chứa nhiều đề.
- `--replace`: ghi đè **đề nháp** cùng mã. Đề đã xuất bản không bị ghi đè: gỡ xuất bản trên web, hoặc đổi `code`.
- `--key ttc_...` thay cho biến `TTC_API_KEY` (không nên, vì khoá lưu vào lịch sử lệnh).

```powershell
node tools/ttc-cli/bin/ttc.mjs push bundle-out --api $api --replace
```

Lệnh trả mã lỗi khác 0 nếu có đề không đẩy được (AI kiểm `$LASTEXITCODE`).

### 4.3. Cách khác: tải file zip trên web

Trang **Nhập đề** nhận zip chứa **bundle đã chuyển** (`exam.json` + `images/`), không nhận file `.tex`.

```powershell
tar -a -cf de-mau.zip -C docs/examples/bundle-mau de-mau-ai
```

Rồi vào **Nhập đề**, kéo `de-mau.zip` vào. Dùng `tar` như trên, **đừng dùng `Compress-Archive`** của Windows PowerShell 5.1: nó ghi đường dẫn kiểu `\` nên web không tìm thấy `exam.json`.

## 5. Định dạng `ttc-exam/v1`

Một đề = một thư mục:

```
de-mau-ai/
  exam.json        (UTF-8)
  images/          (png, jpg, jpeg, webp, svg; mỗi file ≤ 15 MB; không có thư mục con)
```

Ví dụ đầy đủ (đủ 3 loại câu, nhóm câu, bảng, hình): [`docs/examples/bundle-mau/de-mau-ai/exam.json`](examples/bundle-mau/de-mau-ai/exam.json). JSON Schema của máy chủ:

```powershell
curl.exe -s -o ttc-exam.schema.json "$api/api/v1/format/schema"
```

> ⚠️ **Trường viết sai tên bị bỏ qua âm thầm**, không báo lỗi (ví dụ viết `explanation` thay vì `solution` thì mất lời giải). AI phải dùng đúng tên trong các bảng dưới.

### 5.1. Cấp ngoài cùng

| Trường | Bắt buộc | Nội dung |
|---|---|---|
| `format` | Có | Đúng chuỗi `"ttc-exam/v1"` |
| `exam` | Có | Thông tin đề |
| `groups` | Có (để `[]` nếu không có) | Đoạn dẫn chung |
| `questions` | Có | 1 đến 200 câu |

### 5.2. `exam`

| Trường | Bắt buộc | Nội dung |
|---|---|---|
| `title` | Có | Tên đề |
| `code` | Có | Mã đề duy nhất, 2–64 ký tự `a-z0-9-`, không bắt đầu bằng `-` |
| `durationMinutes` | Không | Số phút (nguyên dương). Không có thì thầy nhập khi giao đề |
| `tags` | Không | Nhãn của đề, mảng chuỗi |
| `description` | Không | Mô tả |
| `scale` | Không | Thang điểm hiển thị ở lịch sử (ví dụ `10`); `null` = hiện điểm thô |
| `tfScale` | Không | Tỉ lệ điểm câu đúng/sai khi đúng 1, 2, 3, 4 ý. Mặc định `[0.1, 0.25, 0.5, 1]` |

### 5.3. Trường chung của câu hỏi

| Trường | Bắt buộc | Nội dung |
|---|---|---|
| `number` | Có | Số câu, nguyên ≥ 1, không trùng |
| `type` | Có | `"mcq"`, `"true_false"`, `"short_answer"` |
| `content` | Có | Mảng khối nội dung (mục 5.5) |
| `answer` | Có | Theo loại câu |
| `groupId` | Không | `id` trong `groups`, hoặc `null` |
| `solution` | Không | Lời giải (mảng khối) |
| `videoUrl` | Không | Link video giải, chỉ `https://` |
| `tags` | Không | Chuyên đề của câu, ví dụ `["Hàm số"]`. Dùng cho thống kê và ngân hàng câu hỏi; viết thống nhất, tránh dấu phẩy trong một nhãn |
| `level` | Không | `NB`, `TH`, `VD`, `VDC` (ngân hàng chỉ lọc được 4 giá trị này) |
| `points` | Không | Điểm của câu, số dương, mặc định `1` |

### 5.4. Ba loại câu

| `type` | Trường riêng | `answer` | Chấm |
|---|---|---|---|
| `mcq` | `choices`: **đúng 4** phương án, mỗi phương án là mảng khối | `"A"`, `"B"`, `"C"` hoặc `"D"` | Đúng được `points` |
| `true_false` | `statements`: **đúng 4** ý, mỗi ý là mảng khối | 4 giá trị `true`/`false` | Theo `tfScale` × `points` |
| `short_answer` | `accept`: các đáp án cũng được tính đúng (không bắt buộc) | Chuỗi khác rỗng, ví dụ `"5"`, `"4/3"`, `"1,5"` | So theo giá trị: `4/3` = `8/6`, `1,5` = `1.5` |

Trả lời ngắn: cả `,` và `.` đều là dấu thập phân (`1.000` nghĩa là 1, không phải một nghìn); khoảng trắng bị bỏ qua. Đáp án **không** viết bằng LaTeX (`"4/3"`, không phải `"$\\frac{4}{3}$"`).

### 5.5. Khối nội dung

| Khối | Trường |
|---|---|
| Chữ | `{ "type": "text", "text": "..." }` |
| Hình | `{ "type": "image", "src": "images/ten.png", "alt": "mô tả", "widthPct": 45 }` (`alt`, `widthPct` 10–100 không bắt buộc) |
| Bảng | `{ "type": "table", "headerRows": 1, "rows": [[{ "text": "..." }, { "text": "...", "colSpan": 2, "rowSpan": 1 }]] }` |

### 5.6. Công thức và định dạng chữ

- Công thức trong dòng: `$...$`. Công thức riêng dòng: `$$...$$`. Hiển thị bằng KaTeX.
- **Trong JSON mỗi dấu `\` phải viết thành `\\`**: `"$\\dfrac{1}{2}$"`, `"$\\mathbb{R}$"`, `"$\\{2;3\\}$"`.
- Không dùng macro riêng của `dethi.sty` trong JSON (`\R`, `\vect`, `\heva`...). Viết LaTeX chuẩn: `\mathbb{R}`, `\overrightarrow{AB}`, `\left\{\begin{aligned}...\end{aligned}\right.`. Riêng `\degree` dùng được.
- Đậm `**chữ**`, nghiêng `*chữ*`. Dấu `*` hoặc `$` theo nghĩa đen: `\\*`, `\\$`.
- Tách đoạn bằng một dòng trống (`\n\n` trong JSON).
- Không dùng `\begin{tabular}`, `\begin{itemize}`, TikZ trong `text`: bảng dùng khối `table`, hình vẽ xuất thành file ảnh.

### 5.7. Nhóm câu (đoạn dẫn chung)

```json
"groups": [{ "id": "g1", "content": [{ "type": "text", "text": "Dựa vào ... trả lời câu 4 và 5." }] }]
```

Các câu thuộc nhóm đặt `"groupId": "g1"`, đánh số liền nhau. Khi trộn đề, câu trong nhóm không bị tách.

### 5.8. Nhãn `can-kiem-tra`

Nhãn đặc biệt trong `tags` của câu, nghĩa là "đáp án hoặc nội dung chưa chắc, thầy phải xem lại". `ttc convert` tự gắn khi đáp án thiếu hoặc lệch loại (và đặt đáp án tạm: `A`, `S,S,S,S` hoặc `?`), khi số phương án khác 4, khi câu không có dấu hiệu đáp án, và khi có nội dung lạ hoặc lỗi ngoặc. **AI phải tự gắn** khi mình không chắc.

Trên web: danh sách đề đếm số câu cần kiểm tra; màn xem trước có nút chỉ xem các câu đó; **Xuất bản** bị chặn khi còn nhãn (có nút **Vẫn xuất bản**). Bấm **Sửa đáp án** → lưu thì nhãn của câu được gỡ. Nhãn này không được tính là chuyên đề.

Trên web, nút **Sửa câu** ở màn xem trước sửa được đề bài, phương án, ý, lời giải, nhãn, mức độ, đáp án. Đoạn dẫn chung, link video, thêm/bớt câu, phương án hoặc hình thì sửa `.tex`/`exam.json` rồi đẩy lại với `--replace` (khi đề còn nháp).

## 6. Thông báo lỗi và cách sửa

| Thông báo | Nguyên nhân | Cách sửa |
|---|---|---|
| `Lỗi: Thiếu khoá API: dùng --key hoặc biến môi trường TTC_API_KEY` | Chưa đặt khoá | Mục 2 |
| `✗ <đề>: unauthorized (HTTP 401)` | Khoá sai, đã thu hồi, hoặc của web khác | Tạo khoá mới đúng trên web đang đẩy |
| `✗ <đề>: code_exists (HTTP 409)` | Đã có đề cùng `code` | Đề còn nháp: thêm `--replace`. Đã xuất bản: đổi `code` hoặc gỡ xuất bản |
| `✗ <đề>: bundle không hợp lệ` + `questions[2].choices: ...` | Sai định dạng | Sửa đúng đường dẫn được nêu (`questions[2]` là câu thứ **3** trong mảng) |
| `trùng số câu N` / `nhóm "gX" không tồn tại` / `videoUrl phải là địa chỉ https` | Như thông báo | Sửa `exam.json` |
| `✗ <đề>: exam.json không đọc được: ...` | JSON hỏng (hay gặp: viết `\` đơn) | Đổi `\` thành `\\`, kiểm dấu phẩy, ngoặc |
| `✗ <đề>: thiếu file ảnh: images/...` | `src` trỏ tới file không có | Thêm file hoặc sửa tên (đúng hoa/thường) |
| `unsupported_type (HTTP 415)` | Ảnh không đúng loại | Dùng png, jpg, webp, svg |
| `payload_too_large (HTTP 413)` / `too_large` | `exam.json` > 10 MB hoặc ảnh > 15 MB | Nén ảnh, tách đề |
| `✗ <đề>: fetch failed` | Sai địa chỉ `--api`, mất mạng, server chưa chạy | Mở `$api` bằng trình duyệt để kiểm |
| `Không tìm thấy thư mục bundle nào` | Trỏ sai thư mục | Thư mục phải có `exam.json` |
| `cảnh báo: ... dùng ảnh giữ chỗ` | Thiếu XeLaTeX, poppler hoặc file PDF sách | Cài theo mục 1, chạy lại `convert` |
| `cảnh báo: [<mã>] câu N: ...` | Đề LaTeX lệch so với đáp án | Mở câu đó trên web kiểm lại |

## 7. Khối lệnh dán cho AI

Sao chép nguyên khối dưới, điền 3 chỗ `<...>`, dán cho AI có quyền chạy lệnh trên máy. Khoá API **đặt sẵn trong PowerShell** (mục 2), không dán vào khung chat.

````text
Bạn là trợ lý nhập đề Toán cho hệ thống TTC. Làm việc trên Windows PowerShell tại thư mục dự án <THƯ_MỤC_DỰ_ÁN_MathForge>.
Nguồn đề: <ĐƯỜNG_DẪN_ĐỀ>. Địa chỉ web: <https://ĐỊA_CHỈ_WEB>.
Đọc docs/huong-dan-nhap-de-bang-ai.md và làm đúng theo đó. Mẫu định dạng: docs/examples/bundle-mau/de-mau-ai/exam.json.

Nguồn đề chủ yếu là LaTeX gói dethi. Đọc kỹ mục 3 trước khi chạy.

Việc cần làm:
1. Nguồn là LaTeX: làm việc trên BẢN SAO trong bundle-out/nguon, không sửa file gốc của thầy. \loigiai và \dapso được chuyển tự động (mục 3.2). Trước khi chuyển, tìm \True, \choice trong .tex (xem mục 3.3).
   node tools/ttc-cli/bin/ttc.mjs convert "<bản sao>" -o bundle-out/de --prefix <tiền-tố>
   (file .tex lẻ: làm theo mục 3.5). Đọc TẤT CẢ dòng "cảnh báo".
2. Câu không chuyển được: sửa .tex trong bản sao rồi convert lại; chỉ sửa exam.json sau lần convert cuối.
   Nguồn là Word, PDF hoặc ảnh: tự viết bundle-out/de/<mã-đề>/exam.json theo mục 5 (UTF-8 không BOM), hình để trong images/.
3. Quy tắc bắt buộc:
   - Không bịa, không sửa đề, không tự "giải cho ra" đáp án khi nguồn không có. Thiếu hoặc không chắc đáp án/nội dung: gắn "can-kiem-tra" vào tags của câu và ghi vào báo cáo.
   - Trắc nghiệm đúng 4 phương án; đúng/sai đúng 4 ý; đáp án trả lời ngắn không viết LaTeX.
   - Công thức dùng $...$, trong JSON viết \\ cho mỗi dấu \. Chỉ dùng LaTeX chuẩn mà KaTeX hiểu.
   - Chỉ dùng tên trường có trong tài liệu (trường sai tên bị bỏ âm thầm).
   - level chỉ là NB, TH, VD, VDC. Nhãn chuyên đề viết thống nhất.
4. Đối chiếu từng câu với nguồn: số câu, đáp án, hình, không có lời giải lọt vào đề bài hay đoạn dẫn. Chạy hai lệnh kiểm ở mục 3.6.
5. Đẩy lên: node tools/ttc-cli/bin/ttc.mjs push bundle-out/de --api <địa chỉ web>
   Khoá đã có trong $env:TTC_API_KEY. Không in khoá ra màn hình, không ghi khoá vào file. Nếu chưa có, dừng lại và hỏi thầy.
   Chỉ dùng --replace khi thầy đồng ý ghi đè đề nháp.
6. Lỗi thì sửa theo thông báo rồi đẩy lại. Không sửa mã nguồn của dự án, không commit, không push git.
7. Báo cáo: mã đề, số câu, các câu gắn can-kiem-tra và lý do, cảnh báo còn lại. Nhắc thầy: đề đang là NHÁP, vào web xem trước rồi mới Xuất bản.
````

## 8. Sau khi đẩy: việc của thầy

1. Web → **Đề thi** → mở đề nháp.
2. Lướt công thức và hình; xử lý các câu **Cần kiểm tra**.
3. Nhập **Thời gian mặc định** nếu trống.
4. **Xuất bản** → **Giao đề**.
