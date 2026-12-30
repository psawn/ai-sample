# Các dạng agentic AI: repo đã có gì, còn thiếu gì

## File này để làm gì

Agentic AI là chương trình dùng LLM để làm một việc qua nhiều bước, không chỉ hỏi 1 câu rồi trả lời. Có nhiều cách sắp xếp các bước đó. File này gọi mỗi cách là 1 dạng (pattern).

File có 2 phần:

- **[Phần 1](#phần-1-các-dạng): 14 dạng thường gặp.** Mỗi dạng có giải thích, luồng chạy, và cho biết repo đã có code chưa, nằm ở file nào.
- **[Phần 2](#phần-2-plan-cho-các-bài-còn-thiếu): 6 plan.** Gồm 5 plan cho các bài còn thiếu, và 1 plan ghép các dạng vào chatbot. Viết đủ chi tiết để AI đọc rồi code theo.

**Khi nào mở file này:** khi muốn ôn lại một dạng, hoặc khi bắt đầu code một bài còn thiếu.

**Tiến độ:** chưa code bài nào trong Phần 2. Theo thứ tự đã chốt, Phần 2 làm sau chatbot đa năng (bước 12 trong [enterprise-rag-local.md](enterprise-rag-local.md)). 5 bài này không cần code của chatbot, nên muốn làm sớm hơn cũng được.

## Bảng tổng hợp

✅ đã có. 🟡 có một phần. ❌ chưa có.

| # | Dạng | Tóm tắt | Trong repo |
|---|---|---|---|
| | **Nhóm A: code sắp sẵn các bước** | | |
| 1 | [Prompt chaining](#1-prompt-chaining) | Kết quả bước trước là đầu vào của bước sau | ✅ |
| 2 | [Routing](#2-routing) | Phân loại yêu cầu, rồi chuyển tới nơi xử lý phù hợp | ✅ |
| 3 | [Parallelization](#3-parallelization) | Làm nhiều việc cùng lúc, rồi gộp lại | ✅ |
| 4 | [Orchestrator-worker](#4-orchestrator-worker) | LLM chia việc, nhiều worker cùng làm | 🟡 [Plan 1](#plan-1-orchestrator-worker) |
| 5 | [Reflection](#5-reflection) | Làm xong thì góp ý và sửa lại | ✅ |
| 6 | [Reflexion](#6-reflexion) | Ghi ra chỗ thiếu, tra cứu thêm, rồi viết lại | ✅ |
| 7 | [Agentic RAG](#7-agentic-rag) | Kiểm tra tài liệu và câu trả lời, chưa đạt thì tìm thêm hoặc viết lại | ✅ |
| | **Nhóm B: LLM tự chọn bước tiếp theo** | | |
| 8 | [ReAct](#8-react) | Gọi tool, đọc kết quả, rồi nghĩ bước tiếp | ✅ |
| 9 | [Code agent](#9-code-agent) | LLM viết code, tool chạy code đó | ✅ |
| 10 | [Plan-and-Execute](#10-plan-and-execute) | Lập kế hoạch trước, rồi làm từng bước | ❌ [Plan 2](#plan-2-plan-and-execute) |
| 11 | [Skills](#11-skills) | Cần hướng dẫn nào mới đọc hướng dẫn đó | ❌ [Plan 5](#plan-5-skills) |
| | **Nhóm C: nhiều agent** | | |
| 12 | [Supervisor](#12-supervisor) | 1 agent chính giao việc cho các agent con | ✅ bằng thư viện. Bản tự viết: [Plan 3](#plan-3-supervisor) |
| 13 | [Handoffs](#13-handoffs) | Agent này chuyển hẳn cuộc chat cho agent khác | ❌ [Plan 4](#plan-4-handoffs) |
| 14 | [Deep agent](#14-deep-agent) | Agent chính dùng danh sách việc, file và agent con để xử lý công việc dài | ✅ |

**Một app có thể dùng nhiều dạng cùng lúc.** VD Supervisor là 1 agent ReAct, và có thể gọi 2 agent con song song.

**Nên chọn dạng đơn giản nhất làm được việc.** Thêm agent hay thêm vòng lặp thì chậm hơn, tốn token hơn và khó tìm lỗi hơn.

**Muốn biết bài toán của mình hợp dạng nào:** xem bảng [Cách chọn dạng phù hợp](#cách-chọn-dạng-phù-hợp).

**Muốn thấy các dạng khác nhau ở đâu:** xem [Case study: trợ lý cho shop tai nghe](#case-study-trợ-lý-cho-shop-tai-nghe).

---

# Phần 1: Các dạng

## Nhóm A: code sắp sẵn các bước

Code quy định có những bước nào và khi nào chuyển bước. LLM làm phần việc của từng bước. Có chỗ LLM được chọn nhánh, nhưng chỉ trong các nhánh code đã viết sẵn. Nhóm này dễ đoán và dễ tìm lỗi nhất.

### 1. Prompt chaining

Chia việc lớn thành nhiều bước nhỏ. Kết quả bước trước là đầu vào của bước sau.

```txt
"Queen Size Sheet Set" ─> LLM đặt tên công ty ─> LLM viết mô tả công ty ─> mô tả
```

- **Dùng khi:** biết trước các bước, và lần nào cũng làm theo thứ tự đó.
- **✅ Đã có:** `03-langchain/02-chains/02b-simple-sequential-chain-lcel.js` (ví dụ trong hình) và `03b-sequential-chain-lcel.js`.

### 2. Routing

LLM phân loại yêu cầu. Code dựa vào kết quả đó để chọn nơi xử lý.

```txt
                    ┌─ respond ─> agent soạn email trả lời
email ─> phân loại ─┼─ notify ──> in log rồi dừng (app thật thì báo cho user)
                    └─ ignore ──> bỏ qua
```

- **Dùng khi:** có vài loại yêu cầu rõ ràng, mỗi loại cần prompt hoặc tool riêng.
- **✅ Đã có:**
  - `03-langchain/14-email-assistant/03-full-email-agent.js`: ví dụ trong hình.
  - `03-langchain/02-chains/04b-router-chain-lcel.js`: chuyển câu hỏi theo môn học.

### 3. Parallelization

Nhiều nhánh chạy cùng lúc, rồi gộp kết quả.

```txt
                ┌─> tóm tắt phần 1 ─┐
tài liệu ─> cắt ┼─> tóm tắt phần 2 ─┼─> gộp ─> bản tóm tắt chung
                └─> tóm tắt phần 3 ─┘
```

- **Dùng khi:** các phần không cần kết quả của nhau.
- **✅ Đã có cả 3 kiểu:**

| Kiểu | Cách làm | File |
|---|---|---|
| Nhánh có sẵn | Các nhánh được viết sẵn trong code | `05-udemy-course/03-langgraph-agents/06-parallel-branches.js`, `07-conditional-parallel-branches.js` |
| Map-reduce | Code cắt dữ liệu thành N phần, mỗi phần 1 nhánh | `03-langchain/13-langgraph/09-send-map-reduce.js` (ví dụ trong hình) |
| Bỏ phiếu | Hỏi 1 câu nhiều lần, lấy câu trả lời xuất hiện nhiều nhất | `06-improving-accuracy/extra-self-consistency.js` |

### 4. Orchestrator-worker

Code viết sẵn 3 bước: chia việc, chạy các worker cùng lúc, rồi gộp kết quả.

- **Orchestrator** là LLM đọc yêu cầu và tự quyết định chia thành những việc nào.
- **Worker** làm 1 việc. Các worker chạy cùng lúc, mỗi worker có 1 lần gọi LLM riêng.
- **Synthesizer** là LLM đọc kết quả của mọi worker và viết câu trả lời chung.

```txt
"So sánh PostgreSQL, MongoDB và Redis để lưu tin nhắn chat"

                          ┌─> worker 1: PostgreSQL ─┐
câu hỏi ─> orchestrator ──┼─> worker 2: MongoDB ────┼─> synthesizer ─> câu trả lời
                          └─> worker 3: Redis ──────┘
```

- **Dùng khi:** yêu cầu có nhiều phần tách rời nhau, và không biết trước là những phần nào.
- **Không nên dùng khi:** câu hỏi đơn giản, vì vẫn tốn thêm lần gọi LLM để chia việc và gộp lại.
- **🟡 Có một phần:** `07-ai-security-bootcamp/06-enterprise-rag/research-graph.js`. LLM chia chủ đề thành 2 tới 4 câu hỏi, rồi code tìm tài liệu cho các câu hỏi đó cùng lúc.
- **Còn thiếu:** bản mà mỗi worker có LLM riêng. Ở bài trên, worker chỉ tìm tài liệu, rồi 1 LLM đọc chung mọi kết quả. Xem [Plan 1](#plan-1-orchestrator-worker).

### 5. Reflection

Làm ra một bản, nhận góp ý, rồi sửa lại. Lặp vài vòng thì dừng. Dạng này còn có tên Evaluator-optimizer.

```txt
yêu cầu ─> viết ─> đủ số vòng? ─ rồi ─> kết quả
            ↑           │
            │         chưa
            │           ↓
            └─ sửa ── góp ý
```

Góp ý có thể lấy từ 2 nguồn:

1. **LLM nhận xét.** Dễ làm, nhưng LLM có thể khen cả bản sai.
2. **Kết quả chạy thật**, VD lỗi do database trả về khi chạy SQL. Đáng tin hơn.

- **Dùng khi:** có tiêu chí rõ ràng để nhận ra lỗi và biết cần sửa gì.
- **✅ Đã có:**
  - `05-udemy-course/03-langgraph-agents/02-reflection-agent.js`: LLM tự góp ý cho tweet.
  - `06-improving-accuracy/03-reflection.js`: sửa SQL theo lỗi thật của database.
  - `03-langchain/13-langgraph/08-essay-writer.js`: viết bài luận, chấm, tìm thêm tư liệu, rồi sửa.

### 6. Reflexion

LLM viết câu trả lời, rồi tự ghi ra câu trả lời đó còn thiếu gì. Lần viết sau, LLM đọc lại ghi chú này để sửa.

Trong bài của repo, LLM còn ghi thêm từ khóa cần tìm. Code tìm các từ khóa đó trên web, để LLM có thêm thông tin và trích dẫn khi viết lại.

```txt
câu hỏi ─> viết nháp, ghi chỗ thiếu ─> tìm web ─> viết lại, ghi chỗ thiếu ─> đủ số vòng? ─ rồi ─> câu trả lời
                                          ↑                                      │
                                          └──────────────── chưa ────────────────┘
```

- **Dùng khi:** câu trả lời cần thông tin thật mà LLM có thể không biết.
- **✅ Đã có:** `05-udemy-course/03-langgraph-agents/03-reflexion-agent.js`. Số vòng do code quyết định.

### 7. Agentic RAG

RAG ở dạng này có thêm bước kiểm tra. LLM kiểm tra tài liệu tìm được và câu trả lời. Chưa đạt thì chương trình tìm thêm trên web, hoặc cho LLM viết lại câu trả lời.

Tên gọi: LangChain gọi dạng này là **Hybrid RAG**. Còn ở **Agentic RAG**, LLM tự quyết định khi nào gọi tool tìm kiếm, và tìm bằng câu nào.

```txt
câu hỏi ─> chọn nguồn
             ├─ kho tài liệu ─> tìm ─> chấm từng đoạn
             │                           ├─ đoạn nào cũng liên quan ─> viết câu trả lời
             │                           └─ có đoạn lạc đề ─> tìm web ─> viết câu trả lời
             └─ ngoài kho ─> tìm web ─> viết câu trả lời

viết câu trả lời ─> chấm
                     ├─ có ý không nằm trong tài liệu ─> viết lại ─> chấm lại
                     ├─ chưa trả lời đúng câu hỏi ─> tìm web ─> viết lại ─> chấm lại
                     └─ đạt ─> xong
```

- **Dùng khi:** RAG đang có hay trả lời sai vì tìm nhầm tài liệu.
- **✅ Đã có:** `05-udemy-course/04-agentic-rag/`. Luồng nằm ở `graph/graph.js`.

## Nhóm B: LLM tự chọn bước tiếp theo

Lúc viết code, chưa biết LLM sẽ chọn bước nào và lặp bao nhiêu lần. Vì vậy dạng nào trong nhóm này cũng cần giới hạn số vòng.

### 8. ReAct

Mỗi vòng, LLM chọn: gọi 1 hoặc nhiều tool, hoặc trả lời luôn. Có kết quả tool thì LLM đọc rồi chọn tiếp. Đây là agent cơ bản nhất. Hàm `createAgent` của LangChain chạy theo dạng này.

```txt
câu hỏi ─> LLM ─ không cần tool nữa ─> câu trả lời
            ↑ │
    kết quả │ │ gọi tool
            │ ↓
           tool
```

- **Dùng khi:** không biết trước cần gọi tool nào, mấy lần.
- **✅ Đã có:**
  - `03-langchain/09-agent-from-scratch/`: tự viết vòng lặp.
  - `03-langchain/13-langgraph/01a-components-manual-graph.js`: tự dựng bằng LangGraph.
  - `03-langchain/13-langgraph/01b-components-create-agent.js`: dùng `createAgent`.

### 9. Code agent

LLM viết code để giải bài toán, tool chạy code đó rồi trả kết quả. Code lỗi thì LLM đọc lỗi và sửa. Dạng này còn có tên CodeAct.

```txt
"Sắp xếp danh sách này" ─> LLM viết code ─> tool chạy code ─ được ─> câu trả lời
                               ↑                 │
                               └─── lỗi ─────────┘
```

- **Dùng khi:** việc mà LLM tính nhẩm hay sai, VD sắp xếp, đếm, tính nhiều bước.
- **Phải cẩn thận:** code do LLM viết phải chạy ở môi trường tách riêng (sandbox). 2 bài trong repo dùng `node:vm`, đủ để học nhưng không an toàn để chạy thật.
- **✅ Đã có:** `03-langchain/12-agents/02b-code-agent-tool-calling.js`, và bản cũ `02a-code-agent-legacy.js`.

### 10. Plan-and-Execute

Planner lập kế hoạch từ đầu, executor làm từng bước. Nếu có bước lỗi, hoặc làm hết các bước mà chưa xong việc, thì replanner sửa kế hoạch.

Planner và replanner thường dùng model lớn. Executor dùng model nhỏ cho rẻ.

```txt
"Đặt chuyến công tác Đà Nẵng 2 ngày, tối đa 5 triệu"

yêu cầu ─> planner ─> executor làm từng bước ─ xong ─> responder ─> câu trả lời
                        ↑         │
         các bước mới   │         │ bước bị lỗi (VD hết phòng), hoặc hết bước mà chưa xong
                        │         ↓
                        └──── replanner
```

- **Dùng khi:** việc có nhiều bước, và đoán được khá đúng các bước từ đầu.
- **Không nên dùng khi:** kết quả mỗi bước dễ làm thay đổi các bước còn lại, vì sẽ phải sửa kế hoạch liên tục.
- **❌ Chưa có.** Xem [Plan 2](#plan-2-plan-and-execute). `08-essay-writer.js` và app `06-enterprise-rag` có bước tên `planner`, nhưng không phải dạng này, vì các bước sau `planner` do code sắp sẵn.

### 11. Skills

Agent có nhiều hướng dẫn dài, mỗi hướng dẫn là 1 file (skill). Prompt chỉ ghi tên và mô tả ngắn của từng skill. Cần skill nào thì agent gọi tool để đọc nội dung skill đó.

```txt
"Mua 10 ngày rồi, hàng không lỗi, có trả được không?"

câu hỏi ─> agent ─ đủ thông tin ─> "Không, vì đã quá 7 ngày"
            ↑ │
   nội dung │ │ load_skill("refund")
  của skill │ ↓
            ├─ refund           <── chỉ đọc skill này
            ├─ complaint-email
            └─ loyalty-points
```

- **Dùng khi:** có nhiều hướng dẫn dài, nhưng mỗi câu hỏi chỉ cần 1 hoặc 2 cái.
- **Không nên dùng khi:** chỉ có vài hướng dẫn ngắn. Ghi thẳng vào prompt thì đơn giản hơn và bớt 1 lần gọi LLM.
- **❌ Chưa có bài code.** Xem [Plan 5](#plan-5-skills). Thư mục `claude-skills/` có 3 skill, nhưng là để Claude Code đọc. Repo chưa có agent tự viết biết chọn và đọc skill.

## Nhóm C: nhiều agent

Chỉ tách thành nhiều agent khi 1 agent không làm tốt. VD agent có quá nhiều tool nên hay chọn sai, hoặc prompt quá dài vì phải lo nhiều mảng việc.

### 12. Supervisor

1 agent chính nói chuyện với user. Mỗi agent con là 1 tool của agent chính. Agent chính quyết định gọi agent con nào, đọc kết quả, rồi tự viết câu trả lời. Dạng này còn có tên Subagents hoặc Agent-as-tool.

```txt
user hỏi ─> agent chính ─ đủ thông tin ─> trả lời user
              ↑   │
      kết quả │   │ giao việc
              │   ↓
              ├─ order_agent    (tool về đơn hàng)
              └─ product_agent  (tool về sản phẩm)
```

- **Dùng khi:** có quá nhiều tool hoặc nhiều mảng việc, 1 agent không lo nổi.
- **Ưu điểm:** mỗi agent con chỉ thấy việc của mình, nên prompt ngắn và ít tool.
- **Nhược điểm:** tốn thêm lần gọi LLM, vì mọi kết quả đều quay về agent chính.
- **✅ Đã có bằng thư viện:** `03-langchain/15-deep-agents/02-essay-writer-deep-agent.js`. Agent chính giao việc cho `researcher` và `critic` qua tool `task` có sẵn của `deepagents`.
- **Còn thiếu:** bản tự viết bằng `createAgent`, để thấy cách biến 1 agent thành tool. Xem [Plan 3](#plan-3-supervisor).

### 13. Handoffs

Không có agent chính. Agent đang chat chuyển hẳn cuộc chat cho agent khác. Từ đó agent mới trả lời thẳng cho user.

```txt
user hỏi ─> order_agent ─ đúng việc của mình ─> trả lời user
                │
                │ không đúng việc: chuyển cả cuộc chat
                ↓
            product_agent ─> trả lời user, và nhận luôn các câu sau
```

VD 1 cuộc chat 3 lượt:

```txt
Lượt 1: "Đơn DH-1001 tới đâu rồi?"     ─> order_agent trả lời
Lượt 2: "Còn tai nghe nào sẵn hàng?"   ─> order_agent ─ chuyển ─> product_agent trả lời
Lượt 3: "Loại rẻ nhất giá bao nhiêu?"  ─> product_agent trả lời luôn
```

- **Dùng khi:** cuộc chat dài, đi qua từng mảng việc. VD hỏi đơn hàng xong mới chuyển sang mua thêm.
- **Không nên dùng khi:** hầu hết câu hỏi đều cần nhiều mảng. Mỗi lúc chỉ có 1 agent làm, nên các agent phải chuyển cuộc chat qua lại nhiều lần.
- **❌ Chưa có.** Xem [Plan 4](#plan-4-handoffs).

### 14. Deep agent

1 agent chính xử lý công việc dài, qua nhiều bước. Agent này có 3 thứ hỗ trợ:

- **Danh sách việc cần làm:** để không quên bước.
- **Nơi lưu file:** cất kết quả trung gian vào file, để prompt không quá dài.
- **Agent con:** nhận bớt việc từ agent chính.

```txt
yêu cầu ─> agent chính ─ lặp ─┬─ ghi, cập nhật danh sách việc
              │               ├─ giao việc cho agent con
              │               └─ đọc, ghi file (/plan.md, /draft.md)
              │
              └─ xong mọi việc ─> kết quả
```

- **Dùng khi:** việc dài, nhiều bước và nhiều tài liệu, VD nghiên cứu rồi viết bài.
- **Không nên dùng khi:** cần kiểm soát chặt từng bước, vì quy trình chỉ được dặn trong prompt.
- **✅ Đã có:** `03-langchain/15-deep-agents/01-quickstart.js` và `02-essay-writer-deep-agent.js`.

## Case study: trợ lý cho shop tai nghe

Phần này đem 8 dạng ra giải cùng một bài toán, để thấy dạng nào hợp, dạng nào không, và vì sao.

**Bài toán:** làm trợ lý cho shop tai nghe. Khách có thể hỏi về đơn hàng, về sản phẩm, hoặc cả hai. Lần này khách hỏi: "Có tai nghe nào rẻ hơn cái trong đơn DH-1001 không?"

**Dữ liệu giả sử:** đơn DH-1001 là Sony WH-CH520, giá 990.000. Shop còn JBL Tune 520BT giá 890.000, nên câu trả lời đúng là JBL.

**Điểm khó:** có 2 việc phải làm theo thứ tự. Xem đơn để biết giá cũ, rồi mới tìm được cái rẻ hơn.

| Mức phù hợp | Dạng | Lý do |
|---|---|---|
| **Phù hợp nhất** | ReAct (8) | 1 agent tự chọn tool theo từng câu hỏi |
| **Giải được, nhưng chưa tối ưu** | Prompt chaining (1) | Chỉ trả lời được đúng loại câu hỏi này |
| | Plan-and-Execute (10) | Tốn thêm lần gọi LLM để lập kế hoạch cho 2 bước |
| | Supervisor (12) | Dùng 3 agent cho việc mà 1 agent làm được |
| | Handoffs (13) | Dùng 2 agent cho việc mà 1 agent làm được |
| **Không phù hợp** | Routing (2) | Chỉ chọn 1 nơi xử lý, câu này cần cả 2 |
| | Parallelization (3) | 2 việc chạy cùng lúc, nên chưa biết giá cũ |
| | Orchestrator-worker (4) | Worker tìm tai nghe chạy cùng lúc với worker xem đơn, nên chưa biết giá cũ |

6 dạng còn lại không có ở đây vì giải quyết loại bài toán khác, VD sửa bài viết hay kiểm tra tài liệu. Bảng [Cách chọn dạng phù hợp](#cách-chọn-dạng-phù-hợp) có đủ 14 dạng.

Trong các hình dưới đây, số (1), (2), (3) là thứ tự chạy.

### Phù hợp nhất

**ReAct (dạng 8).** 1 agent cầm cả 2 tool. Với câu này, agent xem giá trong đơn rồi mới tìm tai nghe rẻ hơn, tổng cộng gọi LLM 3 lần. Với câu hỏi khác, agent tự chọn cần gọi tool nào và theo thứ tự nào.

```txt
câu hỏi ─> agent ─ (3) đủ thông tin ─> agent trả lời khách
            ↑ │
    kết quả │ │ gọi tool
            │ ↓
            ├─ (1) get_order       ─> 990.000
            └─ (2) search_products ─> JBL 890.000
```

### Giải được, nhưng chưa tối ưu

**Prompt chaining (dạng 1).** Code viết sẵn 4 bước, vừa khớp với câu hỏi này nên trả lời được.

```txt
câu hỏi ─> lấy mã đơn ─> xem đơn ─> tìm cái rẻ hơn ─> viết câu trả lời
            (DH-1001)    (990.000)   (JBL 890.000)
```

Chưa tối ưu vì câu hỏi nào cũng phải đi qua đủ 4 bước đó, trong khi khách hỏi nhiều kiểu khác nhau:

- "Đơn DH-1001 tới đâu rồi?": chỉ cần xem đơn, nhưng code vẫn chạy thêm bước tìm tai nghe rẻ hơn.
- "Còn tai nghe nào sẵn hàng?": câu hỏi không có mã đơn, nên hỏng ngay ở bước đầu.

Muốn trả lời được cả 2 câu này thì phải viết thêm code cho từng kiểu câu hỏi. ReAct không cần, vì agent tự chọn tool.

**Plan-and-Execute (dạng 10).** LLM lập kế hoạch trước, rồi làm từng bước. Chưa tối ưu vì việc chỉ có 2 bước, không cần kế hoạch cũng làm được. Cách này gọi LLM 4 lần, ReAct chỉ 3 lần.

```txt
câu hỏi ─> planner ─ kế hoạch 2 bước ─> executor ─ làm xong ─> responder ─> câu trả lời
                                           │
                                           ├─ (1) xem giá trong đơn ─> 990.000
                                           └─ (2) tìm cái rẻ hơn    ─> JBL 890.000
```

**Supervisor (dạng 12).** Agent chính hỏi từng agent con, rồi tự trả lời khách. Chưa tối ưu vì mỗi agent con cũng phải gọi LLM riêng. Cách này gọi LLM 7 lần, ReAct chỉ 3 lần. Chỉ nên dùng khi shop có nhiều tool tới mức 1 agent hay chọn sai.

```txt
câu hỏi ─> agent chính ─ (3) đủ thông tin ─> agent chính trả lời khách
              ↑   │
      kết quả │   │ giao việc
              │   ↓
              ├─ (1) order_agent   ─> 990.000
              └─ (2) product_agent ─> JBL 890.000
```

**Handoffs (dạng 13).** `order_agent` xem đơn xong thì chuyển cả cuộc chat đi. `product_agent` đọc được giá cũ trong cuộc chat, rồi tự trả lời khách. Chưa tối ưu vì tốn thêm 1 lần gọi LLM chỉ để chuyển cuộc chat. Nên dùng khi khách còn hỏi tiếp nhiều câu về sản phẩm, vì các câu đó vào thẳng `product_agent`.

```txt
câu hỏi ─> order_agent (1) xem đơn ─> 990.000
               │
               │ (2) chuyển cả cuộc chat
               ↓
           product_agent (3) tìm cái rẻ hơn ─> JBL 890.000 ─> product_agent trả lời khách
               ↑
               │
           câu tiếp theo của khách
```

### Không phù hợp

**Routing (dạng 2).** LLM chỉ chọn 1 nơi xử lý, mà mỗi nơi chỉ có tool của mình.

```txt
                      ┌─ đơn hàng ─> xem được giá cũ, nhưng không tìm được tai nghe khác
câu hỏi ─> phân loại ─┤
                      └─ sản phẩm ─> tìm được tai nghe, nhưng không biết giá cũ
```

**Parallelization (dạng 3).** Code viết sẵn 2 nhánh chạy cùng lúc. Lúc nhánh 2 chạy thì nhánh 1 chưa có giá cũ.

```txt
          ┌─> nhánh 1: xem đơn ───────────────────────┐
câu hỏi ──┤                                           ├─> gộp
          └─> nhánh 2: tìm cái rẻ hơn (hơn giá nào?) ─┘
```

**Orchestrator-worker (dạng 4).** LLM đọc câu hỏi rồi tự chia thành 2 việc. 2 worker chạy cùng lúc, nên worker tìm tai nghe chưa biết giá cũ.

```txt
                           ┌─> worker 1: xem đơn ───────────────────────┐
câu hỏi ─> LLM chia việc ──┤                                            ├─> gộp
                           └─> worker 2: tìm cái rẻ hơn (hơn giá nào?) ─┘
```

## Cách chọn dạng phù hợp

Tìm dòng có cột "Chọn khi" giống bài toán của mình nhất. Dạng không hợp với shop tai nghe vẫn là lựa chọn tốt cho bài toán khác.

| # | Dạng | Ai quyết định các bước | Chọn khi | Ví dụ |
|---|---|---|---|---|
| 1 | Prompt chaining | Code viết sẵn | Lần nào cũng làm theo đúng 1 thứ tự | Viết mô tả sản phẩm, rồi dịch sang tiếng Anh |
| 2 | Routing | LLM phân loại, code chọn nhánh tương ứng | Mỗi câu hỏi chỉ thuộc 1 loại | "Đơn DH-1001 tới đâu rồi?" chỉ cần phần đơn hàng |
| 3 | Parallelization | Code viết sẵn | Chia được thành nhiều phần độc lập, và biết trước cách chia | Tóm tắt 10 chương sách cùng lúc, rồi gộp lại |
| 4 | Orchestrator-worker | LLM chia việc 1 lần lúc đầu | Chia được thành nhiều phần độc lập, nhưng chưa biết trước là những phần nào | "So sánh PostgreSQL, MongoDB và Redis" |
| 5 | Reflection | Code viết sẵn vòng lặp: viết, góp ý, sửa | Có tiêu chí rõ ràng để nhận ra lỗi và biết cần sửa gì | Viết câu SQL, chạy thử, rồi sửa theo lỗi database trả về |
| 6 | Reflexion | Code viết sẵn vòng lặp, LLM chọn từ khóa cần tìm thêm | Câu trả lời cần thông tin thật mà LLM có thể không biết | Viết bài về một chủ đề mới, có trích dẫn nguồn |
| 7 | Agentic RAG | Code viết sẵn các nhánh, LLM chấm điểm để chọn nhánh | RAG hay trả lời sai vì tìm nhầm tài liệu | Hỏi đáp trên tài liệu công ty, tài liệu không có thì tìm web |
| 8 | ReAct | LLM quyết định sau mỗi kết quả | Không biết trước cần gọi tool nào, mấy lần | Trợ lý của shop trả lời câu hỏi về đơn hàng, sản phẩm, hoặc cả hai |
| 9 | Code agent | LLM quyết định sau mỗi lần chạy code | Việc mà LLM tính nhẩm hay sai | Tính doanh thu từng tháng từ 500 đơn hàng |
| 10 | Plan-and-Execute | LLM lập kế hoạch từ đầu, chỉ sửa khi có bước lỗi hoặc hết bước mà chưa xong | Nhiều bước, và đoán trước được các bước | "Đặt chuyến công tác Đà Nẵng 2 ngày, tối đa 5 triệu" |
| 11 | Skills | LLM quyết định cần đọc hướng dẫn nào | Có nhiều hướng dẫn dài, mỗi câu hỏi chỉ cần 1 hoặc 2 cái | Trợ lý cho nhân viên shop, có hướng dẫn riêng về đổi trả, khiếu nại, tích điểm |
| 12 | Supervisor | Agent chính quyết định sau mỗi kết quả | Giống ReAct, nhưng có quá nhiều tool cho 1 agent | Trợ lý của shop lo cả đơn hàng, sản phẩm, đổi trả và hóa đơn, mỗi mảng có nhiều tool |
| 13 | Handoffs | Agent đang giữ cuộc chat quyết định | Cuộc chat dài, xong mảng này mới sang mảng khác | Khách hỏi xong đơn hàng, rồi hỏi nhiều câu để chọn mua tai nghe mới |
| 14 | Deep agent | Agent chính tự lập danh sách việc, và cập nhật trong lúc làm | Việc dài, nhiều bước và nhiều tài liệu | Nghiên cứu một chủ đề, rồi viết thành bài dài |

**Tên gọi không thống nhất:** có tài liệu gọi Supervisor là "orchestrator". Vì vậy hãy nhìn luồng chạy để nhận ra dạng.

## Kỹ thuật dùng kèm

Các kỹ thuật này không phải dạng agent, nhưng dạng nào ở trên cũng dùng kèm được. Repo đã có cả 5:

| Kỹ thuật | Để làm gì | File |
|---|---|---|
| Human-in-the-loop | Dừng lại chờ người duyệt trước khi làm việc quan trọng | `03-langchain/13-langgraph/04a-human-approval-manual-graph.js`, `04b-human-approval-create-agent.js` |
| Memory | Nhớ thông tin giữa các lần chat | `03-langchain/14-email-assistant/04-semantic-memory-agent.js` tới `06-procedural-memory-agent.js` |
| Guardrails | Chặn câu hỏi hoặc câu trả lời không an toàn | `07-ai-security-bootcamp/02-guardrails/` |
| Dual LLM | LLM đọc nội dung lạ thì không được cầm tool | `07-ai-security-bootcamp/05-red-teaming/apps/email-agents.js` |
| MCP | Cách chung để agent dùng tool của chương trình khác | `05-udemy-course/05-mcp/` |

## Dạng chưa có và chưa định làm

Cả 2 dạng này gọi LLM rất nhiều lần, không hợp quota miễn phí:

- **Tree of Thoughts:** LLM thử nhiều hướng giải, rồi đi tiếp theo hướng tốt nhất.
- **Multi-agent debate:** nhiều agent đưa ra câu trả lời, phản biện nhau, rồi 1 agent chốt.

---

# Phần 2: Plan cho các bài còn thiếu

## Thứ tự làm và tiến độ

Các file dưới đây **chưa có, sẽ tạo** trong `03-langchain/13-langgraph/`, tiếp sau bài `09-send-map-reduce.js`.

| Plan | File sẽ tạo | Dạng | Tiến độ |
|---|---|---|---|
| 1 | `10-orchestrator-worker.js` | Orchestrator-worker | Chưa làm |
| 2 | `11-plan-and-execute.js` | Plan-and-Execute | Chưa làm |
| 3 | `12-supervisor.js`, `helpers/shop-tools.js` | Supervisor | Chưa làm |
| 4 | `13-handoffs.js` | Handoffs. Dùng lại `shop-tools.js` của Plan 3 | Chưa làm |
| 5 | `14-skills.js`, 3 file trong `helpers/skills/` | Skills | Chưa làm |
| 6 | Sửa code chatbot | Ghép vào chatbot đa năng | Chờ có chatbot |

Mỗi lần chỉ làm 1 plan. Xong hết phần "Xong khi" thì mới sang plan sau.

**Từ dùng trong các plan:**

- **graph**: chương trình chia thành các bước, viết bằng LangGraph. Mỗi bước là 1 **node**.
- **state**: dữ liệu chung mà các node cùng đọc và ghi.
- **reducer**: hàm gộp dữ liệu khi có thêm giá trị mới cho cùng 1 field của state. VD nối mảng.
- **Send**: cách LangGraph chạy 1 node nhiều lần cùng lúc, mỗi lần 1 đầu vào riêng.
- **thread_id**: mã của 1 cuộc chat. Graph có checkpointer (nơi lưu state) mà gọi với cùng `thread_id` thì cuộc chat được nối tiếp.
- **bản để so**: bản làm cùng việc bằng cách khác, để thấy dạng mới lợi hay thiệt.

## Quy tắc chung cho AI khi code

**Trước khi code:**

- Đọc `09-send-map-reduce.js` để theo đúng cách viết của các bài trong thư mục.
- Đọc skill `code-comments` trước khi viết comment. Comment bằng tiếng Việt, prompt bằng tiếng Anh. Bài về shop (Plan 3, 4, 5) dặn thêm trong prompt là trả lời bằng tiếng Việt.

**Cách viết:**

- Mỗi bài 1 file chạy được bằng `node`, không cần Docker. Đầu file là header: mục đích, sơ đồ, luồng chạy `main()`.
- Viết phẳng: model, tool, prompt, node và graph khai báo ngay trong file. Không tạo hàm factory hay class.
- Hai dòng code đầu là `require("../../_shared/polyfill")` và `require("dotenv").config()`. Thiếu polyfill thì LangGraph báo `crypto is not defined` trên Node 18.
- Log in rõ node nào chạy, đầu vào và kết quả của node đó.

**Model:** gọi Groq bằng `ChatOpenAI`, giống `03-langchain/03-memory/07-redis-memory.js`.

- Trong các plan, "model lớn" là `openai/gpt-oss-120b`, "model nhỏ" là `openai/gpt-oss-20b`. Mỗi plan ghi phần nào dùng model nào.
- Cần JSON thì dùng `withStructuredOutput(schema, { name, method: "jsonSchema" })`.
- Cần ép LLM gọi tool thì dùng `bindTools(tools, { tool_choice: "required" })`.
- Không dùng 2 cách trên trong cùng 1 lần gọi.

**Bản để so:** mỗi bài có 1 bản để so, chạy bằng tham số `--baseline`.

| Plan | So với |
|---|---|
| 1, 2, 3 | 1 agent `createAgent` cầm trực tiếp mọi tool |
| 4 | Supervisor của Plan 3 |
| 5 | 1 agent nhận cả 3 hướng dẫn trong system prompt |

**Cách đo:**

- Ghi cho từng model: số lần gọi, token đầu vào, token đầu ra. Ghi thêm tổng thời gian, và câu trả lời có đúng không.
- Đếm bằng `callbacks` truyền vào khi tạo từng model, mỗi model 1 bộ đếm. Cách này đếm được cả lần gọi nằm trong agent con:
  - `handleChatModelStart`: cộng 1 lần gọi.
  - `handleLLMEnd(output)`: cộng token, lấy ở `output.generations[0][0].message.usage_metadata`.
  - `handleLLMError`: cộng 1 lần lỗi.
- Với mỗi bản, chạy từng câu hỏi 3 lần rồi lấy số đứng giữa. VD 4, 5, 9 thì lấy 5.
- Riêng Plan 4 thì chạy cả cuộc chat 3 lần. Mỗi lần dùng 1 `thread_id` mới, chung cho cả 3 lượt.
- Trước mỗi lần chạy, đặt bộ đếm và dữ liệu giả về ban đầu.
- Lần nào phải chờ vì Groq báo 429 thì chạy bù lần khác.
- Chỉ so token và thời gian khi cả 2 bản đều trả lời đúng.
- Ghi bảng kết quả và 1 dòng kết luận vào cuối header của file.

**Quota Groq miễn phí** (đo ngày 15/12/2026): khoảng 100 lượt mỗi ngày cho mỗi model, và 10 lượt mỗi phút với `gpt-oss-120b`. Chạy thử tool và graph bằng `fakeModel` của `langchain` trước, rồi mới gọi LLM thật. Hết quota thì để hôm sau đo tiếp.

**Làm xong mỗi bài:** cập nhật bảng tiến độ ở trên, đổi ký hiệu ở [bảng tổng hợp](#bảng-tổng-hợp), và cập nhật dòng `13-langgraph` trong `README.md`. Không tự commit.

**Các phần đã chạy thử được** (ngày 29/12/2026, langchain 1.5.18, langgraph 1.5.1):

- Dùng `gpt-oss-20b` trên Groq để thử trả JSON theo schema, ép gọi tool, và chạy `createAgent`.
- Dùng model giả để thử `Send` kèm `maxConcurrency`, và đoạn code chuyển agent ở Plan 4.

## Plan 1: Orchestrator-worker

**File sẽ tạo:** `10-orchestrator-worker.js`.

**Bài toán:** trả lời câu hỏi cần tìm nhiều thứ. LLM tự chia câu hỏi, các worker tìm Wikipedia cùng lúc.

```txt
START ─> orchestrator ─ Send x N ─> worker (N lần cùng lúc) ─> synthesizer ─> END
```

**State:** `question`, `subtasks`, `results`, `answer`. `results` cần reducer nối mảng, vì nhiều worker cùng ghi vào.

**Từng phần:**

| Node | Model | Việc |
|---|---|---|
| `orchestrator` | lớn, trả JSON | Chia câu hỏi thành `{ subtasks: [{ title, searchQuery }] }` |
| `worker` | nhỏ | Tìm Wikipedia, rồi tóm tắt. Trả `{ index, title, ok, summary, reason }` |
| `synthesizer` | lớn | Đọc mọi `results`, viết câu trả lời. Nói rõ việc nào thiếu thông tin |

- Prompt của orchestrator: câu hỏi nhắc tới bao nhiêu thứ thì tạo bấy nhiêu việc, mỗi thứ 1 việc, không tạo việc "so sánh" riêng. `searchQuery` viết bằng tiếng Anh, vì tool tìm trên Wikipedia tiếng Anh.
- Worker tìm bằng `await webSearch.invoke(searchQuery)`, import từ `helpers/tool.js`. Truyền thẳng 1 chuỗi.
- `index` đánh từ 1.

**Phải xử lý:**

- LLM chia quá nhiều việc: code chỉ lấy 4 việc đầu (`slice(0, 4)`), không chỉ dặn trong prompt.
- LLM không chia được việc nào: code tạo 1 việc từ chính câu hỏi.
- `webSearch` không báo lỗi bằng `throw`, mà trả về 1 chuỗi. Bị lỗi thì chuỗi bắt đầu bằng `Wikipedia search failed`. Không thấy gì thì chuỗi là `No good Wikipedia Search Result was found`. Worker gặp 1 trong 2 chuỗi này thì trả `ok: false` và không gọi LLM. Nếu vẫn gọi, LLM sẽ tự bịa phần tóm tắt.
- LLM của 1 worker lỗi: bắt lỗi trong worker và trả `ok: false`, để các worker khác vẫn chạy tiếp.
- Tránh gọi Groq quá nhiều cùng lúc: `graph.invoke(input, { maxConcurrency: 4 })`.

**Chạy thử:**

| Chạy | Kết quả mong đợi |
|---|---|
| "Compare PostgreSQL, MongoDB and Redis for storing chat messages" | 3 worker. Cả 3 bắt đầu trước khi worker đầu tiên xong |
| "What is Redis?" | 1 worker. Không lợi hơn 1 agent thường |
| `--fail-worker=2` | Không gọi orchestrator, dùng 3 việc viết sẵn: PostgreSQL, MongoDB, Redis. Worker 2 luôn lỗi. Câu trả lời nói rõ thiếu MongoDB |

**Xong khi:**

- [ ] 3 lần chạy thử ra đúng kết quả mong đợi.
- [ ] Log có danh sách việc mà orchestrator chia, giờ bắt đầu và kết thúc của từng worker.
- [ ] Header có bảng so với 1 agent thường cho 2 câu đầu, và 1 dòng kết luận khi nào nên dùng.

## Plan 2: Plan-and-Execute

**File sẽ tạo:** `11-plan-and-execute.js`.

**Bài toán:** đặt chuyến công tác 2 ngày 1 đêm trong ngân sách. Tool và dữ liệu là giả, viết ngay trong file, nên lần nào chạy cũng gặp đúng tình huống cần xem.

```txt
START ─> planner ─> executor ─> code xét kết quả

replanner ─┬─ có cách khác ─> executor
           └─ hết cách ─────> responder ─> END
```

Sau mỗi bước, code xét **lần lượt từ trên xuống**, đúng dòng nào thì dừng ở dòng đó:

| Thứ tự | Điều kiện | Đi tới |
|---|---|---|
| 1 | Đã có `bookingId` | `responder` |
| 2 | Đã làm đủ `MAX_STEPS` bước | `responder`, ghi `stopReason` |
| 3 | Bước vừa rồi lỗi, hoặc hết bước. Còn lượt sửa | `replanner` |
| 4 | Bước vừa rồi lỗi, hoặc hết bước. Hết lượt sửa | `responder`, ghi `stopReason` |
| 5 | Còn lại | `executor` làm bước tiếp theo |

**State:** `request`, `trip`, `budget`, `steps` (các bước còn lại), `results` (các bước đã làm, reducer nối mảng), `replans`, `bookingId`, `stopReason`, `answer`. `trip` là yêu cầu của khách, viết sẵn trong code: `{ city, date, allowDateChange }`.

**Từng phần:**

| Node | Model | Việc |
|---|---|---|
| `planner` | lớn, trả JSON | Viết kế hoạch `{ steps: string[] }`. Mỗi bước dùng đúng 1 tool, bước cuối là đặt chuyến đi |
| `executor` | nhỏ, ép gọi tool | Làm bước đầu tiên trong `steps` |
| `replanner` | lớn, trả JSON | Đọc `results`, trả `{ canContinue, reason, steps }`. `steps` thay cho toàn bộ các bước chưa làm |
| `responder` | nhỏ | Viết câu trả lời từ `results`, `bookingId` và `stopReason` |

**Executor làm 1 bước như sau:**

1. Gửi cho LLM bước cần làm và các `results` trước đó. LLM chọn tool và điền tham số.
2. Code kiểm tra: đúng 1 lần gọi tool, tên tool có trong danh sách, tham số đúng schema. Sai thì `output` là `{ ok: false, reason: "invalid_tool_call" }`.
3. Code gọi hàm của tool, truyền tham số do LLM điền, cùng `trip` và `budget` lấy từ state.
4. Thêm `{ step, tool, args, output }` vào `results`. Chạy được thì bỏ bước này khỏi `steps`.

**Tool giả:** ngày viết dạng `YYYY-MM-DD`, tiền tính bằng đồng.

| Tool | LLM điền | Khi được | Khi lỗi |
|---|---|---|---|
| `search_flights` | `city`, `date` | `{ ok: true, flightId, city, date, price }` | `no_flight` |
| `search_hotels` | `city`, `date` | `{ ok: true, hotelId, city, date, price }` | `no_room`, kèm `availableDates` |
| `book_trip` | `flightId`, `hotelId` | `{ ok: true, bookingId, total }` | `invalid_id`, `city_mismatch`, `date_mismatch`, `over_budget` kèm `total` |

Khi lỗi, tool trả `{ ok: false, reason: "no_room", ... }`.

`book_trip` kiểm tra vé và phòng khớp nhau, và khớp cả với `trip`: đúng thành phố khách yêu cầu, đúng ngày khách yêu cầu. Chỉ được khác ngày khi `allowDateChange` là `true`. Không kiểm tra với `trip` thì LLM có thể đặt nhầm Phú Quốc cho khách đi Đà Nẵng.

**Dữ liệu giả.** Giá vé là khứ hồi, giá phòng là 1 đêm. Code bỏ dấu tên thành phố trước khi so, vì LLM có thể truyền "Đà Nẵng" hoặc "Da Nang":

| Thành phố | Ngày | Vé | Phòng |
|---|---|---|---|
| Da Nang | 2027-03-10 | `FL-DN-10`: 2.000.000 | `HT-DN-10`: 800.000 |
| Nha Trang | 2027-03-10 | `FL-NT-10`: 2.200.000 | Hết phòng |
| Nha Trang | 2027-03-12 | `FL-NT-12`: 2.300.000 | `HT-NT-12`: 900.000 |
| Phu Quoc | 2027-03-10 | `FL-PQ-10`: 2.500.000 | `HT-PQ-10`: 1.000.000 |

**Chạy thử:**

| Yêu cầu | `budget` | Kết quả mong đợi |
|---|---|---|
| Đà Nẵng, ngày 10/03/2027 | 5.000.000 | Đặt được, tổng 2.800.000. Không gọi replanner |
| Nha Trang, ngày 10/03/2027, đổi ngày được | 5.000.000 | Replanner đổi sang 12/03 và tìm lại vé. Tổng 3.200.000 |
| Phú Quốc, ngày 10/03/2027, không đổi ngày | 1.000.000 | Dừng, nói rõ cần 3.500.000. Không đặt gì |

**Phải xử lý:**

- Bước có lỗi hay không thì code xem `output.ok`. Không hỏi LLM "đã xong chưa", vì LLM có thể báo xong dù tool lỗi.
- Chỉ nói "đã đặt" khi có `bookingId`. Planner có thể quên bước đặt, nên hết bước mà chưa có `bookingId` thì gọi replanner.
- Chỉ gọi replanner theo bảng trên. Gọi sau mỗi bước thì lại tốn nhiều lần gọi model lớn như ReAct.
- Sửa kế hoạch tối đa 2 lần (`MAX_REPLANS = 2`), làm tối đa 10 bước (`MAX_STEPS = 10`). Quá giới hạn thì ghi `stopReason` rồi sang responder.
- `budget` viết sẵn trong code cho từng yêu cầu. LLM không được điền số này, vì có thể điền sai. Prompt của planner và replanner vẫn ghi `budget` để LLM biết.
- `book_trip` chạy lại với cùng vé và phòng thì trả lại `bookingId` cũ, không đặt lần 2.

**Xong khi:**

- [ ] 3 yêu cầu cho đúng kết quả mong đợi.
- [ ] Log in kế hoạch trước và sau khi sửa.
- [ ] Gọi `book_trip` 2 lần với cùng dữ liệu chỉ có 1 lần đặt.
- [ ] Header có bảng so với 1 agent thường dùng model lớn, và 1 dòng kết luận: ở bài này dạng này có đáng dùng hơn không.

## Plan 3: Supervisor

**File sẽ tạo:** `12-supervisor.js` và `helpers/shop-tools.js` (tool và dữ liệu giả, Plan 4 dùng lại).

**Bài toán:** trợ lý của shop bán tai nghe. Agent chính nói chuyện với khách, 2 agent con lo đơn hàng và sản phẩm.

```txt
khách hỏi ─> supervisor ─ đủ thông tin ─> trả lời khách
              ↑    │
      kết quả │    │ giao việc
              │    ↓
              ├─ ask_order_agent({ task })   ─> order_agent   ─> get_order
              └─ ask_product_agent({ task }) ─> product_agent ─> search_products
```

**`helpers/shop-tools.js`** có 2 tool và dữ liệu giả:

`get_order({ orderId })`:

| Mã đơn | Sản phẩm | Tình trạng |
|---|---|---|
| `DH-1001` | Sony WH-CH520 | Đang giao, dự kiến tới 20/03/2027 |
| `DH-1002` | JBL Tune 520BT | Đã giao |

Mã khác thì trả `{ ok: false, reason: "not_found" }`.

`search_products({ keyword, maxPrice })`, `maxPrice` không bắt buộc:

| Sản phẩm | Loại | Giá | Còn |
|---|---|---|---|
| Sony WH-CH520 | tai nghe | 990.000 | 0 |
| JBL Tune 520BT | tai nghe | 890.000 | 12 |
| Soundcore Q20i | tai nghe | 1.190.000 | 5 |

- Tìm `keyword` trong tên và loại, không phân biệt chữ hoa chữ thường. Chỉ tìm trong tên thì từ "tai nghe" không ra gì.
- Chỉ trả sản phẩm còn hàng, có giá không quá `maxPrice`, xếp từ rẻ tới đắt.

**Từng phần:**

- `order_agent`: `createAgent`, model nhỏ, chỉ có `get_order`.
- `product_agent`: `createAgent`, model nhỏ, chỉ có `search_products`.
- `supervisor`: `createAgent`, model lớn, chỉ có 2 tool `ask_order_agent`, `ask_product_agent`. Mỗi tool này gọi 1 agent con:

```js
const askOrderAgent = tool(
  async ({ task }) => {
    try {
      const result = await orderAgent.invoke({
        messages: [{ role: "user", content: task }],
      });
      return result.messages.at(-1).content;
    } catch (error) {
      return `order_agent failed: ${error.message}`;
    }
  },
  {
    name: "ask_order_agent",
    description: "Ask the order agent about one order. Include the order id in the task.",
    schema: z.object({ task: z.string() }),
  },
);
```

**Phải xử lý:**

- Agent con không thấy cuộc chat, và mỗi lần gọi là 1 cuộc chat mới. Vì vậy prompt của supervisor phải dặn: ghi đủ thông tin vào `task`, VD mã đơn hàng.
- Supervisor chỉ nhận message cuối của agent con. Vì vậy prompt của agent con phải dặn: ghi hết thông tin tìm được vào câu trả lời cuối.
- Agent con lỗi: tool trả `order_agent failed: ...` như trên, để supervisor báo cho khách.
- Chặn lặp mãi: cả 3 agent dùng `modelCallLimitMiddleware({ runLimit: 5, exitBehavior: "error" })`. Không dùng `"end"`, vì `"end"` trả thông báo hết lượt như 1 câu trả lời bình thường. Với supervisor, `main()` bắt lỗi rồi in câu xin lỗi khách.

**Chạy thử:**

| Câu hỏi | Kết quả mong đợi |
|---|---|
| "Đơn DH-1001 tới đâu rồi?" | Chỉ gọi `order_agent`. Trả lời đang giao, dự kiến 20/03/2027 |
| "Đơn DH-1001 tới đâu rồi, và shop còn tai nghe nào dưới 1 triệu?" | Gọi cả 2 agent con, cùng lúc hoặc lần lượt đều được. Gợi ý JBL Tune 520BT, không gợi ý Sony vì hết hàng |
| "Đơn DH-9999 tới đâu rồi?" | Nói không tìm thấy đơn, không bịa |

**Xong khi:**

- [ ] 3 câu cho đúng kết quả mong đợi.
- [ ] Log cho thấy `task` mà supervisor gửi, và câu trả lời của từng agent con.
- [ ] Header có bảng so với 1 agent thường dùng model lớn. Shop chỉ có 2 tool nên agent thường có thể tốt hơn. Nếu đúng vậy thì ghi thẳng ra.

## Plan 4: Handoffs

**File sẽ tạo:** `13-handoffs.js`. Làm sau Plan 3, vì dùng lại `helpers/shop-tools.js`.

**Bài toán:** cùng shop như Plan 3, nhưng không có supervisor. 2 agent chuyển cuộc chat cho nhau.

```txt
START ─> xem activeAgent ─┬─ "order_agent" ───> order_agent
                          └─ "product_agent" ─> product_agent

order_agent   ─┬─ trả lời khách ─> END
               └─ gọi transfer_to_product_agent ─> product_agent

product_agent ─┬─ trả lời khách ─> END
               └─ gọi transfer_to_order_agent ─> order_agent
```

**State:**

- `activeAgent`: tên agent đang giữ cuộc chat. Chưa có thì là `order_agent`.
- `messages`: lịch sử chat. Khai báo bằng `...MessagesAnnotation.spec`. Reducer có sẵn này gộp message theo id, nên agent trả cả lịch sử cũ thì message cũng không bị lặp. Không tự viết reducer nối mảng.

Graph compile với `checkpointer: new MemorySaver()`. Mỗi lượt chat chỉ truyền message mới của khách, với cùng `thread_id`.

**Từng phần:**

- `order_agent`: model nhỏ, có `get_order` và `transfer_to_product_agent`.
- `product_agent`: model nhỏ, có `search_products` và `transfer_to_order_agent`.
- Mỗi agent là 1 node của graph cha: `(state) => orderAgent.invoke({ messages: state.messages })`.
- Khi thêm node, dùng `ends` để khai báo các node mà node này chuyển tới được: `.addNode("order_agent", callOrderAgent, { ends: ["product_agent"] })`.
- Tool chuyển agent trả về `Command`, bảo graph cha chạy sang node kia:

```js
const transferToProductAgent = tool(
  async (_, runtime) => {
    // Lấy message mà LLM dùng để gọi tool này, và chỉ giữ lại đúng lần gọi này.
    const last = runtime.state.messages.at(-1);
    const handoffCall = new AIMessage({
      id: last.id,
      content: last.content,
      tool_calls: last.tool_calls.filter((call) => call.id === runtime.toolCallId),
    });
    return new Command({
      goto: "product_agent",
      graph: Command.PARENT,
      update: {
        activeAgent: "product_agent",
        messages: [
          handoffCall,
          new ToolMessage({ content: "Transferred to product_agent", tool_call_id: runtime.toolCallId }),
        ],
      },
    });
  },
  {
    name: "transfer_to_product_agent",
    description: "Transfer the conversation to the product agent.",
    schema: z.object({}),
  },
);
```

**Phải xử lý:**

- Lịch sử chat phải có đủ cặp: message gọi tool, và `ToolMessage` trả lời cho lần gọi đó. Thiếu 1 trong 2 thì LLM API báo lỗi. Đoạn code trên gửi đủ cả cặp.
- LLM có thể gọi tool chuyển agent cùng lúc với tool khác. Đoạn code trên chỉ giữ lần gọi chuyển agent, nên cặp vẫn đủ.
- 2 agent chuyển qua chuyển lại mãi: gọi graph với `recursionLimit: 10`, bắt lỗi `GraphRecursionError` và in câu xin lỗi khách. Prompt cũng dặn chỉ chuyển khi câu hỏi không thuộc việc của mình.

**Chạy thử 1 cuộc chat, cùng `thread_id`:**

| Lượt | Khách hỏi | Kết quả mong đợi |
|---|---|---|
| 1 | "Đơn DH-1001 tới đâu rồi?" | `order_agent` trả lời |
| 2 | "Shop còn tai nghe nào sẵn hàng?" | `order_agent` chuyển, `product_agent` trả lời JBL và Soundcore |
| 3 | "Loại rẻ nhất giá bao nhiêu?" | `product_agent` trả lời luôn 890.000. `order_agent` không chạy |

Sau đó hỏi 1 câu cần cả 2 mảng, ở `thread_id` mới: "Đơn DH-1001 tới đâu rồi, và shop còn tai nghe nào dưới 1 triệu?". Ghi lại có trả lời đủ 2 ý không. Đây là điểm yếu của dạng này.

**Bản để so:** supervisor của Plan 3 với đúng 3 lượt chat trên. Cần thêm `MemorySaver` và `thread_id` cho supervisor.

**Xong khi:**

- [ ] 3 lượt chat cho đúng kết quả, log ghi `activeAgent` sau mỗi lượt.
- [ ] Sau 3 lượt, lịch sử có đúng 3 message của khách, và mỗi lần gọi tool có đúng 1 `ToolMessage`.
- [ ] Dùng model giả cho 2 agent chuyển qua lại mãi, chương trình tự dừng.
- [ ] Header có bảng so với Supervisor theo từng lượt chat, và 1 dòng kết luận khi nào chọn dạng nào.

## Plan 5: Skills

**File sẽ tạo:** `14-skills.js` và 3 file `refund.md`, `complaint-email.md`, `loyalty-points.md` trong `helpers/skills/`.

**Bài toán:** trợ lý cho nhân viên shop, có 3 hướng dẫn dài. Mỗi câu hỏi chỉ cần 1 hoặc 2 hướng dẫn.

```txt
câu hỏi ─> agent ─ đủ thông tin ─> câu trả lời
            ↑  │
   nội dung │  │ load_skill({ skillName: "refund" })
            │  ↓
         refund.md
```

**3 file skill:** nội dung tự viết, mỗi file khoảng 600 tới 1000 chữ. Ngắn quá thì không thấy khác biệt về token. Mỗi file phải có đúng quy định dưới đây, và không thêm ngoại lệ nào làm thay đổi các con số:

| File | Quy định phải có |
|---|---|
| `refund.md` | Hàng không lỗi được trả trong 7 ngày. Hàng lỗi được trả trong 30 ngày |
| `complaint-email.md` | Email xin lỗi phải có mã đơn và mã giảm giá `XINLOI50` |
| `loyalty-points.md` | Giao trễ thì cộng 200 điểm |

**Từng phần:**

- **Prompt:** chỉ có tên và 1 câu mô tả cho từng skill.
- **`load_skill({ skillName })`:** đọc file rồi trả về nội dung. `skillName` dùng `z.enum(["refund", "complaint-email", "loyalty-points"])`, để LLM không đọc được file khác.
- **agent:** `createAgent` với model lớn và tool `load_skill`, có `modelCallLimitMiddleware` như Plan 3.

**Chạy thử:**

| Câu hỏi | Kết quả mong đợi |
|---|---|
| "Xin chào" | Không đọc skill nào |
| "Khách mua 10 ngày rồi, hàng không lỗi, có trả được không?" | Chỉ đọc `refund`. Không được, vì quá 7 ngày |
| "Khách mua 10 ngày rồi, hàng bị lỗi, có trả được không?" | Chỉ đọc `refund`. Được, vì chưa quá 30 ngày |
| "Khách mua 31 ngày rồi, hàng bị lỗi, có trả được không?" | Chỉ đọc `refund`. Không được, vì quá 30 ngày |
| "Viết email xin lỗi vì giao trễ đơn DH-1001, và báo khách được cộng bao nhiêu điểm" | Đọc `complaint-email` và `loyalty-points`. Email có `DH-1001`, `XINLOI50` và 200 điểm |

**Xong khi:**

- [ ] 5 câu cho đúng kết quả mong đợi.
- [ ] Log ghi skill nào được đọc.
- [ ] Header có bảng so 2 bản: số lần gọi LLM và token đầu vào của từng câu. Dạng này tốn thêm lần gọi LLM để đọc skill, nên câu cần nhiều skill có thể không lợi.

## Plan 6: Ghép vào chatbot đa năng

Chatbot là `07-ai-security-bootcamp/07-ai-assistant/`, chưa có, sẽ làm ở bước 12 của [enterprise-rag-local.md](enterprise-rag-local.md). Chỉ giữ dạng nào làm câu trả lời tốt hơn rõ rệt, đủ bù cho thời gian và token tốn thêm.

- **Orchestrator-worker** thành 1 tool tên `deep_research`, trong file `tools/research.js`. Chatbot chỉ gọi tool này khi câu hỏi cần nhiều nguồn. Trước khi viết, xem dùng lại được gì từ `07-ai-security-bootcamp/06-enterprise-rag/research-graph.js`.
- **Plan-and-Execute** không ghép nguyên bản. Dùng `todoListMiddleware` của LangChain, để agent tự ghi và theo dõi danh sách việc.
- **Supervisor, Handoffs, Skills:** chỉ ghép khi chatbot có quá nhiều tool hoặc prompt quá dài, và số đo ở Plan 3, 4, 5 cho thấy có lợi.
- **Bảo mật:** worker chỉ được đọc, không có tool gửi email. Trang web có thể chứa câu lệnh giả để điều khiển LLM, nên coi kết quả của worker là dữ liệu, không phải lệnh.

**Xong khi:** đã chạy 5 câu khó (mỗi câu cần ít nhất 2 nguồn) và 5 câu dễ, trước và sau khi ghép.

- [ ] 5 câu dễ không gọi `deep_research`.
- [ ] Có bảng so 2 bản: điểm câu trả lời, số lần gọi LLM, token, thời gian.
- [ ] Đã quyết định giữ hay bỏ từng phần, và ghi lý do vào file này.

## Chốt kiến thức

**Notion:** chỉ thêm điều chưa có, như số đo thật và lỗi gặp khi chạy. Lý thuyết đã có ở trang "Agentic Design Patterns" và mục 9 của trang "AI Agents in LangGraph". Phần mới đặt ở mục 9 đó.

**Tự trả lời như khi phỏng vấn, dẫn số đo của mình:**

1. Agent ReAct dừng khi nào? Cái gì chặn agent lặp mãi?
2. Reflection: để LLM tự góp ý, hay sửa theo lỗi thật của database? Cách nào đáng tin hơn, vì sao?
3. Code chia việc sẵn (map-reduce) khác LLM tự chia việc (orchestrator-worker) ở đâu?
4. Lập kế hoạch trước tiết kiệm hơn ReAct khi nào, và khi nào thì không?
5. Khi nào 1 agent là đủ, khi nào nên tách nhiều agent?
6. Supervisor khác Handoffs ở đâu? Cuộc chat kiểu nào hợp với từng dạng?
7. Làm sao để nhiều agent không lặp mãi và không tốn quá nhiều tiền?

## Tài liệu

- Các dạng nhóm A và ReAct: https://docs.langchain.com/oss/javascript/langgraph/workflows-agents
- So sánh các dạng nhiều agent: https://docs.langchain.com/oss/javascript/langchain/multi-agent
- Supervisor: https://docs.langchain.com/oss/javascript/langchain/multi-agent/subagents
- Handoffs: https://docs.langchain.com/oss/javascript/langchain/multi-agent/handoffs
- Skills: https://docs.langchain.com/oss/javascript/langchain/multi-agent/skills
- Xử lý lỗi trong graph: https://docs.langchain.com/oss/javascript/langgraph/fault-tolerance
- Khi nào nên dùng agent: https://www.anthropic.com/engineering/building-effective-agents
- Plan-and-Execute: LangChain không có trang riêng (tìm ngày 15/12/2026), nên Plan 2 tự thiết kế.
