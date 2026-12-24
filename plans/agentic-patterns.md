# PLAN — HỌC VÀ VIẾT DEMO CÁC AGENTIC PATTERN

**Tạo: 15/12/2026** · Trạng thái: chưa bắt đầu. Làm sau khi xong chatbot đa năng (bước 12 của [enterprise-rag-local.md](enterprise-rag-local.md)).

## 0. Cách dùng file này

- Làm lần lượt từng bước. Chạy đủ "Xong khi" rồi cập nhật mục 6, sau đó mới sang bước tiếp theo.
- Ghi **"chốt khi làm"**: chưa quyết, kiểm tra docs và phiên bản thư viện lúc làm rồi mới chọn.

## 1. Mục tiêu

Sau plan này làm được 3 việc:

- Tự dựng Orchestrator-worker và Plan-and-Execute bằng LangGraph.
- Nhìn 1 bài toán thì chọn được pattern, và nói được vì sao không chọn pattern khác.
- Có số đo của chính mình (số lần gọi LLM, token, thời gian) để chứng minh lựa chọn đó.

## 2. Đang có gì, còn thiếu gì

| Pattern | Đã có trong repo | Việc trong plan này |
|---|---|---|
| ReAct | `03-langchain/09-agent-from-scratch/`, `05-udemy-course/03-langgraph-agents/01-react-langgraph-function-calling.js` | Không viết demo mới. Dùng làm mốc so sánh ở bước 1 và 2 |
| Reflection | `05-udemy-course/03-langgraph-agents/02-reflection-agent.js`, `03-reflexion-agent.js`, `06-improving-accuracy/03-reflection.js` (sửa SQL theo lỗi thật của database) | Không viết demo mới, chỉ ôn |
| Orchestrator-worker | Một phần: `03-langchain/15-deep-agents/02-essay-writer-deep-agent.js` (thư viện lo phần điều phối) | **Bước 1**: tự dựng |
| Plan-and-Execute | Chưa có | **Bước 2**: tự dựng |

Note Notion đã có lý thuyết của cả 4 (trang "Agentic Design Patterns", và "AI Agents in LangGraph" mục 9).

## 3. Quyết định đã chốt

| Mục | Quyết định | Lý do |
|---|---|---|
| Vị trí | 2 file mới trong `03-langchain/13-langgraph/`: `10-orchestrator-worker.js`, `11-plan-and-execute.js` | Nối tiếp bài `09-send-map-reduce.js`. Mỗi pattern 1 graph riêng nên không gộp vào file cũ |
| Thứ tự | Orchestrator-worker trước | Hay gặp hơn trong thực tế, và chỉ thêm 1 ý so với bài 09 |
| So với ReAct | Đặt ngay trong từng file: cùng câu hỏi, cùng tool, chạy ReAct trước rồi chạy pattern mới | Thấy ngay pattern mới được gì, mất gì. Không cần file so sánh riêng |
| Chạy độc lập | 2 demo không cần Docker, Qdrant hay code của chatbot | Giống các bài khác trong repo. Phần ghép vào chatbot để ở bước 3 |
| LLM | Groq: `gpt-oss-120b` cho bước chia việc, lập kế hoạch, tổng hợp. `gpt-oss-20b` cho worker và executor | Cách chia model lớn, model nhỏ cũng là 1 phần của bài học. Model cụ thể: chốt khi làm, theo quota còn lại |

## 4. Các bước

### Bước 0 — Ôn lại 2 pattern đã có

Đọc lại code ReAct và Reflection ở mục 2, rồi tự trả lời (không nhìn note):

1. Vòng lặp ReAct dừng khi nào? Cái gì chặn nó lặp mãi?
2. `03-reflection.js` sửa SQL theo lỗi của database, `02-reflection-agent.js` để LLM tự góp ý. Cách nào đáng tin hơn, vì sao?
3. `planner` trong `08-essay-writer.js` và trong `06-enterprise-rag/graph.js` có phải Plan-and-Execute không?
4. `09-send-map-reduce.js` thiếu gì để thành Orchestrator-worker?

**Xong khi:** trả lời được cả 4 câu. Câu nào chưa chắc thì hỏi lại trước khi code.

### Bước 1 — Orchestrator-worker (`10-orchestrator-worker.js`)

**Bài toán:** trả lời câu hỏi so sánh, mỗi phần cần tra cứu riêng.

```txt
START → orchestrator ──Send x N──> worker (N nhánh song song) → synthesizer → END
        LLM tự chia việc           tìm + tóm tắt 1 việc con     gộp thành câu trả lời
```

- **orchestrator**: structured output `{ subtasks: [{ title, searchQuery }] }`, tối đa 4 việc con.
- **worker**: gọi `webSearch` (có sẵn ở `helpers/tool.js`, dùng Wikipedia, không cần API key) bằng `searchQuery`, rồi LLM tóm tắt ngắn. Chỉ thấy việc con của mình, không thấy các worker khác.
- **synthesizer**: chỉ đọc các bản tóm tắt, không đọc kết quả search gốc.

**Khác bài 09:** bài 09 cắt text bằng code, nên số nhánh tùy độ dài text. Ở đây LLM đọc câu hỏi rồi tự nghĩ ra các việc con.

**Câu chạy thử:**

| Câu hỏi | Mong đợi |
|---|---|
| "Compare PostgreSQL, MongoDB and Redis for storing chat messages" | Khoảng 3 việc con, chạy song song |
| "What is Redis?" | 1 việc con. Pattern này không có lợi gì so với ReAct |

**Phải xử lý:**

- 1 worker lỗi thì trả về "không tìm được", không làm hỏng cả graph. Synthesizer phải nói rõ phần nào thiếu dữ liệu.
- Giới hạn số việc con bằng code (`slice`), không chỉ dặn trong prompt hay schema.
- Giới hạn số nhánh chạy cùng lúc bằng `graph.invoke(input, { maxConcurrency })`, vì Groq free giới hạn request mỗi phút.

**Xong khi:**

- [ ] Log cho thấy các worker bắt đầu gần như cùng lúc.
- [ ] 2 câu hỏi ra số việc con khác nhau mà không sửa code.
- [ ] Cố tình cho 1 worker lỗi, graph vẫn trả lời và nói rõ phần thiếu.
- [ ] In bảng so với ReAct cho cả 2 câu: số lần gọi LLM, token, thời gian.

### Bước 2 — Plan-and-Execute (`11-plan-and-execute.js`)

**Bài toán:** lên chuyến công tác trong ngân sách cho trước. Bước sau cần kết quả bước trước: phải biết giá vé mới biết còn bao nhiêu tiền cho khách sạn.

```txt
START → planner → executor ─┬─ xong, còn bước ──> executor (bước tiếp theo)
                     ↑      ├─ bước lỗi ────────> replanner ─┐
                     │      └─ hết bước ────────> responder → END
                     └───────────────────────────────────────┘
```

- **planner** (model lớn): structured output `{ steps: string[] }`.
- **executor** (model nhỏ): làm đúng 1 bước, bằng 1 agent ReAct có tool. Nhận bước hiện tại và kết quả các bước trước.
- **replanner** (model lớn): đọc mục tiêu, các bước đã xong và lỗi vừa gặp, rồi viết lại **các bước còn lại**.
- **responder**: viết câu trả lời cuối.
- Tool giả, dữ liệu là object viết sẵn trong file: `search_flights`, `search_hotels`, `book_trip`. Kết quả tool cố định nên chạy lại vẫn gặp đúng tình huống cần xem.

**Chọn khi nào gọi replanner:** bản này chỉ gọi khi có bước lỗi, nên ít lần gọi model lớn. Cách khác là gọi sau mỗi bước: sửa kế hoạch kịp thời hơn, nhưng mất lợi thế tiết kiệm so với ReAct.

**Câu chạy thử:**

| Yêu cầu | Dữ liệu giả | Mong đợi |
|---|---|---|
| Công tác Đà Nẵng 2 ngày, tối đa 5 triệu | Còn vé, còn phòng | Chạy thẳng hết kế hoạch, 0 lần gọi replanner |
| Công tác Nha Trang 2 ngày, tối đa 5 triệu | Khách sạn trong ngân sách hết phòng ngày đã chọn, ngày khác còn | Replanner đổi ngày, rồi làm tiếp |
| Công tác Phú Quốc 2 ngày, tối đa 1 triệu | Không có cách nào đủ tiền | Dừng sau `MAX_REPLANS`, nói rõ lý do, không đặt gì |

**Phải xử lý:**

- Bước lỗi hay không do **code** xác định từ kết quả tool (VD `{ ok: false, reason }`), không hỏi LLM "đã xong chưa". LLM có thể báo xong dù tool lỗi.
- `MAX_REPLANS = 2` và giới hạn tổng số bước, để graph không lặp mãi.
- `book_trip` tự kiểm tra ngân sách bằng code, và không đặt 2 lần khi chạy lại.
- Cách lấy kết quả tool từ executor ra state: chốt khi làm.

**Xong khi:**

- [ ] 3 câu trên cho đúng kết quả mong đợi.
- [ ] Log in kế hoạch ban đầu và kế hoạch sau khi sửa, nhìn ra ngay chỗ thay đổi.
- [ ] In bảng so với ReAct: số lần gọi model lớn, model nhỏ, token, thời gian.
- [ ] Trả lời được từ số đo: ở bài này Plan-and-Execute có đáng dùng hơn ReAct không?

### Bước 3 — Ghép vào chatbot đa năng (chỉ giữ nếu số đo tốt hơn)

Thêm vào `07-ai-security-bootcamp/07-ai-assistant/`:

- **Orchestrator-worker thành 1 tool**: `tools/research.js`, tên `deep_research`. Trước khi viết mới, xem `06-enterprise-rag/research-graph.js` (bước 14 của [enterprise-rag-local.md](enterprise-rag-local.md)) dùng lại được phần nào. Agent chính chỉ gọi khi câu hỏi cần nhiều nguồn, câu thường vẫn dùng `search_docs`. Worker có `search_docs` và `web_search`.
- **Plan-and-Execute không ghép nguyên bản**. Dùng `todoListMiddleware` (tool `write_todos`), cách nhẹ hơn để agent lập và theo dõi kế hoạch.

**Bảo mật:** worker chỉ có tool đọc, không có tool email. Trang web có thể chứa prompt injection, nên kết quả worker trả về cũng là dữ liệu không tin được.

**Đo:** chuẩn bị 5 câu phức tạp (cần từ 2 nguồn trở lên) và 5 câu đơn giản. Chạy agent trước và sau khi thêm.

**Xong khi:**

- [ ] 5 câu đơn giản không gọi `deep_research`.
- [ ] Có bảng điểm câu trả lời, số lần gọi LLM, token, thời gian của 2 bản.
- [ ] Ra quyết định giữ hay bỏ từng phần, ghi lý do vào mục 6. Không tốt hơn rõ rệt thì bỏ.

### Bước 4 — Chốt kiến thức

- Cập nhật Notion, chỉ thêm điều chưa có: số đo thật, lỗi gặp khi chạy, cách chọn lúc gọi replanner. Đặt ở "AI Agents in LangGraph" mục 9.
- Cập nhật dòng `13-langgraph` trong `README.md`.
- Tự trả lời như khi phỏng vấn, dẫn số đo của mình:
  1. Khi nào dùng Orchestrator-worker, khi nào chỉ cần 1 agent?
  2. Plan-and-Execute tiết kiệm hơn ReAct trong trường hợp nào, và khi nào thì không?
  3. Parallelization khác Orchestrator-worker ở đâu?
  4. Làm sao để hệ thống nhiều agent không lặp mãi và không tốn tiền ngoài kiểm soát?

## 5. Rủi ro đã biết

| Rủi ro | Cách xử lý |
|---|---|
| Groq free: khoảng 100 request/ngày cho mỗi model, 10 request/phút với `gpt-oss-120b` (theo key đang dùng, 15/12/2026) | Chạy từng câu một, có `maxConcurrency`. Viết và thử tool giả trước khi gọi LLM. Kiểm tra lại quota lúc làm |
| Groq có thể không cho dùng tool cùng lúc với structured output | Tách riêng: executor chỉ gọi tool, planner và replanner chỉ trả structured output |
| Wikipedia không có đủ thông tin để so sánh sâu | Đủ cho mục đích học luồng. Cần hơn thì đổi sang Tavily (đã có key) |
| Kết quả LLM khác nhau mỗi lần chạy, so 1 lần dễ kết luận sai | Chạy mỗi câu 3 lần rồi lấy giá trị giữa. Hết quota thì chia ra nhiều ngày |

## 6. Tiến độ

| Bước | Trạng thái | Ghi chú / số đo |
|---|---|---|
| 0. Ôn ReAct, Reflection | ⬜ | |
| 1. Orchestrator-worker | ⬜ | |
| 2. Plan-and-Execute | ⬜ | |
| 3. Ghép vào chatbot | ⬜ | |
| 4. Chốt kiến thức | ⬜ | |

## 7. Tài liệu tham khảo

- LangGraph: Workflows and agents (có ví dụ Orchestrator-worker với `Send`): https://docs.langchain.com/oss/javascript/langgraph/workflows-agents
- LangChain: Subagents: https://docs.langchain.com/oss/javascript/langchain/multi-agent/subagents
- LangGraph: Fault tolerance (`retryPolicy`): https://docs.langchain.com/oss/javascript/langgraph/fault-tolerance
- Anthropic: Building effective agents: https://www.anthropic.com/engineering/building-effective-agents
- Docs LangChain hiện không có trang riêng cho Plan-and-Execute (tìm ngày 15/12/2026), nên bước 2 tự thiết kế theo mục 4.
