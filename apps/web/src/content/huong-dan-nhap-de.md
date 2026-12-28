## Bắt đầu nhanh

Làm lần lượt từ bước 1. Mọi lệnh gõ (hoặc dán) vào **PowerShell** rồi bấm Enter. Mở PowerShell: bấm phím Windows, gõ `powershell`, bấm Enter.

```
File .tex của thầy ─► công cụ ttc chuyển ─► đẩy lên web thành bản NHÁP ─► thầy xem lại ─► Xuất bản
```

### 1. Cài Node.js (chỉ làm một lần)

Node.js là phần mềm miễn phí để chạy công cụ.

```powershell
winget install OpenJS.NodeJS.LTS
```

Đóng PowerShell, mở lại, rồi kiểm (phải in ra một số phiên bản, từ `v22` trở lên):

```powershell
node --version
```

Máy không có `winget` thì tải bộ cài ở [nodejs.org](https://nodejs.org) và bấm Next đến hết.

### 2. Tải công cụ và đề mẫu

```powershell
New-Item -ItemType Directory -Force nhap-de | Out-Null
Set-Location nhap-de
curl.exe -f -O {{SERVER}}/tai-ve/ttc.mjs
curl.exe -f -O {{SERVER}}/tai-ve/de-mau.zip
Expand-Archive -Force de-mau.zip -DestinationPath .
node ttc.mjs --help
```

Lệnh cuối phải in ra hai lệnh con `convert` và `push`. Công cụ và đề mẫu nằm trong thư mục `nhap-de`. Lần sau mở PowerShell, gõ `Set-Location nhap-de` trước khi chạy lệnh.

Không muốn gõ lệnh tải thì bấm tải trực tiếp: [ttc.mjs]({{SERVER}}/tai-ve/ttc.mjs), [de-mau.zip]({{SERVER}}/tai-ve/de-mau.zip), rồi chép hai file vào thư mục `nhap-de`.

### 3. Tạo khoá API

Vào trang [Khoá API]({{SERVER}}/teacher/api-keys), gõ tên gợi nhớ (ví dụ `AI trên laptop`), bấm **Tạo khoá**, sao chép khoá (dạng `ttc_...`). Khoá **chỉ hiện một lần**.

Đặt khoá vào PowerShell (thay phần trong ngoặc kép bằng khoá của thầy). Cửa sổ PowerShell đóng lại thì phải đặt lại.

```powershell
$env:TTC_API_KEY = "ttc_DÁN_KHOÁ_VÀO_ĐÂY"
```

Giữ khoá như mật khẩu: không gửi qua chat, không ghi vào file. Lộ khoá thì vào trang Khoá API bấm **Thu hồi** rồi tạo khoá mới.

### 4. Chuyển đề (thử với đề mẫu trước)

```powershell
node ttc.mjs convert de-mau -o bundle-out --prefix vidu
```

Trên máy chưa có XeLaTeX, sẽ thấy đúng một cảnh báo về hình vẽ trong đề 2, rồi dòng `Đã chuyển 2 đề, 6 câu`. Đó là bình thường với đề mẫu.

### 5. Đẩy lên web

```powershell
node ttc.mjs push bundle-out --api {{SERVER}}
```

Đúng thì mỗi đề một dòng `✓`, cuối cùng là `Xong: 2/2 đề đã đẩy lên.`

### 6. Xem lại đề trên web

Vào [Đề thi]({{SERVER}}/teacher/exams), mở đề nháp. Xem công thức (chữ đỏ là công thức hỏng), hình, đáp án, các câu **Cần kiểm tra**.

### 7. Xuất bản

Bấm **Xuất bản**, rồi **Giao đề**. Trước khi xuất bản, học sinh không thấy đề. Đề mẫu là để thử, xong thì xoá đi.

## Làm với đề thật

Thay `D:\De\bo-de` bằng thư mục đề LaTeX của thầy (thư mục có `main.tex` hoặc `chapters`), thay `hsa21` bằng mã ngắn cho bộ đề (chỉ `a-z`, `0-9`, `-`).

Xoá kết quả cũ để không đẩy nhầm (lần đầu chưa có thì bỏ qua bước này):

```powershell
Remove-Item -Recurse -Force bundle-out
```

```powershell
node ttc.mjs convert "D:\De\bo-de" -o bundle-out --prefix hsa21
```

**Đọc hết các dòng `cảnh báo`**, rồi mới đẩy:

```powershell
node ttc.mjs push bundle-out --api {{SERVER}}
```

- Đề đang là file zip thì giải nén trước: `Expand-Archive "D:\De\bo-de.zip" -DestinationPath "D:\De\bo-de"`.
- Đẩy lại đề đã đẩy (còn là nháp): thêm `--replace` vào cuối lệnh `push`. Đề đã xuất bản không bị ghi đè.

## Nhờ AI làm giúp

Nếu thầy dùng AI chạy được lệnh trên máy, bấm nút **Sao chép lời nhắc cho AI**, điền 2 chỗ `<...>`, rồi dán cho AI. Lời nhắc đã đủ quy tắc, AI không cần tài liệu nào khác. Nếu AI đọc được file, có thể đưa thêm [bản đầy đủ của hướng dẫn này]({{SERVER}}/tai-ve/huong-dan-nhap-de.md).

Khoá API **đặt sẵn trong PowerShell** (bước 3), không dán vào khung chat.

````prompt
Bạn là trợ lý nhập đề Toán cho hệ thống Toán Thực Chiến. Làm việc trên Windows PowerShell.
Địa chỉ web: {{SERVER}}
Nguồn đề: <ĐƯỜNG_DẪN_ĐỀ>
Mã ngắn của bộ đề (a-z, 0-9, -): <TIỀN_TỐ>

CÔNG CỤ
- Cần Node.js >= 22 (node --version). Làm việc trong thư mục nhap-de.
- Nếu chưa có công cụ: curl.exe -f -O {{SERVER}}/tai-ve/ttc.mjs
- Đề mẫu đúng cấu trúc (tham khảo): curl.exe -f -O {{SERVER}}/tai-ve/de-mau.zip rồi Expand-Archive -Force de-mau.zip -DestinationPath .
- Chuyển: node ttc.mjs convert "<thư mục đề>" -o bundle-out --prefix <TIỀN_TỐ>
- Đẩy: node ttc.mjs push bundle-out --api {{SERVER}}   (thêm --replace chỉ khi người dùng đồng ý ghi đè bản nháp)
- Khoá API đã có trong $env:TTC_API_KEY. Không in khoá ra, không ghi vào file. Chưa có thì dừng lại và hỏi.
- JSON Schema của exam.json: {{SERVER}}/api/v1/format/schema

NGUỒN LÀ LATEX (gói dethi)
- Cấu trúc: config.tex (\renewcommand{\bodetitle}{TÊN BỘ ĐỀ}), dethi.sty, chapters/ch01.tex (mỗi \input là một đề), chapters/ch01-de01.tex, chapters/dapan.tex, images/, src/book.pdf (chỉ khi dùng \hinh).
- Mỗi file đề: dòng \de{1}{} hoặc \demh{...}; mỗi câu \cau{...}; trắc nghiệm \begin{chon}[4] đúng 4 \task; đúng/sai \begin{ds}[1] đúng 4 \task; trả lời ngắn \hsaO hoặc \KQ.
- Đáp án lấy từ chapters/dapan.tex: \dapansub{Đáp án Đề số 01} rồi một tabular các cặp "Câu 01 & C & Câu 02 & ĐSĐS\\"; trả lời ngắn ghi giá trị (5 hoặc $\dfrac{5}{7}$). \dapso chỉ dùng khi bảng thiếu đáp án trả lời ngắn.
- Lời giải: \loigiai{...} hoặc \begin{loigiai}...\end{loigiai} trong câu đó. Đoạn dẫn chung phải ghi "từ câu X đến câu Y".
- Công cụ KHÔNG hiểu: đánh dấu đáp án trong câu (\True, \dung, gạch chân), gói ex_test (\begin{ex}, \choice, \choiceTF, \shortans), macro tự định nghĩa lạ, TikZ cần \usetikzlibrary hoặc pgfplots. Gặp thì đổi trên BẢN SAO sang cú pháp ở trên (hình khó thì xuất PNG và dùng \includegraphics).
- File .tex lẻ: chép thư mục de-mau thành mot-de, chép file đề đè lên mot-de/chapters/ch01-de01.tex, ghi mot-de/chapters/ch01.tex chỉ còn dòng \input{chapters/ch01-de01}, chép dethi.sty, config.tex, images/ của đề, sửa chapters/dapan.tex cho khớp.

NGUỒN LÀ WORD, PDF, ẢNH: tự viết bundle-out/<mã-đề>/exam.json (UTF-8 không BOM), ảnh trong bundle-out/<mã-đề>/images/ (png, jpg, webp, svg):
{"format":"ttc-exam/v1",
 "exam":{"title":"Tên đề","code":"ma-de-01","durationMinutes":90,"catalog":["Toán 10","Ôn tập","Chương 4. Vectơ"]},
 "groups":[{"id":"g1","content":[{"type":"text","text":"Đoạn dẫn chung"}]}],
 "questions":[
  {"number":1,"type":"mcq","content":[{"type":"text","text":"Tính $\\dfrac{1}{2}+\\dfrac{1}{2}$"}],
   "choices":[[{"type":"text","text":"1"}],[{"type":"text","text":"2"}],[{"type":"text","text":"3"}],[{"type":"text","text":"4"}]],"answer":"A"},
  {"number":2,"type":"true_false","content":[{"type":"text","text":"..."}],
   "statements":[[{"type":"text","text":"a"}],[{"type":"text","text":"b"}],[{"type":"text","text":"c"}],[{"type":"text","text":"d"}]],"answer":[true,false,true,false]},
  {"number":3,"type":"short_answer","groupId":"g1","content":[{"type":"text","text":"..."},{"type":"image","src":"images/h1.png","widthPct":50}],
   "answer":"4/3","solution":[{"type":"text","text":"Lời giải"}],"level":"VD","tags":["Hàm số"]},
  {"number":4,"type":"essay","content":[{"type":"text","text":"Chứng minh ..."}],
   "rubric":[{"text":"Bước 1. ...","points":0.75},{"text":"Bước 2. ...","points":0.75},{"text":"Bước 3. Kết luận","points":0.5}],"solution":[{"type":"text","text":"Lời giải tham khảo"}]}
 ]}
Câu tự luận: "rubric" gồm 1 đến 10 bước, điểm mỗi bước là bội của 0,25, tổng là điểm câu (không cần "points", không có "answer"). Công cụ chuyển LaTeX chưa đọc câu tự luận: thêm câu tự luận trực tiếp vào exam.json.
Để "groups":[] nếu không có đoạn dẫn. Số phút, level (NB, TH, VD, VDC), tags, solution, videoUrl (https) không bắt buộc. Bảng: {"type":"table","headerRows":1,"rows":[[{"text":"x"},{"text":"y"}]]}. Bảng biến thiên KHÔNG dùng "table": dùng {"type":"variation","points":[{"x":"$-\\infty$","f":{"text":"$-\\infty$","at":"low"}},{"x":"$0$","d":"0","f":{"text":"$0$","at":"high"}},{"x":"$+\\infty$","f":{"text":"$-\\infty$","at":"low"}}],"signs":["+","-"]}. "at" là vị trí cao/thấp (high, mid, low) và phải khớp dấu. Bảng có khoảng không xác định thì dùng ảnh. Trường viết sai tên bị bỏ qua âm thầm.

QUY TẮC BẮT BUỘC
1. Không sửa file gốc; làm trên bản sao. Không bịa đề, không tự giải để điền đáp án khi nguồn không có. Thiếu hoặc không chắc thì thêm "can-kiem-tra" vào tags của câu và báo lại.
2. Công thức dùng $...$ hoặc $$...$$, LaTeX chuẩn mà KaTeX hiểu (\mathbb{R}, \overrightarrow{AB}, không dùng \R, \vect, \heva trong JSON). Trong JSON mỗi dấu \ viết thành \\.
3. Trắc nghiệm đúng 4 phương án, đúng/sai đúng 4 ý, đáp án trả lời ngắn không viết LaTeX.
4. Đọc TẤT CẢ dòng "cảnh báo" của convert và sửa trước khi đẩy. "dùng ảnh giữ chỗ" nghĩa là hình đó bị trắng.
5. Đối chiếu từng câu với nguồn (số câu, đáp án, hình, lời giải không lọt vào đề bài). Sửa exam.json chỉ sau lần convert cuối.
6. Cuối cùng báo cáo: mã đề, số câu, câu nào gắn can-kiem-tra và vì sao, cảnh báo còn lại. Nhắc người dùng: đề đang là NHÁP, vào web xem trước rồi mới Xuất bản.
````

## Cần cài thêm khi nào

Chỉ cần Node.js cho phần lớn đề. Hình có sẵn (`\includegraphics` trỏ tới PNG, JPG) không cần gì thêm.

| Đề có | Cần thêm |
|---|---|
| Hình vẽ TikZ hoặc bảng lồng nhau | XeLaTeX (MiKTeX) và poppler |
| Hình cắt từ sách scan (`\hinh`) hoặc hình là file PDF | poppler |

```powershell
winget install MiKTeX.MiKTeX
winget install oschwartz10612.Poppler
```

Cài xong đóng và mở lại PowerShell, rồi chạy lại `convert`. Nếu thiếu công cụ, `ttc` không dừng: nó thay hình bằng ảnh trắng và in `cảnh báo: ... dùng ảnh giữ chỗ`. Việc dựng hình TikZ bằng XeLaTeX **chưa được chạy thử thật**, thầy xem kỹ hình.

## Thư mục đề LaTeX

Công cụ chỉ hiểu dự án LaTeX theo gói `dethi`. Nó đọc mã nguồn `.tex`, không biên dịch cả sách.

```
bo-de/
  main.tex        (không bắt buộc; nếu có, chỉ chương nào \input ở đây mới được đọc)
  config.tex      \renewcommand{\bodetitle}{TÊN BỘ ĐỀ}
  dethi.sty       file của thầy
  chapters/
    ch01.tex      danh sách đề: \input{chapters/ch01-de01} ...
    ch01-de01.tex mỗi đề một file
    dapan.tex     bảng đáp án
  images/         ảnh cho \includegraphics, \hinhpng
  src/book.pdf    chỉ khi có \hinh (cắt hình từ sách scan)
```

Đề mẫu tải ở bước 2 đúng cấu trúc này. `dethi.sty` trong mẫu là bản rút gọn, không in ra PDF được: với đề thật dùng file của thầy.

## Cú pháp LaTeX công cụ hiểu

| Trong `.tex` | Thành gì trên web |
|---|---|
| `\de{1}{}` | Đề số 01, mã `<tiền tố>-de01` |
| `\demh{Đề minh họa}` | Đề minh họa, mã `<tiền tố>-demh` |
| `\phan{1}{...}` | Bỏ qua (số câu đánh liên tục từ 1) |
| `\cau{Nội dung}` | Một câu; số câu tự đếm theo thứ tự |
| `\begin{chon}[4] \task ... \end{chon}` | Trắc nghiệm, **đúng 4** `\task` |
| `\begin{ds}[1] \task ... \end{ds}` | Đúng/sai, **đúng 4** `\task` |
| `\hsaO` hoặc `\KQ` sau `\cau` | Trả lời ngắn |
| "từ câu X đến câu Y" nằm giữa hai câu | Đoạn dẫn chung cho câu X đến Y |
| `\includegraphics`, `\hinhpng` | Hình từ file (png, jpg, webp, pdf) |
| `\hinh{trang}{l b r t}`, `\hinhto`, `\hinhopt` | Cắt hình từ `src/book.pdf` |
| `tikzpicture` | Vẽ thành ảnh |
| `\tkzTabInit`, `\tkzTabLine`, `\tkzTabVar` | Bảng biến thiên |
| `tabular` (cả `\multicolumn`, `\multirow`) | Bảng |
| `tabular` có mũi tên | Bảng biến thiên hoặc ảnh, xem lại |
| `\loigiai{...}` hoặc môi trường `loigiai` | Lời giải của câu đó |
| `\dapso{5}` | Đáp án trả lời ngắn khi `dapan.tex` thiếu |
| `$...$`, `$$...$$`, `\(...\)`, `\[...\]` | Công thức |
| `\R \N \Z \Q \imp \sqq \st \sd \vect{} \abs{} \heva{} \hoac{} \degree` | Tự đổi sang LaTeX chuẩn |
| `\textbf`, `\textit`, `\emph`, `\underline`, `\\`, `\par` | Đậm, nghiêng, xuống dòng, đoạn mới |
| Lệnh dàn trang (`\vspace`, `\noindent`, cỡ chữ, `center`) | Bỏ qua |

Đoạn dẫn chỉ được nhận khi đoạn đầu tiên của nó ghi rõ khoảng câu và không có dòng mở đầu bằng "Lời giải", "Đáp án", "Đáp số". Chữ khác nằm giữa hai câu được chuyển vào lời giải của câu trước (trước câu 1 thì bị bỏ) và câu bị gắn **Cần kiểm tra**. Hình đứng ngay sau `\end{chon}` hoặc `\hsaO` thuộc về câu ngay trước.

### Bảng đáp án

Đáp án lấy từ `chapters/dapan.tex`. Trả lời ngắn thiếu trong bảng thì lấy `\dapso`; hai nơi khác nhau thì giữ theo bảng và gắn nhãn.

```latex
\dapansub{Đáp án Đề số 01}
\begin{tabular}{|c|c|c|c|}
Câu 01 & C & Câu 02 & ĐSĐS\\
Câu 03 & 5 & Câu 04 & $\dfrac{5}{7}$\\
\end{tabular}
```

### Công cụ KHÔNG hiểu

| Viết thế này | Hậu quả | Phải làm |
|---|---|---|
| Đánh dấu đáp án trong câu (`\True`, `\dung`, gạch chân) | Không đọc | Ghi vào `dapan.tex` |
| Gói `ex_test` (`\begin{ex}`, `\choice`, `\choiceTF`, `\shortans`) | Phương án bị dồn vào đề bài | Đổi sang `\cau` + `chon`, `ds`, `\hsaO` |
| `chon`, `ds` khác 4 `\task` | Thừa bị cắt, thiếu bị thêm ô trống, gắn nhãn | Sửa `.tex` |
| `itemize`, `enumerate` | Thành các dòng chữ | Xem lại trên web |
| Lệnh tự định nghĩa khác | Chỉ giữ chữ bên trong | Thay bằng LaTeX chuẩn |
| Macro riêng trong công thức | Không cảnh báo, hiện **chữ đỏ** | Thay bằng LaTeX chuẩn |
| TikZ cần `\usetikzlibrary`, `pgfplots` | Hình trắng | Xuất hình ra PNG, dùng `\includegraphics` |

## File .tex lẻ (không theo bộ)

Dựng một thư mục tạm từ đề mẫu. Thay `D:\De\de-cua-thay.tex` bằng file của thầy (file phải bắt đầu bằng `\de{1}{}`):

```powershell
Copy-Item -Recurse de-mau mot-de
Copy-Item "D:\De\de-cua-thay.tex" mot-de\chapters\ch01-de01.tex -Force
Set-Content -Encoding ascii mot-de\chapters\ch01.tex '\input{chapters/ch01-de01}'
```

Sau đó chép `dethi.sty`, `config.tex`, `images` của thầy vào `mot-de`, sửa `mot-de\chapters\dapan.tex` cho đúng đáp án (tiêu đề `Đáp án Đề số 01` ứng với `\de{1}`), rồi:

```powershell
node ttc.mjs convert mot-de -o bundle-le --prefix le
node ttc.mjs push bundle-le --api {{SERVER}}
```

Bảng đáp án thừa của đề khác chỉ sinh cảnh báo `có bảng đáp án "02" nhưng không có đề tương ứng`.

## Kiểm kết quả trước khi đẩy

Mỗi đề là một thư mục `bundle-out\<mã>` gồm `exam.json` và `images`.

1. Số đề, số câu khớp bản gốc.
2. Đọc hết dòng `cảnh báo`. Dòng `[mã] câu N` chỉ đúng câu cần xem.
3. Tìm câu bị gắn nhãn (đáp án thiếu hoặc lệch, đang để đáp án tạm):

```powershell
Get-ChildItem bundle-out -Recurse -Filter exam.json | Select-String 'can-kiem-tra'
```

4. Ảnh trắng (giữ chỗ) là file dưới 200 byte:

```powershell
Get-ChildItem bundle-out -Recurse -File -Include *.png,*.webp | Where-Object Length -lt 200
```

Lỗi thì sửa **bản sao** của `.tex` rồi chạy lại `convert`. **Không tự nghĩ ra đáp án**: không chắc thì để nhãn `can-kiem-tra`.

## Cách khác: tải file zip trên web

Trang [Nhập đề]({{SERVER}}/teacher/import) nhận zip chứa đề **đã chuyển** (`exam.json` + `images`), không nhận file `.tex`.

```powershell
tar -a -cf de.zip -C bundle-out vidu-de01
```

Kéo `de.zip` vào trang Nhập đề. Dùng `tar` như trên, **đừng dùng `Compress-Archive`**: nó ghi đường dẫn kiểu `\` nên web không tìm thấy `exam.json`.

## Định dạng ttc-exam/v1

Dành cho AI hoặc khi cần sửa `exam.json` bằng tay. Một đề là một thư mục có `exam.json` (UTF-8) và `images` (png, jpg, webp, svg; mỗi file tối đa 15 MB; không có thư mục con). JSON Schema: [{{SERVER}}/api/v1/format/schema]({{SERVER}}/api/v1/format/schema). Trường viết sai tên bị bỏ qua mà **không báo lỗi**.

| Cấp | Trường |
|---|---|
| Ngoài cùng | `format` = `"ttc-exam/v1"`, `exam`, `groups` (để `[]` nếu không có), `questions` (1 đến 200 câu) |
| `exam` | Bắt buộc `title`, `code` (2 đến 64 ký tự `a-z0-9-`). Thêm được: `durationMinutes`, `tags`, `description`, `scale`, `tfScale`, `catalog` |
| Câu hỏi | Bắt buộc `number`, `type`, `content`, `answer`. Thêm được: `groupId`, `solution`, `videoUrl` (https), `tags`, `level`, `points` |

`exam.catalog` (tùy chọn) gợi ý chỗ xếp đề trong thư viện: phần tử đầu là khối (`Toán 10`, `Toán 11`, `Toán 12`, `THPTQG`, `HSA`), sau đó là tên từng cấp mục ghi đủ (ví dụ `Chương 4. Vectơ`). Web gợi ý sẵn mục này ở "Xếp vào mục", không tự xếp.

| `type` | Trường riêng | `answer` |
|---|---|---|
| `mcq` | `choices`: đúng 4 phương án | `"A"` đến `"D"` |
| `true_false` | `statements`: đúng 4 ý | 4 giá trị `true`/`false` |
| `short_answer` | `accept` (đáp án khác cũng đúng) | Chuỗi như `"5"`, `"4/3"`, `"1,5"` |
| `essay` | `rubric`: 1 đến 10 bước `{text, points}`, `points` là bội của 0,25, tổng là điểm câu | Không có `answer`; thầy chấm tay hoặc nhờ AI đề xuất |

Trả lời ngắn so theo giá trị: `4/3` bằng `8/6`, `1,5` bằng `1.5`; cả `,` và `.` đều là dấu thập phân.

| Khối nội dung | Trường |
|---|---|
| Chữ | `type: "text"`, `text` |
| Hình | `type: "image"`, `src: "images/ten.png"`, thêm được `alt`, `widthPct` (10 đến 100) |
| Bảng | `type: "table"`, `headerRows`, `rows` (mỗi ô có `text`, thêm được `colSpan`, `rowSpan`) |
| Bảng biến thiên | `type: "variation"`, `points`, `signs`, `labels` |

Ví dụ khối `variation` (bảng biến thiên của $y = x^3 - 3x^2$):

```json
{
  "type": "variation",
  "points": [
    { "x": "$-\\infty$", "f": { "text": "$-\\infty$", "at": "low" } },
    { "x": "$0$", "d": "0", "f": { "text": "$0$", "at": "high" } },
    { "x": "$2$", "d": "0", "f": { "text": "$-4$", "at": "low" } },
    { "x": "$+\\infty$", "f": { "text": "$+\\infty$", "at": "high" } }
  ],
  "signs": ["+", "-", "+"]
}
```

Trong đó: `at` là vị trí cao/thấp của giá trị (`"high"`, `"mid"`, `"low"`) và phải khớp dấu trong `signs`; `d` là ký hiệu trên dòng đạo hàm (`"0"` hoặc `"||"`, bỏ qua nếu trống); tại điểm có hai gạch đứng dùng `left` và `right` (giới hạn trái/phải) thay cho `f`.

Công thức: `$...$` trong dòng, `$$...$$` riêng dòng; trong JSON mỗi dấu `\` viết thành `\\`. Đậm `**chữ**`, nghiêng `*chữ*`, tách đoạn bằng một dòng trống.

Nhãn `can-kiem-tra` trong `tags` của câu nghĩa là chưa chắc, phải xem lại. Web chặn **Xuất bản** khi còn nhãn (có nút **Vẫn xuất bản**).

## Thông báo lỗi và cách sửa

| Thông báo | Cách sửa |
|---|---|
| `Thiếu khoá API` | Làm lại bước 3 |
| `unauthorized (HTTP 401)` | Khoá sai hoặc đã thu hồi: tạo khoá mới |
| `code_exists (HTTP 409)` | Đề còn nháp: thêm `--replace`. Đã xuất bản: đổi mã (`--prefix` khác) |
| `bundle không hợp lệ` + `questions[2]...` | Sửa đúng chỗ được nêu (`questions[2]` là câu thứ 3) |
| `exam.json không đọc được` | JSON hỏng, hay gặp do viết `\` đơn |
| `thiếu file ảnh` | Thêm file hoặc sửa đúng tên, đúng hoa/thường |
| `payload_too_large (HTTP 413)` | Nén ảnh hoặc tách đề |
| `fetch failed` | Sai địa chỉ `--api` hoặc mất mạng |
| `Không tìm thấy thư mục bundle nào` | Trỏ sai thư mục: phải có `exam.json` |
| `Đã chuyển 0 đề` | Sai thư mục, hoặc `ch01.tex` không `\input` đề nào |
| `không thấy \de{..} hoặc \demh{..}` | File đề thiếu dòng đầu |
| `không xác định loại` | Câu thiếu `chon`, `ds` hoặc `\hsaO` |
| `thiếu đáp án câu N`, `thừa đáp án câu N` | Số câu trong `dapan.tex` lệch, thường do thiếu hoặc thừa một `\cau` |

## Sửa trên web

Ở màn xem trước đề nháp, nút **Sửa câu** sửa được đề bài, phương án, lời giải, hình, bảng biến thiên, nhãn, mức độ, đáp án; lưu xong thì nhãn **Cần kiểm tra** của câu được gỡ. Đoạn dẫn chung, link video, thêm bớt câu thì sửa `.tex` rồi đẩy lại với `--replace`.

Với đề đã xuất bản, mỗi lần sửa câu sẽ đi qua bước **Kiểm tra trước khi xuất bản** và tạo phiên bản mới cho lượt làm sau; bài đã làm và đang làm giữ nguyên câu và đáp án cũ (có thể chọn chấm lại bài cũ khi đổi đáp án) và xem lại các bản cũ ở nút **Lịch sử**.
