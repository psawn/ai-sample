---
name: cross-review
description: Claude và ChatGPT (qua Codex CLI) cùng phản biện CÁCH VIẾT CODE, COMMENT trong code, NOTE NOTION, hoặc GAME (asset, gameplay, UI/UX, so sánh 2 phiên bản hay 2 game) — mỗi bên review độc lập, rồi tranh luận từng điểm bất đồng, kết quả cuối gồm những điểm đã kiểm tra là có căn cứ + danh sách bất đồng để user tự quyết. Dùng skill này khi user muốn "hỏi thêm ChatGPT", "để 2 AI cùng review / tranh luận / phản biện", "lấy ý kiến thứ hai", "Claude với ChatGPT cùng đánh giá", "cross-review", hoặc gõ /cross-review — kể cả khi họ chỉ nói "cho chatgpt xem code này", "2 bên cùng review comment file này" "2 bên cùng xem note Notion này", "2 bên so sánh gameplay 2 bản này" hay "cho chatgpt xem sprite / màn hình này". Không dùng cho code review thông thường mà user không nhắc tới ChatGPT/Codex/hai bên/tranh luận.
---

# Cross-review: Claude ⇄ ChatGPT phản biện code / comment / note Notion / game

Mục tiêu: tìm ra những nhận xét **có căn cứ**, và tách riêng những điểm còn tranh cãi để user quyết.

- **Điều kiểm tra được** (bug, số liệu, kiến thức): căn cứ quan trọng hơn đồng thuận. Hai model cùng nói vẫn có thể cùng sai, nên điểm trùng nhau cũng phải kiểm tra.
- **Câu chữ, bố cục, thẩm mỹ:** không chạy thử được, nên dựa vào đồng thuận.

ChatGPT được gọi qua **Codex CLI** (`codex exec`), dùng hạn mức gói ChatGPT của user, không cần API key.

## 0. Kiểm tra trước khi chạy

```bash
codex --version && codex login status
```

- Chưa cài → `npm i -g @openai/codex`. Chưa đăng nhập → bảo user tự chạy `codex login` (mở trình duyệt, Claude không làm thay được).
- Codex báo hết hạn mức (usage limit) → dừng, báo user. Đề xuất: chờ hạn mức hồi lại, hoặc chuyển sang OpenAI API key (trả theo token). Không tự ý đổi sang dịch vụ tính tiền.
- Không gửi cho Codex nội dung chứa secret (`.env`, token, mật khẩu). Nếu đối tượng review có chứa, che đi trước.
- Sandbox `read-only` chỉ chặn ghi: Codex vẫn đọc được `.env` nằm trong repo. Vì vậy prompt nào cũng phải có câu cấm mở file chứa key (có sẵn trong mẫu). Repo có dữ liệu khách hàng hoặc thông tin nội bộ công ty thì cho Codex chạy trên bản sao đã bỏ các file đó.

## 1. Xác định đối tượng và tiêu chí

| Đối tượng | Lấy nội dung thế nào | Tiêu chí |
|---|---|---|
| Cách viết code | Đọc file (hoặc `git diff` nếu user nói "thay đổi của tôi"). Không nói phạm vi → cả file | [references/code-criteria.md](references/code-criteria.md) |
| Comment trong code | Như trên | [references/comment-criteria.md](references/comment-criteria.md) |
| Note Notion | Fetch page bằng Notion MCP, lưu thành markdown vào scratchpad (Codex không đọc được Notion) | [references/notion-criteria.md](references/notion-criteria.md) |
| Game: asset, gameplay, UI/UX | Ảnh, frame cắt từ video, code và file dữ liệu liên quan (mục 1c) | [references/game-criteria.md](references/game-criteria.md), chỉ phần đang review |
| Code game | Như "Cách viết code" | code-criteria.md, cộng phần "Code game" trong game-criteria.md |

User chỉ nói "review file này" mà không rõ code hay comment → review cả hai, gắn nhóm `code` | `comment` cho từng nhận xét. Đọc file tiêu chí tương ứng trước khi review. Nếu user đưa thêm tiêu chí riêng, gộp vào và dùng chung cho cả hai bên — hai bên phải chấm theo **cùng một bộ tiêu chí**, nếu không thì bất đồng chỉ là do khác thước đo.

## 1b. Thư mục phiên + viewer trực tiếp

Mỗi lần chạy dùng một thư mục phiên mới: `<scratchpad>/cross-review/<tên-ngắn>/` (VD `dag-geval-06`). Mọi file của phiên đặt tên **đúng quy ước** dưới đây, vì viewer nhận diện file theo tên. `<part>` là nhóm review: `code`, `comment`, `note`, `asset`, `gameplay`, `uiux`. Review nhiều nhóm thì tách mỗi nhóm 1 part, chạy song song.

| File | Ai ghi | Ý nghĩa |
|---|---|---|
| `state.json` | Claude | `{"title": "<tên file/note>", "phase": "Vòng 1 · review độc lập"}`, cập nhật `phase` khi sang vòng mới |
| `round<N>-<part>-prompt.md` | Claude | Prompt gửi Codex. Từ vòng 2 trở đi, đây chính là lời phản biện của Claude |
| `claude-round1-<part>.md` | Claude | Review độc lập của Claude |
| `codex-round<N>-<part>.md` | script | Câu trả lời của Codex. Có file này nghĩa là Codex đã xong |
| `codex-round<N>-<part>.md.log` | script | Log Codex đang chạy |
| `img/*.png` | Claude | Ảnh dùng trong phiên (mục 1c). Viewer hiện ảnh viết dạng `![mô tả](img/ten.png)` |
| `final.md` | Claude | Báo cáo cuối (mục 5) |
| `diff.md` | Claude | Các chỗ sẽ sửa, viewer hiện 2 cột Cũ và Mới (mục 5, "Xem trước khi sửa") |

Ngay sau khi tạo thư mục phiên và `state.json`, mở viewer bằng Bash với `run_in_background: true`:

```bash
node <skill-dir>/scripts/viewer.js <session-dir> --open
```

Viewer in `VIEWER READY http://localhost:<port>` (port bắt đầu từ 4777, bận thì tự tăng) và tự mở trình duyệt. Báo user link này. Trang tự cập nhật mỗi 2 giây: hai cột Claude ⇄ ChatGPT cho từng vòng, log Codex chạy trực tiếp khi nó đang nghĩ, và báo cáo cuối hiện ở đầu trang khi có `final.md`. Nếu viewer đã chạy từ phiên trước thì dừng nó (TaskStop) trước khi mở cái mới.

## 1c. Review game: chuẩn bị ảnh và so sánh A/B

Cả 2 bên phải xem **cùng 1 bộ ảnh**. Chép ảnh vào `<session-dir>/img/`, tên chỉ gồm chữ thường không dấu, số và dấu `-` (VD `a-hud.png`), định dạng PNG, JPG hoặc WebP.

- **Asset:** ảnh gốc, ảnh ở cỡ hiển thị thật trên nền game, ảnh đặt cạnh 2–3 asset có sẵn. Asset 3D thì render hoặc chụp vài góc.
- **UI/UX:** screenshot từng màn hình và từng trạng thái cần xét.
- **Gameplay:** video không gửi thẳng cho Codex được, nên cắt thành contact sheet (nhiều frame ghép vào 1 ảnh). VD 2 frame mỗi giây, 12 frame mỗi ảnh: `ffmpeg -i play.mp4 -vf "fps=2,scale=480:-1,tile=4x3" img/a-play-%02d.png`. Đoạn cần xem kỹ (cú đánh, cú nhảy) thì cắt riêng đoạn đó với fps cao hơn. Kèm code và file số liệu của cơ chế đang xét.
- **Âm thanh:** cả 2 model không nghe được. Chỉ kiểm được thông số file, còn lại ghi vào "Cần chơi thử".
- User chưa đưa ảnh hay video thì tự chạy game để chụp nếu chạy được, không thì hỏi xin. Không review hình ảnh chỉ dựa trên code hay lời mô tả.
- Chỉ gửi ảnh cần cho phần đang review, thường dưới 10 ảnh mỗi lượt, vì ảnh tốn hạn mức. Ảnh lộ tài khoản, chat, thông tin người khác thì che trước khi gửi.

**So sánh 2 bản hoặc 2 game:**

- Gọi tên cố định A và B ở mọi file, ảnh đặt tiền tố `a-`, `b-`. Chụp cùng màn, cùng tình huống, cùng độ phân giải. Khác điều kiện thì ghi rõ trong prompt.
- Không cho Codex biết bản nào của user, bản nào mới hơn, hay Claude nghiêng về bản nào, vì dễ kéo lệch kết quả.
- Mỗi tiêu chí chọn `A | B | ngang nhau | không đủ bằng chứng`, kèm bằng chứng. Không cộng điểm thành 1 con số tổng.
- So với game khác thì học cách giải quyết vấn đề, không chép asset, nhân vật, tên riêng của game đó.

## 2. Vòng 1 — review độc lập (blind)

Thứ tự này quan trọng: bên nào đọc ý kiến bên kia trước sẽ bị neo theo, và cuộc tranh luận mất giá trị.

1. **Gửi Codex trước, chạy nền** (Codex thường mất vài phút):
   - Viết prompt vòng 1 theo mẫu trong [references/prompts.md](references/prompts.md) ra `<session-dir>/round1-<part>-prompt.md`.
   - Chạy `bash <skill-dir>/scripts/ask-codex.sh <session-dir>/round1-<part>-prompt.md <session-dir>/codex-round1-<part>.md <workdir>` với `run_in_background: true`.
   - Có ảnh thì thêm đường dẫn từng ảnh vào cuối lệnh: `... <workdir> <session-dir>/img/a-hud.png <session-dir>/img/b-hud.png`. Gửi đủ ảnh ở mọi vòng, vì mỗi vòng là 1 phiên Codex mới.
   - `<workdir>`: thư mục repo nếu review file code; thư mục phiên nếu review note Notion (đã lưu ra markdown) hoặc game chỉ có ảnh.
2. **Trong lúc chờ, Claude tự review** theo cùng tiêu chí, ghi ra `<session-dir>/claude-round1-<part>.md` **trước khi** mở kết quả của Codex. File này là bằng chứng review độc lập.
3. Mỗi nhận xét gồm: vị trí (số dòng / tên mục / ảnh và vùng trong ảnh), vấn đề, vì sao, đề xuất sửa cụ thể, mức độ (`quan trọng` | `nit`).
   - `quan trọng`: chỉ ra được tình huống cụ thể làm sai kết quả, mất dữ liệu, lộ thông tin, hoặc khiến người đọc hiểu sai.
   - `nit`: mọi thứ còn lại.
   - Không thấy lỗi nào thì ghi là không có, không cố tìm cho đủ.

Từ lúc gửi Codex tới khi có báo cáo cuối, Claude không sửa file đang được review. User sửa giữa chừng thì đọc lại chỗ đã đổi và bỏ những nhận xét không còn đúng.

Báo user ngắn gọn ở mỗi bước (ví dụ: "Codex đang review, tôi review song song").

## 3. So sánh và kiểm chứng

Khi Codex xong, xếp mọi nhận xét của hai bên vào 3 nhóm:

- **Trùng nhau** (cùng vị trí, cùng bản chất) → vẫn mở lại nguồn để kiểm tra như nhóm dưới, đúng thì mới tính là đồng thuận.
- **Chỉ Codex nêu** → Claude **mở lại nguồn để kiểm chứng** trước khi phản hồi: trích dẫn có đúng nguyên văn không, số dòng có đúng không, nhận định có khớp code không, thứ được tả có thật trong ảnh không (mở lại ảnh để xem). Model hay trích sai hoặc bịa câu gốc — đừng đồng ý hay bác bỏ chỉ dựa trên lời mô tả.
- **Chỉ Claude nêu** → giữ lại để Codex phản hồi.

**Chạy thử** khi điểm `quan trọng` mà đọc nguồn chưa đủ kết luận, và cách thử nhanh, an toàn (chạy 1 test, 1 lệnh, 1 đoạn script ngắn). Claude chạy, rồi dán lệnh và kết quả vào prompt vòng sau để Codex cùng xem. Cách thử phải gọi LLM nhiều lần (eval) hoặc tốn tiền thì hỏi user trước. Không thử được thì ghi "chưa kiểm được" và còn thiếu gì, không đoán.

Claude cũng được phép (và nên) đổi ý về nhận xét của chính mình nếu kiểm chứng thấy mình sai. Mục tiêu là tìm điểm đúng, không phải thắng.

## 4. Vòng tranh luận (tối đa 2 vòng)

1. Gửi Codex prompt vòng tranh luận (mẫu trong `references/prompts.md`): liệt kê điểm đã đồng thuận (không bàn lại), phản hồi của Claude cho từng điểm riêng của Codex kèm bằng chứng, và các điểm riêng của Claude. Gắn nhãn A, B, C… cho từng mục để đối chiếu.
2. Yêu cầu Codex trả lời mỗi mục một dòng, chọn 1 trong 4:
   - `ĐỒNG Ý`: đồng ý cả lỗi lẫn cách sửa.
   - `ĐỒNG Ý CÓ LỖI, SỬA CÁCH KHÁC`: kèm cách sửa.
   - `CHỈ ĐÚNG MỘT PHẦN`: kèm phần nào sai.
   - `GIỮ Ý KIẾN`: kèm bằng chứng.
3. Với mục Codex trả lời khác `ĐỒNG Ý` và có lý do mới → Claude kiểm chứng lại; thấy hợp lý thì đổi ý, không thì phản biện tiếp ở vòng sau.
4. Dừng khi hết bất đồng, hoặc sau 2 vòng, hoặc khi một vòng không ai đổi ý. Mỗi vòng tốn token của cả Claude lẫn hạn mức ChatGPT, lặp lại lập luận cũ là phí.

Nhượng bộ không có lý do (của cả hai bên) không tính là đồng thuận — model có xu hướng xuôi theo người đối diện. Nếu Codex đồng ý mà lý do chỉ là lặp lại lời Claude, ghi chú điều đó.

## 5. Báo cáo cuối

Ghi báo cáo ra `<session-dir>/final.md` (viewer hiện nó ở đầu trang), đặt `phase` trong `state.json` thành `"Xong"`, rồi trả lời user cùng nội dung trong chat. Viết bằng tiếng Việt, theo mẫu:

```markdown
## Kết quả cross-review: <tên file / tên note>
Số vòng: N · Codex review độc lập: có · Claude review độc lập: <có | không hẳn, Claude là người viết>

### ✅ Nên sửa
| # | Vị trí | Vấn đề | Đề xuất sửa | Căn cứ | Mức độ |
|---|---|---|---|---|---|

### ⚖️ Còn bất đồng — bạn quyết
| # | Vị trí | Claude nói | ChatGPT nói |
|---|---|---|---|

### ❓ Chưa kiểm được
- <vị trí>: <vấn đề>. Còn thiếu: <gì>

### 🗑️ Đã loại (một bên rút lại)
- <vị trí>: <ai nêu> — rút vì <lý do> (một dòng mỗi mục)

### 👍 Cả hai cùng khen
- ...

Lưu ý: đồng thuận ≠ chắc chắn đúng; hai model có thể chung điểm mù.
```

Cách chia nhóm:

- **Nên sửa:** cả hai đồng ý và đã kiểm tra nguồn. Hoặc một bên không đồng ý nhưng **kết quả chạy thử** chứng minh có lỗi, khi đó ghi rõ bên nào không đồng ý và vì sao.
- **Bạn quyết:** bất đồng mà hai bên chỉ dựa vào đọc nguồn hoặc phán đoán. Claude vừa tranh luận vừa viết báo cáo, nên không tự xử mình đúng trong trường hợp này. Cả hai đồng ý có lỗi nhưng khác cách sửa cũng nằm ở đây, ghi "cả hai đồng ý có lỗi" và điểm được, mất của từng cách.
- **Chưa kiểm được:** không có thì bỏ mục này.

Cột "Căn cứ": `đã chạy` (kèm kết quả ngắn), `đọc nguồn`, hoặc `đồng thuận` với câu chữ và thẩm mỹ.

Claude vừa viết chính code hoặc note này trong cùng cuộc chat thì ghi "không hẳn, Claude là người viết" ở dòng đầu báo cáo, vì Claude dễ bỏ qua lỗi của mình.

Sắp xếp mục nên sửa: `quan trọng` trước, `nit` sau, trong mỗi mức thì hậu quả nặng nhất lên đầu. Nếu review cả code lẫn comment, thêm cột "Nhóm" (`code` | `comment`) vào hai bảng. Review game nhiều part cũng vậy. Mục "Đã loại" giữ ngắn — nó cho user thấy tranh luận có thực chất, không cần chi tiết.

Review game thì thêm vào báo cáo, phần nào không có thì bỏ:

```markdown
### 🆚 So sánh A và B
| Tiêu chí | Claude chọn | ChatGPT chọn | Bằng chứng |
|---|---|---|---|

### 🎮 Cần chơi thử
- <điều ảnh và code không cho biết>: <cách thử>
```

### Xem trước khi sửa

Có điểm nên sửa thì luôn cho user xem trước phần sẽ update trên viewer, chia 2 cột Cũ | Mới. Ghi ra `<session-dir>/diff.md` theo khuôn sau, viewer tự hiện ở đầu trang và tự tô màu các từ khác nhau:

```markdown
## Chỗ: <vị trí>
### Cũ
<nguyên văn hiện tại>
### Mới
<nguyên văn sẽ ghi vào>
### Vì sao
<1 dòng>
```

- Viết bằng Markdown (`**đậm**`, không dùng `<b>`), vì viewer hiện thẻ HTML thành chữ. Code đặt trong khối ``` ở cả 2 phần.
- Chia thành từng chỗ nhỏ, để Cũ và Mới của cùng 1 ý nằm ngang nhau.
- Chỗ thêm mới thì phần Cũ ghi "(chưa có)". Chỗ bị xóa thì phần Mới ghi "(bỏ)".
- Trong chat chỉ đưa link viewer, 1 dòng tóm tắt mỗi chỗ và câu hỏi có áp dụng không. Không chép lại bản cũ và mới.
- Chỉ đưa vào các điểm thuộc nhóm "Nên sửa". Bản **Mới** phải đúng là cách sửa ghi trong báo cáo. Hai nhóm còn lại không đưa vào.
- Asset thì đặt ảnh vào 2 phần: Cũ là `![cũ](img/hero-cu.png)`, Mới là `![mới](img/hero-moi.png)`. Chưa tạo được ảnh mới thì phần Mới mô tả đúng thứ sẽ đổi, không nói như đã có ảnh.
- Chưa sửa file hay Notion ở bước này. Hỏi user có áp dụng không, user đồng ý mới sửa. Sửa đúng bản đã cho xem; cần đổi khác thì cho xem lại.

Sau báo cáo:

- User chỉ nói "review", "cho ChatGPT xem" → cho xem trước như trên rồi **hỏi**. Không tự sửa file hay Notion page khi chưa được đồng ý.
- User nói "review và sửa", "sửa luôn" → vẫn cho xem trước so sánh cũ/mới, user đồng ý thì áp dụng và báo lại đã sửa gì. Không chạy thêm vòng chấm lại.
- Chỉ khi user nói rõ "sửa tới khi cả 2 đồng ý", "chấm lại sau khi sửa" → sửa trên bản nháp, gửi bản nháp cho Codex và Claude chấm độc lập **ĐẠT / CHƯA ĐẠT** từng file hoặc từng toggle. Sửa phần còn CHƯA ĐẠT, tối đa 2 vòng chấm lại. Bất đồng về văn phong còn lại thì giao user quyết. Chấm xong thì cho xem trước như trên rồi mới ghi vào file hoặc Notion.

Sửa code xong thì chạy test, lint hoặc type check liên quan nếu repo có, và báo kết quả thật. Lỗi tìm ra bằng chạy thử thì chạy lại đúng cách thử đó. Đây là kiểm tra bằng lệnh, không phải thêm vòng chấm với Codex.

Khi sửa, theo đúng skill gốc: comment theo code-comments, note Notion theo notion-course-notes (cách đăng ở mục 6 của skill đó).

Sửa asset game:

- Codex trong skill này chỉ review, không sửa asset. Claude sửa bằng script hoặc tool có sẵn (đổi cỡ, cắt, đổi màu, ghép sprite sheet). Cần vẽ mới thì nói rõ và để user chọn tool.
- Làm trên bản sao trong thư mục phiên. User đồng ý mới ghi đè, và trước đó kiểm tra file gốc đã commit trong git, chưa thì giữ lại 1 bản gốc.
- Giữ nguyên tên file, kích thước, pivot, lưới frame và file cấu hình đi kèm của engine (VD `.meta` của Unity, `.import` của Godot), trừ khi user muốn đổi.

## Ghi chú kỹ thuật

- Luôn gọi Codex qua `scripts/ask-codex.sh` (prompt ghi ra file, đưa vào bằng `- < file`, ảnh đưa vào bằng `--image=<file>`). Nếu tự gọi `codex exec "<prompt>"` từ Bash tool, Codex thấy stdin còn mở và treo ở "Reading additional input from stdin..." — đã gặp thật. Gọi tay thì thêm `< /dev/null`.
- Mỗi vòng gửi đầy đủ bối cảnh trong prompt thay vì dựa vào `codex exec resume` — kết quả ổn định hơn và dễ đọc lại.
- Codex chạy với `--sandbox read-only`: nó đọc được file để kiểm chứng nhưng không sửa được gì.
- Nếu user đã đăng ký MCP server `codex` (tool `mcp__codex__*` có sẵn trong phiên), có thể dùng tool đó thay cho script; quy trình giữ nguyên. Trên Windows, đăng ký MCP phải chạy bằng PowerShell: `claude mcp add codex -- cmd /c codex mcp-server` (Git Bash tự đổi `/c` thành `C:/` và làm hỏng lệnh).
