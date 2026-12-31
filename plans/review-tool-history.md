# Việc còn lại: review code và comment các bài có tool

**File này để làm gì:** ghi lại phần Claude và Codex chưa kiểm xong, để phiên sau làm tiếp mà không phải tìm lại từ đầu.
**Khi nào mở:** khi muốn chạy tiếp đợt review này.
**Trong file có:** việc còn lại, những điểm cố ý không sửa, cách test, danh sách file đã đổi.

Lưu ngày 2026-12-31. Phần đã sửa nằm trong commit becbe5a.

## Prompt để chạy tiếp

Chỉ cần gõ: `Đọc plans/review-tool-history.md rồi làm theo mục "Prompt để chạy tiếp"`

> Làm hết mục "Việc còn lại" trong file này, dùng /cross-review với Codex.
>
> - Cả Claude và Codex đều đọc hết từng file, cả code cũ, không chỉ đọc diff. Hai bên review độc lập trước, rồi mới so kết quả.
> - Tìm lỗi bằng cách chạy thử: LLM trả rỗng, gọi nhiều tool cùng lúc, sai tham số, lỗi giữa chừng, user nhập sai.
> - Lỗi nào kiểm chứng được là thật thì sửa luôn, ở file nào cũng được. Tìm xem file khác có bị giống vậy không rồi sửa cùng.
> - Bảng "Cố ý không sửa": Codex phản biện lại từng điểm. Điểm nào 2 bên không thống nhất thì đưa user quyết.
> - Comment: dễ hiểu là trước hết, câu gãy gọn, không lủng củng. Theo mẫu comment của `KEEP_QUESTIONS`.
> - Sửa xong thì chạy lại test và các bài liên quan, rồi cho Codex đọc lại các file vừa sửa. Lặp tới khi Codex không còn lỗi quan trọng, tối đa 3 vòng.
> - Cuối cùng báo ngắn gọn: đã sửa gì, đã kiểm gì, còn gì chưa kiểm. Không commit khi user chưa bảo.

## Việc còn lại

1. **Codex chưa trả kết quả vòng đọc hết file cho 10 file này** (hết hạn mức giữa chừng):
   - `01-sdk-basics/gemini/03-chat-bot-with-tool.js`
   - `_shared/tool-history.js`
   - `03-langchain/13-langgraph/helpers/`: `tool.js`, `agent.js`, `agent-with-memory.js`, `agent-with-interrupt.js`
   - `03-langchain/09-agent-from-scratch/`: `03-native-tool-calling-manual-messages.js`, `04-native-tool-calling-prompt-template.js`
   - `03-langchain/11-tool-routing/`: `03-wikipedia-tool.js`, `07-cli-chatbot.js`
2. **Codex chưa kiểm lại 21 chỗ sửa ở vòng 2** trong 14 bài: `11-tool-routing/06b` và `13-langgraph/` 01a, 01b, 02a, 02b, 03a, 03b, 04a, 04b, 06a, 06b, 07a, 07b, 08.
3. **Comment mới của các file trên chưa được Codex chấm lại.** Mẫu user đã duyệt là comment của `KEEP_QUESTIONS`: 1 câu ngắn, rồi mỗi trường hợp 1 dòng.
4. **4 file chỉ đổi `.content` thành `.text` ở chỗ in câu trả lời, chưa chạy lại và chưa ai review:** `14-email-assistant/` 02, 04 và `15-deep-agents/` 01, 02.
5. **Chưa chạy lại bằng Gemini thật sau lần sửa cuối:** 01a, 02a, 02b, 03a, 04b, 06a, 06b, 07b, `09-agent-from-scratch/04`, `11-tool-routing/07`.
6. **App enterprise-rag: phần viết tiếp báo cáo đang dở**, commit `fcbae2f`. Trong `07-ai-security-bootcamp/06-enterprise-rag/`: `research-checkpoint.js`, `research-graph.js`, `research-worker.js`, `server.js`, `evals/research-eval.js` và 2 file test.
   - Test đã qua hết ngày 31/12/2026: `research-graph.test.js` 38/38, `research-worker.test.js` 27/27. Chưa chạy với LLM thật.
   - Chạy lần lượt từng file test, không chạy cùng lúc. Đặt giới hạn thời gian ít nhất 5 phút, vì hết giờ thì server của test bị tắt và test báo `fetch failed` dù code không lỗi.

## Cố ý không sửa

Codex có nêu, Claude không đồng ý. Codex cần phản biện lại, chưa phải kết luận chung.

| Mã | Codex nêu | Vì sao không sửa |
|---|---|---|
| A2 | `main()` không có `.catch` | Node 18 mặc định đã thoát với exit code 1 |
| A11 | 04a, 04b không đóng `readline` khi lỗi | Chương trình thoát ngay sau lỗi nên `readline` đóng theo |
| A12 | 04a, 04b đóng stdin lúc chờ duyệt thì exit code 0 | User đóng stdin là muốn thoát, và không có tool nào chạy |
| A18 | 07a, 07b branch 4 dùng 1 kết quả giả cho mọi tool call | Bài cố ý làm vậy, comment đã ghi rõ |
| A19 | 07a, 07b branch 4 vẫn chạy tool thật nếu Model gọi thêm | Bài cố ý làm vậy, comment đã ghi rõ |

## Cách làm khi chạy tiếp

- Codex phải đọc **hết từng file**, cả code cũ, không chỉ đọc diff. 8 vòng đầu chỉ kiểm phần vừa đổi nên bỏ sót lỗi.
- User cho phép sửa luôn lỗi đã kiểm chứng, ở bất kỳ file nào. Không commit khi user chưa bảo.
- Prompt, script test và kết quả Codex các vòng trước nằm ở `~/.claude/cross-review-sessions/tool-history/`:
  - `round2-helpers-prompt.md`: prompt cho 10 file ở việc 1, dùng lại được ngay.
  - `round3-lessons-prompt.md`: prompt cho 14 bài ở việc 2.
  - `codex-round2-lessons.md`: 26 lỗi code (A1–A26) và 21 góp ý comment (B1–B21).
  - `test8.js`: `node test8.js` phải in 5 dòng PASS.
  - `lesson.js`: chạy bài thật với model giả. Chạy từ gốc repo, VD `node <đường dẫn>/lesson.js 03-langchain/13-langgraph/06a-modify-state-manual-graph.js loop`. Kịch bản: `empty`, `loop`, `mix`, `one`, `essay` (chỉ cho bài 08).
- Codex phải chặn `dotenv` và API thật trước khi chạy thử. Vòng trước có 1 lần `.env` có thể đã bị đọc.
- Chạy bài bằng Gemini thật thì chạy ít bài cùng lúc, vì Wikipedia chặn khi gọi dồn (lỗi 429).

## File đã đổi trong đợt này

- Việc 1: 10 file. Việc 2: 14 file. Việc 4: 4 file. Tổng 28 file.
- Việc 6 là phần thêm vào sau, nằm ở commit riêng.
