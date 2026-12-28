---
name: code-comments
description: Viết hoặc sửa comment trong file code của repo (header file, comment đầu hàm, comment trong code) và file hướng dẫn README ngắn gọn mà đủ dễ hiểu với user — giải thích đúng thuật ngữ, có ví dụ giá trị thật khi cần, không comment rác, không lặp ý. Dùng skill này mỗi khi user nói "update comment", "comment khó hiểu", "viết lại comment cho dễ hiểu", "comment dài quá", "rút gọn comment", "thêm comment", "sao không có comment", hoặc vừa hỏi đáp xong một khái niệm trong code rồi bảo "update comment để dễ hiểu"; cả khi tự viết file code / lesson mới trong repo (header, comment) hay README hướng dẫn chạy. Không dùng cho note Notion (dùng notion-course-notes), và không tự sửa file khi user chỉ hỏi.
---

# Code comments

Người đọc comment là user: dev Node/TypeScript đang học AI engineering. Họ đọc header và comment để hiểu **code làm gì bên trong**, không đọc để xem lại code đã viết gì.

Mục tiêu (user đặt): **ngắn gọn nhưng đủ dễ hiểu là đủ**. Khi hai điều mâu thuẫn thì dễ hiểu trước, rồi câu gãy gọn, rồi mới tới ngắn.

- Ngắn bằng cách **bỏ ý thừa, ý lặp**, không phải bằng cách nén nhiều ý vào 1 câu.
- Viết đủ ý xong thì dừng. Không thêm ví dụ, trường hợp, lý do chỉ để "cho chắc".

Chỉ sửa file khi user bảo ("update", "thêm", "sửa"). User hỏi "X là gì", "sao lại thế" thì trả lời trong chat.

## 1. Header file

**Repo học AI thì chỉ comment phần liên quan AI**, VD LLM, prompt, RAG, embedding, vector database, semantic cache, guardrail, LangGraph, eval, prompt injection. Quy tắc này áp dụng cho cả header, comment đầu hàm và comment trong code. User là dev Node nên không cần giải thích đăng nhập, cookie, hash, SQL, CSS, Docker. File không có phần AI thì tối đa 1 dòng nói file làm gì.

Đặt đầu file, khoảng 30–40 dòng (file nhiều khái niệm thì tới khoảng 50). Gồm các phần, phần nào không cần thì bỏ:

- **1 dòng mục đích**: file làm gì.
- **Từ cần biết**: mọi thuật ngữ, tên lệnh mà header và code dựa vào. Mỗi từ 1–3 dòng, từ khó hình dung thì thêm ví dụ giá trị thật.
- **Luồng xử lý**: 1 input đi qua code thế nào, hàm → hàm, mỗi bước trả gì. VD `email → buildTriageUserPrompt → llmRouter.invoke → { reasoning, classification } → rẽ nhánh`. Mỗi bước 1 dòng, các bước con để ở comment đầu hàm. Không liệt kê các test case của `main()` (user gọi là "thừa").
- **Cách chạy**: lệnh chạy, cờ (`--watch`...), service cần bật trước.

Không đưa vào header:
- Kết quả chạy thử, log. User tự chạy và đọc. Giá trị mong đợi dùng để kiểm tra (VD điểm mong đợi của mẫu cố định) thì được.
- Tên khóa học, công cụ của khóa (PyRIT, notebook, "Module N"), bảng so sánh khóa ↔ repo. Những thứ đó để trong câu trả lời hoặc Notion.

## 2. Comment đầu hàm

- Viết khi tên hàm chưa nói đủ: hàm làm gì, và lý do không tự nhìn ra (VD `ensureCollection`: "upsert vào collection chưa có thì Qdrant báo lỗi"; nhánh nào xảy ra khi nào).
- Bỏ qua hàm mà tên đã nói hết (`saveManifest`, `fetchJson`).
- Hàm có nhiều trường hợp thì liệt kê từng trường hợp 1 dòng, cùng khuôn.
- Tên hàm đã rõ, chỉ cần thêm 1 ý → comment 1 dòng `/** ... */`.
- Hàm nhiều bước → đánh số, mỗi bước 1 dòng. Các trường hợp trả `null` hoặc lỗi gộp vào 1 câu, không nhắc lại ở từng bước.
- User đọc comment này bằng cách hover trong VS Code. Vì vậy viết mỗi trường hợp thành 1 mục `- `, và chèn 1 dòng ` *` trống giữa các khối. Nếu chỉ thụt đầu dòng thì VS Code nối các dòng thành 1 đoạn.
- `@returns`: chỉ mô tả field mà tên chưa đủ rõ. Không viết "answer: câu trả lời".

Mẫu user đã duyệt ("rất dễ hiểu"). Bản trước đó dài gấp rưỡi, vì kể lại ví dụ đã có ở header và rải các trường hợp trả null ra 4 chỗ:

```js
/**
 * Tìm câu hỏi cũ có câu trả lời dùng được cho câu hỏi mới:
 *   1. findCandidates: lấy từ Redis tối đa 3 câu hỏi cũ gần nghĩa với câu mới.
 *   2. pickEquivalent: nhờ LLM chọn 1 câu dùng chung được câu trả lời.
 *   3. Trả câu trả lời đã lưu của câu được chọn.
 *
 * Không tìm được câu nào, hoặc có lỗi, thì trả null. Khi đó server.js chạy graph để trả lời.
 *
 * Câu mới dùng lại câu trả lời cũ thì không được lưu vào cache.
 * Nếu lưu, câu sau có thể khớp với câu mới này và nhận câu trả lời đã lệch xa câu hỏi gốc.
 *
 * @param {string} question Câu hỏi mới của user.
 * @returns {Promise<{answer: string, sources: object[], similarity: number}|null>}
 * similarity: độ giống giữa câu mới và câu hỏi cũ, VD 0.79.
 */
```

## 3. Comment trong code

- Chỉ giải thích **vì sao** hoặc **sự thật không hiển nhiên**. Comment kể lại code là "comment rác" (VD `// các email cách nhau 1 dòng trống` trên `.join("\n\n")`).
- Chỗ "vì sao cần X": nói không có X thì hỏng thế nào. VD "Không xóa manifest thì syncAll tưởng mọi file đã ingest → bỏ qua hết → Qdrant trống."
- Tùy chọn của lệnh, cú pháp lạ (`NX`, `awaitWriteFinish`, `[count] = ...exec()`) giải thích ngay chỗ dùng.
- Giải thích model, hằng số, option thì nêu tên trước, rồi viết "Dùng để ..." và "Không nên dùng để ..., vì ...". Không đặt tên gọi tắt, không tách riêng dòng "Lý do:".
- Thường 1–2 dòng là đủ: làm gì hoặc chọn gì, rồi không làm vậy thì hỏng thế nào.

## 4. Cách viết câu

Ưu tiên theo thứ tự: **dễ hiểu**, rồi câu từ gãy gọn, rồi mới đến ngắn. Bản ngắn hơn mà khó hiểu hơn thì giữ bản dài.

- **Mỗi câu 1 ý, và phải đủ ai làm gì.** Chỉ tách khi câu có 2 ý khác nhau. Giữ các từ nối như "nếu", "thì", "vì", "nhưng".
- **Chọn chữ dễ hiểu thay cho chữ chính xác mà nặng**, trừ khi chữ dễ làm sai nghĩa. Viết "user đã hỏi quá 10 câu trong 1 phút", không viết "vượt giới hạn trong window 60 giây hiện tại".
- **Giữ nguyên thuật ngữ tiếng Anh**, giải thích bằng tiếng Việt: viết "window", không viết "cửa sổ" (user thấy bản dịch "nghe hơi gượng").
- **Khái niệm dùng nhiều lần thì đặt 1 thuật ngữ ngắn**, thường là tiếng Anh. Giải thích 1 lần ở "Từ cần biết", rồi chỗ nào cũng dùng đúng thuật ngữ đó. VD "retrieved chunk", không viết "5 chunk graph đã tìm được và đưa cho responder" (user hỏi "sao không ghi ngắn gọn là retrieved chunk?").
- **Giải thích lệnh trong ngữ cảnh**, không như từ điển. "INCR: tăng số trong key lên 1" bị hỏi "khi nào tăng?". Viết "mỗi request gọi INCR 1 lần" và cho giá trị key sau từng bước.
- **Gọi thẳng tên**, không trỏ ngược bằng "nó", "số đó": user sửa "cộng 1 vào số đó" thành "tăng value trong `rate:fixed:user_42` lên 1".
- **Mỗi bên chỉ có 1 tên trong cả file.** File có 2 LLM (responder, judge) thì không viết "LLM ghi..." cho 1 trong 2, vì người đọc không biết là LLM nào.
- **Ví dụ của 1 thuật ngữ phải chỉ ra phần nào là thuật ngữ đó**, và phần đó nghĩa là gì. User duyệt:
  `citation: số thứ tự chunk mà responder ghi sau mỗi ý.`
  `VD responder ghi "Dùng CronJob để chạy job định kỳ [2]". [2] là citation, nghĩa là ý này lấy từ retrieved chunk thứ 2.`
  Bản bị chê "như cứt": `citation: nguồn LLM ghi sau mỗi ý. VD "... [2]": ý này lấy từ chunk thứ 2` (chữ "nguồn" mơ hồ, không rõ LLM nào, không nói [2] là citation).
- **Ví dụ chỉ giữ chi tiết cần cho ý đang giải thích.** Kết quả chạy thật dùng để giải thích trong chat. Vào comment thì chỉ giữ ý chính, VD "graph gửi 5 chunk cho LLM, nhưng ask() chỉ trả 1 chunk". Khi comment chép cả danh sách 5 file và mô tả nội dung câu trả lời, user hỏi "cần đéo gì để hiểu".
- **Giá trị thật thay cho chỗ trống**: `true_data/cronjobs.docx`, `rate:fixed:user_42`, không viết `<user>`.
- **Ví dụ từng bước** chỉ cho chỗ mà 1 câu giải thích chưa đủ hiểu: `[Hỏi 1, Đáp 1, Hỏi 2, Đáp 2] → lTrim(-4, -1) → [Hỏi 2, Đáp 2, Hỏi 3, Đáp 3]`. Thời gian dùng giờ tròn (10:00:00), không dùng số lẻ.
- **Mỗi ví dụ chỉ kể đầy đủ 1 lần trong file**, ở chỗ cần nó nhất. Chỗ khác nói ý bằng 1 câu đủ hiểu tại chỗ, không kể lại ví dụ và cũng không ghi "xem file X" thay cho lời giải thích.
- **Không ghép điều kiện và kết quả thành 1 câu vòng**, và không giải thích bằng cách loại trừ ("là do X, không phải Y"). User chê "lủng củng":
  Sai: `Responder ghi số chunk nào sau ý đó thì judge xem chunk ấy có ý đó không.` → Đúng: `Judge tách câu trả lời thành từng ý, rồi kiểm tra citation của từng ý.`
  Sai: `Bắt đầu bằng 'Code:' là do code chấm no, không phải judge.` → Đúng: `Nếu code phát hiện lỗi thì reason bắt đầu bằng 'Code:'.`
- Không giải thích điều hiển nhiên (user gọi là "kiểu trẻ con"). Không tự chế cụm từ lạ ("câu mục tiêu" bị gọi "khó hiểu").
- Không nén nguyên nhân vào 1 mệnh đề rối ("Tắt phần suy nghĩ: nó lẫn vào câu trả lời làm Promptfoo đọc sai" bị gọi "lủng củng"). Tách thành câu ngắn, mỗi câu 1 ý.
- Giá trị nào dễ đọc nhầm kiểu thì báo hoặc đổi (VD chuỗi `"true"` trông như boolean → đổi thành `"true_data"`).

## 5. Khi user vừa hiểu một khái niệm trong chat

User hay hỏi từng chỗ trong code, nghe giải thích, rồi bảo "update comment để dễ hiểu". Khi đó:

1. Dùng lại **đúng cách giải thích đã làm user hiểu**: phép so sánh user tự nói ra (VD "manifest như database để kiểm tra file đã ingest chưa") và ví dụ dữ liệu thật đã dùng trong chat.
2. Đặt đúng chỗ:
   - Khái niệm dùng ở nhiều nơi trong file → "Từ cần biết" ở header.
   - Chỉ dùng ở 1 chỗ → comment tại chỗ đó.
3. Sửa **mọi chỗ** trong file đang nói về khái niệm đó, cho cùng một cách hiểu. Đừng chỉ sửa chỗ user vừa chọn.
4. Không đổi logic code. Giữ nguyên định dạng user đã chỉnh (prettier, xuống dòng).

## 6. File hướng dẫn (README, phần setup)

Mỗi bước là lệnh, gặp lỗi thì làm gì, không giải thích nguyên nhân (lý do để trong câu trả lời):

```
2. Tải model embedding: `ollama pull qwen3-embedding:0.6b`
   - Lỗi `max retries exceeded: EOF` (mạng công ty chặn) → tải từ Hugging Face: <lệnh>
```

## 7. Tự rà trước khi xong

- [ ] Đọc lại từng câu vừa viết như người chưa biết code này.
- [ ] Thử bỏ từng câu, từng ví dụ: bỏ đi mà người đọc vẫn hiểu thì bỏ hẳn. Tìm ví dụ bị kể 2 lần trong file.
- [ ] Dò **từng câu một** (không đọc lướt cả đoạn), cả câu cũ còn giữ lại trong file:
  - Câu có từ 2 dấu phẩy hoặc dấu `→` trở lên, hay nối nguyên nhân với hệ quả bằng dấu phẩy → xem câu có 2 ý không, có thì tách. Tách xong mỗi câu vẫn phải đủ ai làm gì.
  - Câu thiếu chủ ngữ, lặp từ ("để… để"), dùng cụm tự chế ("thiếu nửa sau", "gọi an toàn") → viết lại bằng từ thường.
  - Ví dụ trong "Từ cần biết" có chỉ ra phần nào là thuật ngữ không? Bên làm việc (VD "LLM") có bị nhầm với bên khác trong file không?
  - Cụm mô tả dài lặp lại, hoặc từ dịch sang tiếng Việt (VD "câu ứng viên" cho candidate) → thay bằng 1 thuật ngữ ngắn.
  - Tính từ mơ hồ ("an toàn", "nặng", "đúng chỗ") → nói rõ an toàn trước cái gì, nặng thế nào.
  - Mô tả hàm đúng phạm vi: hàm xử lý 1 file thì không viết "mọi file".
  - Mô tả hành vi thư viện (splitter cắt ở đâu, option làm gì) → kiểm tra trong source hoặc docs, đừng viết theo trí nhớ.
- [ ] Câu nào đổi chữ sau lượt đọc này, kể cả sau khi review, thì đọc lại câu đó.
- [ ] Mọi thuật ngữ, tên lệnh trong header đã được giải thích. Từ khó hình dung thì có ví dụ.
- [ ] Không còn "nó", "số đó", chỗ trống kiểu `<user>`.
- [ ] Không có comment kể lại code, không có kết quả chạy, không nhắc khóa học.
- [ ] Các chỗ nói về cùng một khái niệm không nói ngược nhau.
- [ ] Chạy `node --check <file>` và `npx eslint <file>` (file JS) để chắc comment không làm hỏng code. Ngôn ngữ khác thì dùng lệnh build hoặc lint sẵn có của project.

## 8. Báo cáo

Ngắn: sửa những chỗ nào, trích nguyên văn 1–2 comment quan trọng nhất để user xem ngay trong chat. Phát hiện ngoài phạm vi (bug, chỗ nên đổi code) thì nêu trong câu trả lời, không tự sửa.

## 9. Review khi user yêu cầu

Mặc định chỉ tự rà theo mục 7 rồi báo cáo. Không gọi subagent, không gọi ChatGPT: các vòng review đó tốn rất nhiều token.

Chỉ review thêm khi user nói rõ. Review có 2 bậc: mặc định là Claude, bậc tiếp theo là Codex. Không tự lên bậc 2 khi user chưa bảo.

| Bậc | User nói | Làm gì |
|---|---|---|
| 1. Claude (mặc định) | "review", "review comment", "chấm lại", "review kỹ" | Gửi file cho 1 subagent mới. Prompt gồm đường dẫn file, mục 1–4 của skill này. Agent đóng vai người mới đọc code, chấm **ĐẠT / CHƯA ĐẠT** cho header và từng hàm, CHƯA ĐẠT thì trích câu lỗi và viết sẵn câu thay thế. Sửa rồi gửi lại cho chính agent đó (SendMessage). **Tối đa 2 vòng chấm** |
| 2. Codex | Đã review bậc 1 rồi mà user bảo review tiếp ("review lại", "review thêm"), hoặc user nhắc thẳng "Codex", "ChatGPT", "review chéo", "2 bên" | Dùng skill `cross-review` với đối tượng "Comment trong code" |

Agent đề xuất điều sai về kiến thức hoặc không khớp với code thì không theo, ghi lý do vào báo cáo.
