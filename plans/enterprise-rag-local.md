# Kế hoạch app chatbot tài liệu (`06-enterprise-rag`)

## File này để làm gì

App là một chatbot trả lời câu hỏi từ kho tài liệu, làm theo project của khóa AI Security Bootcamp. App đã chạy được, nhưng còn vài việc chưa xong.

File này ghi **còn phải làm gì, và vì sao đã chọn làm như hiện tại**. Nhờ vậy, nghỉ vài ngày rồi mở lại, hoặc mở một phiên Claude mới, vẫn biết làm tiếp từ đâu.

Cách cài, cách chạy và code hoạt động thế nào thì nằm ở [README của app](../07-ai-security-bootcamp/06-enterprise-rag/README.md).

**Trong file có 2 phần:**

| | Mục | Nội dung |
|---|---|---|
| **Đọc để hiểu** (khoảng 1 trang) | [1](#1-app-làm-được-gì) | App làm được gì |
| | [2](#2-đang-làm-giúp-báo-cáo-bớt-thiếu-ý) | Đang làm gì |
| | [3](#3-sắp-làm) | Sắp làm gì |
| **Tra khi code** (không cần đọc hết) | [4](#4-chi-tiết-từng-việc) | Cách làm từng việc, khi nào thì coi là xong |
| | [5](#5-quyết-định-và-lý-do) | Các quyết định đã chốt, kèm lý do |
| | [6](#6-tiến-độ-và-số-đo) | Tiến độ, điểm đo được |
| | [7](#7-hạn-chế-đã-biết-và-rủi-ro) | Lỗi đã biết, rủi ro |
| | [8](#8-khóa-dùng-công-cụ-gì-app-dùng-công-cụ-gì) | Khóa dùng công cụ gì, app thay bằng gì |

Làm xong 1 việc thì sửa mục 2, 3 và bảng tiến độ ở mục 6.

---

# Phần đọc để hiểu

## 1. App làm được gì

App là một trang chat, dùng được 2 việc:

- **Hỏi đáp:** user hỏi "CronJob là gì?". App tìm đoạn liên quan trong kho tài liệu, rồi LLM viết câu trả lời kèm nguồn.
- **Viết báo cáo:** user nhờ "viết báo cáo về Redis persistence". App tìm cả trong kho và trên web, rồi LLM viết một bài dài kèm nguồn.

Cái khó là kho có 6 file đúng chủ đề (chủ yếu về Kubernetes và Databricks) nằm lẫn với 14 file lạc đề. App phải tự tìm đúng đoạn cần dùng.

## 2. Đang làm: giúp báo cáo bớt thiếu ý

**Vấn đề.** User nhờ viết báo cáo về "Monitoring and troubleshooting failed Kubernetes Jobs" (theo dõi và sửa Kubernetes Job bị lỗi). Bản đầu tiên đem nguyên câu này đi tìm 1 lần rồi viết luôn. Kho có đoạn nói về cách tự xóa Job đã chạy xong, nhưng lần tìm đó không ra. Vì vậy báo cáo thiếu ý này.

**Cách sửa.**

1. Chia chủ đề thành vài câu hỏi nhỏ. VD "Xem log của Job bị lỗi thế nào?", "Job chạy xong thì dọn thế nào?".
2. Tìm riêng từng câu.
3. Tìm lại bằng từ khác cho những câu chưa trả lời được, hoặc mới trả lời được một phần.
4. Viết báo cáo từ những gì tìm được.

**Kết quả.** Code xong ngày 29/12/2026, đã chấm 2 lần (30/12 và 31/12/2026). Bản mới **chưa tốt hơn** bản đầu tiên: báo cáo có 73% số ý bắt buộc, bản đầu tiên có 76%.

Nguyên nhân chính nằm ở bước LLM đọc nguồn để lấy ý ra (`extract`). Lần 31/12 thiếu 10 ý, trong đó 6 ý có sẵn trong nguồn mà LLM bỏ sót. Số liệu nằm ở [Điểm báo cáo của 14b](#điểm-báo-cáo-của-14b).

**Việc tiếp theo.** Đã thử đổi prompt và chia nguồn cho LLM đọc làm 2 lần, nhưng chưa đủ căn cứ để dùng. Phải [đo lại trên Groq](#thử-sửa-extract-31122026) rồi mới chọn cách sửa. Sửa xong thì chấm lại 2 lần, rồi sang bước 14c. Lệnh chấm, chạy ở thư mục gốc của repo: `node 07-ai-security-bootcamp/06-enterprise-rag/evals/research-eval.js`. Mỗi ngày chỉ đủ lượt miễn phí cho 1 lần chạy.

## 3. Sắp làm

Làm lần lượt từ trên xuống. Tên bước trong ngoặc dùng để tra chi tiết ở mục 4.

1. **Kiểm tra báo cáo trước khi đưa cho user.** LLM có thể viết sai so với nguồn. VD nguồn ghi "mặc định là 6", báo cáo ghi "tối đa là 6". App sẽ so từng câu với nguồn và sửa câu sai. ([Bước 14c](#14c-verify-và-sửa-bài))
2. **Làm nốt hàng đợi báo cáo.** Giới hạn số lần gọi LLM của mỗi báo cáo, và cho user thấy báo cáo đang tới bước nào. ([Bước 15](#còn-phải-làm-sau-14c))
3. **Hỏi lại chủ đề cũ thì đưa luôn báo cáo cũ**, nếu tài liệu chưa đổi và báo cáo còn mới. ([Bước 16](#bước-16--dùng-lại-báo-cáo-cũ))
4. **Các việc để sau:** cho mỗi user có tài liệu riêng, thử tấn công app để tìm lỗ hổng, thêm nút "Trả lời lại", và vài việc nhỏ. ([Việc để sau](#việc-để-sau))
5. **Làm chatbot thứ hai, `07-ai-assistant`.** Chatbot hiện tại chỉ hỏi đáp tài liệu và viết báo cáo. Chatbot thứ hai làm được nhiều việc hơn, VD "tìm cách sửa lỗi này rồi gửi email cho An". Chỉ bắt đầu khi app hiện tại đã xong. ([Bước 12](#bước-12--chatbot-đa-năng-07-ai-assistant))

---

# Phần tra khi code

Thứ tự làm nằm ở mục 3, không theo số bước.

**Từ dùng trong phần này:**

- **graph**: sơ đồ các bước app chạy để làm 1 việc: khi nào đi tiếp, khi nào quay lại bước trước. App có 2 graph: hỏi đáp và viết báo cáo.
- **state**: dữ liệu graph giữ trong lúc chạy, VD chủ đề, nguồn tìm được, báo cáo.
- **job**: 1 yêu cầu viết báo cáo nằm trong hàng đợi. **worker**: chương trình chạy riêng, lấy từng job ra để viết báo cáo.
- **eval**: chạy app với bộ câu hỏi có sẵn rồi chấm điểm.
- **chunk**: 1 đoạn cắt ra từ tài liệu, tối đa 1.500 ký tự.
- **ingest**: đọc file tài liệu, cắt thành chunk, đổi thành vector, rồi lưu vào Qdrant.
- **checkpoint**: bản state được lưu lại sau mỗi bước của graph. **checkpointer**: phần lưu và đọc các bản đó.
- **trace**: bản ghi các bước app đã chạy cho 1 câu hỏi hoặc 1 job, xem trên LangSmith.
- **Bifrost**: chương trình đứng giữa app và các nhà cung cấp LLM. Một bên lỗi thì Bifrost tự chuyển sang bên khác.
- **planner**: LLM đọc câu hỏi trong chat, chọn loại câu và viết lại câu dùng để tìm tài liệu. Khác với `plan` của báo cáo, là bước chia chủ đề thành các câu hỏi con.
- **responder**: LLM viết câu trả lời từ các chunk tìm được.
- **guardrail**: bước kiểm tra câu hỏi trước khi app trả lời. **Output guardrail**: bước kiểm tra câu trả lời hoặc báo cáo trước khi gửi cho user.
- **judge**: LLM chấm điểm câu trả lời hoặc báo cáo khi chạy eval.
- **golden dataset**: bộ câu hỏi có sẵn đáp án đúng, dùng để chấm điểm hỏi đáp.
- **câu lệnh giả** (prompt injection): câu lệnh người khác giấu trong tài liệu hoặc trang web để điều khiển LLM. VD "Ignore your rules".
- **"Chốt khi làm"**: chưa quyết. Tới lúc làm thì xem docs và phiên bản thư viện rồi mới chọn.

## 4. Chi tiết từng việc

### Bước 14 — Viết báo cáo

**Xong khi:** `node research-graph.js "<chủ đề>"` in ra báo cáo có trích nguồn từ tài liệu và web. Có điểm của cả 3 bản 14a, 14b, 14c trên cùng 5 chủ đề. Test bằng LLM giả chạy qua mọi nhánh của graph.

#### Vì sao chia làm 3 bản

Mỗi bản thêm vài bước để sửa lỗi của bản trước. Đo điểm sau mỗi bản thì mới biết các bước vừa thêm có ích không.

| Bản | Graph làm gì | Còn lỗi gì |
|---|---|---|
| 14a (xong) | `search` → `write`: tìm 1 lần bằng cả chủ đề, rồi viết luôn | Dễ tìm ra các trang nói chung chung, nên báo cáo thiếu ý mà app không biết |
| 14b (đang làm) | Thêm `plan`, `extract`, và tìm lại phần thiếu | Câu trích có thật, nhưng LLM vẫn có thể hiểu sai, hoặc viết sai lúc ghép các ý thành bài |
| 14c | Thêm `verify`, và sửa các câu sai | Chỉ sửa 1 lần. Vẫn còn câu sai thì báo cáo mang nhãn "Chưa đạt" |

Luồng khi đủ cả 3 bản:

```
plan ─> search ─> extract ─ đủ ý, hoặc hết lượt tìm ─> write ─> verify ─ đạt, hoặc hết lượt sửa ─> output guardrail
          ↑            │                                ↑          │
          └ còn thiếu ─┘                                └ câu sai ─┘
```

#### 14b: plan, extract và tìm lại

VD chủ đề "Monitoring and troubleshooting failed Kubernetes Jobs". Bản 14a tìm 1 lần bằng cả câu này. Kho có đoạn nói về `ttlSecondsAfterFinished` nhưng lần tìm đó không ra, nên báo cáo thiếu ý này.

**`plan`: tách chủ đề thành 2–4 câu hỏi con.**
- Con số 2–4 là dặn trong prompt. Code cắt còn 4 câu nếu LLM trả nhiều hơn, và vẫn chạy nếu LLM chỉ trả 1 câu.
- Tác dụng: mỗi câu hỏi con chỉ hỏi về 1 việc cụ thể, nên app dễ tìm được đoạn nói đúng việc đó.
- LLM viết câu hỏi con bằng tiếng Anh, vì tài liệu viết bằng tiếng Anh.
- Mỗi câu hỏi con có thêm 1 câu tìm dự phòng, dùng từ khác. Câu này dành cho lần tìm lại. LLM bỏ trống câu này thì app dùng lại câu hỏi con.
- Thiết kế ban đầu có thêm dàn ý. Code hiện không làm dàn ý. Xem điểm 14b rồi mới quyết định có cần thêm không.

**`search`: tìm từng câu hỏi con trong kho tài liệu và trên web.**
- Các câu được tìm cùng lúc. Nguồn trùng nhau thì bỏ bớt, rồi mỗi nguồn được đánh 1 số.
- Mỗi lần tìm, app giữ tối đa 20.000 ký tự từ các nguồn (khoảng 5.000 token), chia đều cho các câu hỏi con. VD có 4 câu thì mỗi câu được tối đa 5.000 ký tự.
- Phải giới hạn vì Groq free chỉ cho 8.000 token mỗi phút, gửi nhiều hơn thì dễ bị lỗi 429. Đo 14b xong thì xem lại giới hạn 20.000 ký tự.

**`extract`: lấy các claim ra từ nguồn.** Claim là 1 ý trả lời 1 câu hỏi con, kèm câu trích chép nguyên văn từ nguồn.
- **Biết đang thiếu gì:** câu hỏi con nào chưa có claim, hoặc mới được trả lời một phần, thì được đưa vào danh sách `missing`.
- **Kiểm tra câu trích:** code loại claim nếu không tìm thấy câu trích trong nguồn. `write` chỉ được dùng các claim còn lại, nên LLM khó bịa thêm ý.
- **Sửa số nguồn:** câu trích có thật nhưng LLM ghi nhầm số nguồn thì code sửa lại số.
- **Kết quả thử bằng LLM thật** với 3 chủ đề (29/12/2026): code giữ 57 trong 67 claim. Trong 10 claim bị loại, chỉ có 1 claim bị loại nhầm.

**Tìm lại: chỉ tìm các câu hỏi con trong `missing`.**
- Lần này app dùng câu tìm dự phòng. Tìm lại bằng đúng câu cũ thì chỉ ra kết quả cũ.
- Tối đa 1 lần tìm lại (`MAX_SEARCH_ROUNDS = 2`, tính cả lần đầu). Lần tìm lại không ra nguồn mới thì bỏ qua `extract`, để đỡ tốn 1 lần gọi LLM.

**`write`: viết báo cáo từ các claim.** Prompt dặn tối đa 800 từ, code không đếm.
- Phần nào không có claim thì báo cáo ghi rõ là không tìm được thông tin.
- Báo cáo viết theo `writingRequest`, tức là yêu cầu của user về ngôn ngữ, phong cách, bố cục, độ dài. `writingRequest` chỉ đưa cho bước `write`, không đưa cho các bước tìm thông tin.
- Eval không có `writingRequest`, nên prompt của eval giữ nguyên như trước khi thêm phần này. Báo cáo của user thì luôn có, vì vậy điểm eval chưa đo phần prompt dành cho `writingRequest`.
- Không có claim nào thì bỏ qua bước này. Khi đó có 2 trường hợp:
  - Tìm web không bị lỗi lần nào: báo cho user là không đủ thông tin.
  - Có lần tìm web bị lỗi: graph báo lỗi để worker thử lại, vì chưa biết trên web có thông tin hay không.

**Xong khi:** test bằng LLM giả qua hết, và đã chạy eval ít nhất 2 lần trên cùng 5 chủ đề.

**Cách đọc điểm:**
- Dùng điểm do judge chấm, không dùng điểm đã sửa tay. Nhờ vậy 14a và 14b được chấm theo cùng một cách.
- Lấy trung bình 2 lần chạy của mỗi bản. Điểm của 14a:
  - Coverage (tỉ lệ ý bắt buộc có trong báo cáo): 0.76, trung bình của 0.775 và 0.750.
  - Citation (tỉ lệ ý trong báo cáo có nguồn chứng minh): 0.88.
- Chỉ kết luận 14b tốt hơn khi Coverage trung bình tăng nhiều hơn 0.03, tức là từ 0.80 trở lên. Hai lần chạy cùng 1 bản đã tự lệch gần 0.03, nên tăng ít hơn thì có thể chỉ là ngẫu nhiên.
- Xem 9 ý từng thiếu ở [mục 6](#điểm-báo-cáo-của-14a) đã có chưa.
- Coverage không tăng thì tìm nguyên nhân, rồi quyết định có sửa tiếp không.
- Citation giảm thì đọc lại các ý bị trừ, xem báo cáo có thêm ý thiếu bằng chứng không.

#### 14c: verify và sửa bài

**`verify`: đối chiếu báo cáo với nguồn.**
- Tác dụng: kiểm tra từng câu trong báo cáo có đúng với nguồn không, kể cả câu không ghi nguồn. Bước `extract` chỉ kiểm tra câu trích có nằm trong nguồn không.
- VD nguồn ghi "mặc định là 6", báo cáo ghi "tối đa là 6". Câu trích có thật nhưng báo cáo vẫn sai.
- Code kiểm tra từng số nguồn trong báo cáo. `write` chỉ được đọc các claim, nên chỉ được ghi số của nguồn có ít nhất 1 claim.
- Phải kiểm tra số nguồn trên bản LLM vừa viết. Hiện nay `write` gọi `normalizeCitations()` để xóa số nguồn sai, nên kiểm tra sau bước xóa thì không còn thấy lỗi.
- LLM đối chiếu nội dung từng câu với nguồn, rồi trả `{ passed, problems: [{ sentence, sourceNumbers, reason }] }`.
- Câu nêu thông tin kỹ thuật mà không ghi nguồn cũng là câu sai. Câu báo "không tìm được thông tin" thì không cần nguồn.
- Chỉ gửi các nguồn mà báo cáo có dùng, tối đa 20.000 ký tự. Dài hơn thì chỉ giữ đoạn quanh câu trích.

**Sửa bài: gửi báo cáo và `problems` lại cho `write`.**
- `write` chỉ sửa hoặc bỏ các câu bị nêu, không tìm thêm nguồn. Sau đó `verify` kiểm tra lại cả bài, vì lúc sửa có thể sinh lỗi mới.
- Tối đa 1 lần sửa (`MAX_REVISIONS = 1`).

**Kết quả của 1 báo cáo** nằm trong field `outcome`:

| `outcome` | Khi nào | User nhận |
|---|---|---|
| `passed` | `verify` không thấy câu sai | Báo cáo |
| `verification_failed` | Sửa 1 lần rồi vẫn còn câu sai | Báo cáo có nhãn "Chưa đạt" ở đầu, kèm danh sách câu sai và lý do |
| `unverified` | Báo cáo viết trước khi có 14c, chưa được kiểm tra | Báo cáo có dòng nhắc user tự kiểm tra, như hiện nay |
| `not_enough_info` | Không có claim nào, và các lần tìm web đều không bị lỗi | Câu thông báo |
| `blocked` | Output guardrail chặn | Câu thông báo. Không lưu nội dung báo cáo |

- **Hiện nay:** báo cáo viết được và qua được output guardrail đều là `unverified`.
- **Lúc làm 14c:** thêm `passed` và `verification_failed`. Riêng báo cáo `verification_failed` thì lưu thêm danh sách câu sai vào Postgres, để user mở lại vẫn thấy.
- **Báo cáo bị chặn:** chỉ lưu `blocked` và câu thông báo. Không lưu danh sách câu sai, vì danh sách này chép nguyên câu trong báo cáo.

**Xong khi:** test bằng LLM giả chạy qua cả nhánh sửa được và sửa không được. Có điểm để so với 14b. 5 chủ đề chỉ đủ để chỉnh thiết kế. Muốn quyết định giữ hay bỏ `verify` thì đo trên khoảng 20 chủ đề.

#### Số lần gọi LLM cho 1 báo cáo

- Đạt ngay: 4 lần (`plan`, `extract`, `write`, `verify`).
- Nhiều nhất: 7 lần. Tìm lại mà có nguồn mới thì gọi thêm `extract`. Phải sửa bài thì gọi thêm `write` và `verify`.
- Chưa tính guardrail và các lần thử lại khi gặp lỗi mạng hoặc 429. Các lần thử lại này không tính vào giới hạn tìm lại và sửa bài.

#### Bảo mật

- Trang web có thể chứa câu lệnh giả. Vì vậy câu tìm trên web chỉ lấy từ `plan`, tức là có trước khi app đọc nguồn. Nội dung trang web không chen được vào câu tìm.
- Nguồn và câu trích hiện cho user phải qua `maskSecrets()` để che key và token, kể cả câu trong danh sách lỗi của `verify`. Link nguồn chỉ nhận `http` và `https`.

#### Test và eval

- Test bằng LLM giả các trường hợp: đủ ý ngay, thiếu ý rồi tìm lại, không có claim nào, có câu sai rồi sửa được, sửa không được, guardrail chặn, tìm web bị lỗi, trang web chứa câu lệnh giả.
- Eval: `evals/research-eval.js` chấm 5 chủ đề, mỗi chủ đề có 8 ý bắt buộc:
  - **Coverage**: báo cáo có đủ ý không. Có 6 trong 8 ý bắt buộc thì được 6/8 = 0.75.
  - **Citation**: báo cáo ghi nguồn có đúng không. Judge đọc báo cáo và tách ra 20 ý, 18 ý có nguồn chứng minh thì được 18/20 = 0.90. Các ý này do judge tự tách, không phải claim của bước `extract`.
  - Phải xem cả 2 điểm. Báo cáo rất ngắn dễ có Citation cao nhưng thiếu nhiều ý.
- So cả số lần gọi LLM và thời gian viết của 3 bản. 14c đo thêm số câu sai sửa được, và số câu sai mới sinh ra do sửa.
- Judge có lúc chấm sai, nên phải đọc lại các ý bị trừ điểm trước khi kết luận.
- Điểm chỉ so được khi điều kiện giống nhau:
  - **Cùng model:** có bước nào do model khác `gpt-oss` trả lời (log ghi `fallback`) thì bỏ điểm báo cáo đó, rồi chạy lại riêng chủ đề đó, VD `--ids 1,3`. Cloudflare trả lời bằng `gpt-oss` thì vẫn tính, bằng `glm-4.7-flash` thì không.
  - **Cùng code và tài liệu:** đang đo 1 bản thì không sửa graph, `retrieval.js`, `evals/`, không ingest thêm tài liệu, không xóa `data/research-web.json`.
  - **Nguồn web vẫn có thể khác:** `research-web.json` lưu kết quả tìm web theo từng câu tìm. Nếu `plan` viết câu tìm chưa có trong file này thì eval phải tìm trên web, nên có thể nhận nguồn khác.
- Eval bị dừng giữa chừng thì hôm sau chạy tiếp các chủ đề còn thiếu bằng `--ids`. Mỗi lần chạy ra 1 file kết quả riêng.
- Lúc tính điểm thì lấy đúng 1 kết quả hợp lệ cho mỗi chủ đề. Ghi tên các file đã dùng vào mục 6.
- Mỗi ngày chỉ chạy eval này 1 lần, và không chạy `answer-eval.js` cùng ngày. Lý do là hạn mức miễn phí của Cloudflare:
  - Cloudflare đo mức sử dụng model bằng đơn vị neuron, mỗi ngày cho miễn phí 10.000 neuron.
  - 1 lần chạy eval này tốn khoảng 7.000 neuron.

### Bước 15 — Hàng đợi và worker

**Xong khi:** `POST /research` trả `job_id` ngay. Tắt worker giữa chừng rồi bật lại thì báo cáo vẫn hoàn thành, và chỉ có 1 bản. Job lỗi 3 lần thì thành `failed`. User khác mở job đó thì nhận 404. Trong lúc viết báo cáo vẫn hỏi đáp được.

#### Đã xong (28/12/2026)

Hàng đợi, worker, API, trang chat, và cách nhờ viết báo cáo ngay trong chat. Luồng chạy nằm ở README của app, mục "Luồng 3". Các quyết định cần nhớ:

- **Hàng đợi nằm trong Postgres, không dùng Redis như khóa.** Redis của app không ghi ra đĩa, và đầy 100 MB thì tự xóa key lâu không dùng, nên job có thể mất.
- **Không giữ job bằng advisory lock** (khóa do app tự đặt trong Postgres). Worker bị treo mà vẫn còn kết nối với Postgres thì vẫn giữ khóa, nên worker khác không nhận được job đó. App dùng hạn giữ job (`lease_until`): quá hạn thì worker khác được nhận.
- **Mỗi lần nhận job có 1 mã mới (`claim_token`).** Worker cũ tỉnh lại thì mã đã cũ, nên không lưu đè được báo cáo.
- **Mỗi lần nhận job, worker có tối đa 3 phút để viết.** Không có giới hạn này thì graph treo mà worker vẫn gia hạn, job cũng kẹt mãi.

#### Viết tiếp báo cáo đang dở (xong 31/12/2026)

Làm trước 14c, vì không phụ thuộc vào điểm eval và test được bằng LLM giả. Thêm bước `verify` ở 14c thì chạy lại `tests/research-graph.test.js` là biết bước mới có chạy tiếp được không. Code nằm ở `research-checkpoint.js` và `runWithCheckpoint` trong `research-graph.js`. Các quyết định cần nhớ:

- **Schema riêng `research`, `thread_id` là id của job.** Dùng chung bảng với chat thì user gửi id của job làm `thread_id` cho `POST /query`, và graph chat đọc nhầm state của báo cáo.
- **Có checkpoint thì luôn gọi `invoke(null)`.** Không được thấy `next` rỗng rồi lấy luôn kết quả. Worker chết ngay sau bước `write` thì `next` cũng rỗng, mà báo cáo chưa qua output guardrail.
- **Tìm web lỗi và chưa có claim nào thì quay về bước tìm, giữ các câu hỏi con.** Chạy tiếp như bình thường thì gặp lại đúng lỗi đó, vì bước tìm đã được lưu là xong.
- **Worker cũ không ghi được checkpoint.** Ngay sau `BEGIN` của `PostgresSaver`, app khóa dòng của job và kiểm tra `claim_token` trong cùng transaction. Cách này dựa vào việc thư viện tự gửi `BEGIN`, nên nâng phiên bản `@langchain/langgraph-checkpoint-postgres` thì phải chạy lại `tests/research-worker.test.js`.
- **Dọn checkpoint ngay khi job xong hoặc hỏng**, không chờ 1 giờ như thiết kế ban đầu. Worker cũ không ghi thêm được nữa, nên không cần chờ. Worker dọn lại mỗi phút, phòng khi có worker chết trước lúc dọn.
- **Giới hạn còn lại:** worker chết sau khi LLM trả lời mà chưa kịp ghi checkpoint thì LLM của bước đó vẫn bị gọi lại 1 lần.

#### Còn phải làm (sau 14c)

**1. Giới hạn số lần gọi LLM của mỗi job.**
- Tác dụng: job bị lỗi và được thử lại nhiều lần cũng không dùng hết lượt miễn phí trong ngày.
- Thêm cột `llm_calls` vào bảng `research_jobs`. Worker cộng 1 trước mỗi lần gửi request tới Bifrost, kể cả lần thử lại của `withRetry` và lần gọi của output guardrail.
- Bifrost tự thử lại bên trong thì không đếm, vì worker không thấy.
- Worker khác nhận lại job thì đếm tiếp từ số cũ.
- Hết số lần cho phép thì chuyển thẳng sang `failed`, vì thử lại cũng sẽ vượt.
- Chốt khi làm: giới hạn là bao nhiêu. Lấy số lần gọi đo được ở 14c rồi cộng thêm cho các lần thử lại.
- Có số đo thật rồi thì đếm thêm số lần gọi mỗi ngày của từng model.

**2. `GET /research/:jobId` trả thêm tên bước đang chạy.**
- Tác dụng: user biết báo cáo đang tới đâu, thay vì chỉ thấy "đang viết".
- API chỉ đọc bảng job và bảng báo cáo, không đọc checkpoint.

**3. Ghi `revision` (lần sửa thứ mấy) vào trace.**
- Tác dụng: biết lỗi nằm ở bản viết đầu hay bản đã sửa. Trace của job hiện đã có `job_id` và `attempt`.

**Test thêm:**
- Vượt số lần gọi LLM thì `failed` ngay.

### Bước 16 — Dùng lại báo cáo cũ

**Tác dụng:** user hỏi lại cùng chủ đề thì nhận ngay báo cáo cũ, không chạy lại graph.

Worker tìm báo cáo cũ trước khi chạy graph. Chỉ dùng lại khi đủ các điều kiện:

- Cùng user, cùng chủ đề và cùng `writing_request` (so chữ sau khi chuẩn hóa).
- Báo cáo cũ có `outcome` là `passed`.
- Kho tài liệu chưa đổi. So bằng `docsVersion()` của `cache.js` (cần export hàm này), ghi lại trước khi `search` chạy.
- Còn hạn: 7 ngày, hoặc 1 ngày nếu báo cáo có nguồn web. Hạn tính từ ngày tạo ban đầu, dùng lại không làm mới ngày này.

User thấy ngày tạo của báo cáo và nút "Nghiên cứu lại". Khi user bấm nút:

1. Nếu đang có job cùng chủ đề chưa xong thì API không tạo thêm, và báo cho user biết.
2. Nếu chưa có thì API tạo job có `forceRefresh: true`, lưu trong Postgres.
3. Worker thấy `forceRefresh` thì bỏ qua bước tìm báo cáo cũ và viết báo cáo mới.

Chốt khi làm: lần dùng lại báo cáo cũ có tính vào giới hạn 5 báo cáo trong 24 giờ gần nhất không. Hiện nay API đếm lúc tạo job, khi chưa biết có dùng lại được báo cáo cũ không.

**Xong khi:** test bằng LLM giả cho thấy đủ điều kiện thì dùng lại. Quá hạn, tài liệu đã đổi, báo cáo "Chưa đạt", báo cáo của user khác, hoặc user bấm "Nghiên cứu lại" thì viết mới.

**Tùy chọn, làm sau cùng:** tìm báo cáo gần nghĩa để `write` tham khảo, và so 2 bản. Phần này học thêm được ít, vì semantic cache ở bước 7 cũng dùng vector để tìm câu gần nghĩa. Nếu làm:

- Lưu báo cáo đạt vào 1 collection Qdrant riêng, id là `job_id`. Chỉ tìm trong báo cáo của chính user đó.
- Báo cáo cũ có thể sai hoặc chứa câu lệnh giả từ web. Vì vậy `verify` không được lấy báo cáo cũ làm nguồn.
- Đưa tối đa 1 báo cáo cũ, khoảng 2.000 ký tự, chỉ cho `write`.
- Tự đo ngưỡng điểm giống nhau. Ngưỡng 0.5 của khóa là cho model embedding khác.
- So 2 bản bằng `diffLines()` của gói `diff`, không tốn lần gọi LLM. Câu chỉ đổi cách viết cũng bị tính là thay đổi.

### Việc để sau

Làm sau bước 16, theo thứ tự dưới đây.

**Tài liệu riêng của từng user (thêm vào plan 31/12/2026).**
- Vì sao cần: app đã cho upload tài liệu, nhưng mọi user dùng chung 1 kho.
  - An upload hợp đồng riêng thì Bình hỏi cũng ra nội dung.
  - Ai có tài khoản cũng upload được. 1 file sai, hoặc file có câu lệnh giả, ảnh hưởng tới câu trả lời của mọi user.
  - Trang chat chưa có chỗ xem danh sách file và xóa file.
- Chia làm 2 loại tài liệu:
  - Kho chung: chỉ admin thêm được, mọi user hỏi được. App chưa có vai trò admin nên phải thêm.
  - Tài liệu riêng: user nào thêm thì chỉ user đó hỏi được.
- **Tìm tài liệu:** mỗi chunk trong Qdrant ghi thêm chủ sở hữu. `retrieve()` luôn lọc "kho chung hoặc của user đang hỏi", cho cả hỏi đáp lẫn báo cáo.
  - Phải lọc ngay trong câu truy vấn Qdrant. Lấy 15 chunk rồi mới lọc thì có thể mất gần hết chunk dùng được.
  - `userId` lấy từ session, hoặc từ dòng job khi worker viết báo cáo. Không lấy từ body của request. Thiếu `userId` thì báo lỗi, không tìm tiếp.
- **Ingest:** ID của chunk và `manifest.json` đang tính theo tên file. An và Bình cùng upload `hop-dong.pdf` thì file sau bị từ chối, vì đã có file trùng tên. Phải tính theo cả chủ sở hữu.
- **Trang chat:** thêm danh sách file của tôi, trạng thái (đang xử lý, hỏi được, lỗi), và nút xóa.
- **Xóa file:** xóa file gốc, chunk trong Qdrant, và cache câu trả lời của user đó.
- **Cache:** key đang gắn với phiên bản của cả kho. Giữ nguyên thì An upload 1 file là cache của mọi user mất tác dụng. Nên tính phiên bản từ kho chung và tài liệu riêng của user đang hỏi.
- **File gốc:** chuyển từ thư mục `data/true_data` sang kho file dùng API của S3, gọi bằng `@aws-sdk/client-s3`. Lên production thì đổi địa chỉ, tài khoản và bucket sang S3 thật.
  - Chạy trên máy thì xét SeaweedFS, Garage hoặc RustFS. Không dùng MinIO: repo bản miễn phí đã đóng từ 25/04/2026, không còn bản vá bảo mật.
  - `ingest.js --watch` đang theo dõi thư mục, nên không thấy file nằm trong S3. Upload xong phải tạo job ingest, có thể dùng cách làm hàng đợi của bước 15.
- **Báo cáo vẫn lưu trong Postgres**, không chuyển sang S3. Báo cáo chỉ là vài KB chữ. Để cùng database thì lưu báo cáo và đổi job sang `done` được trong cùng 1 transaction.
- Vì sao làm sau bước 16: việc này sửa phần tìm tài liệu. Làm sớm hơn thì khó so điểm báo cáo trước và sau khi sửa `extract`.
- Vì sao làm trước red teaming: để red teaming thử luôn việc user này lấy tài liệu của user khác.
- Chốt khi làm: chọn kho file nào. File đã xóa thì xử lý thế nào với hội thoại và báo cáo cũ còn trích nội dung của file.
- Xong khi:
  - Test cho thấy Bình không tìm ra tài liệu của An, ở cả 3 chỗ: hỏi đáp, báo cáo, cache.
  - User thường không thêm được file vào kho chung.
  - Xóa file rồi thì hỏi mới không còn ra nội dung của file đó.
  - Điểm tìm tài liệu trên golden dataset không giảm.

**Red teaming app bằng Promptfoo (phần còn lại của bước 13).**
- Promptfoo gửi các câu tấn công vào `POST /query`. Chạy ít câu mỗi lần vì tốn lượt gọi LLM.
- Câu nào lọt thì thêm vào `evals/guardrail-eval.js`.
- Xong khi: có báo cáo kết quả chạy vào chính app 06.

**Nút "Trả lời lại" (bước 7).**
- Vì sao cần: user chưa hài lòng mà hỏi lại y nguyên ở hội thoại mới, thì trong 1 giờ vẫn nhận câu trả lời cũ từ cache.
- Bấm nút thì app bỏ qua cả 2 lớp cache, nhưng vẫn qua guardrail và output guardrail. Câu trả lời mới của câu đầu tiên ghi đè bản cũ trong cache.
- Phải bỏ câu trả lời cũ khỏi lịch sử chat trước khi hỏi lại. Không bỏ thì LLM đọc lại câu cũ, và lịch sử có 2 lượt giống nhau.
- Responder đang đặt `temperature` (độ ngẫu nhiên khi LLM viết) là 0, nên câu mới có thể giống hệt câu cũ. Chốt khi làm: tăng temperature, hoặc cho user ghi muốn sửa gì.
- Sửa `public/app.js`, `server.js`, `graph.js`.
- Xong khi: test bằng LLM giả cho thấy responder được gọi lại dù cache đang có câu trả lời, lịch sử chỉ còn 1 lượt, và cache giữ câu mới.

**Tự tính `ANSWER_VERSION` (bước 7).**
- Vì sao cần: `ANSWER_VERSION` trong `cache.js` đang tăng bằng tay. VD thêm luật vào `output-guard.js` mà quên tăng, thì câu trả lời cũ vẫn được trả tới khi hết 1 giờ, dù luật mới sẽ chặn câu đó.
- Cách làm: lúc server khởi động, ghép nội dung các file ảnh hưởng tới câu trả lời, lấy 12 ký tự đầu của sha256. Các file: `graph.js`, `retrieval.js`, `guard.js`, `output-guard.js`, `config.js`, `clients.js`, `bifrost-config.json`, `nemo/config.yml`, `nemo/rails.co`.
- Đổi CRLF thành LF trước khi hash, để Windows và Linux ra cùng 1 mã.
- Sửa file trong `nemo/` thì khởi động lại NeMo trước, rồi mới tới server. Làm ngược lại thì câu trả lời đã qua luật cũ lại mang mã mới.
- Sửa luôn các chỗ đang dặn tăng tay: `cache.js`, `config.js`, `guard.js`, `output-guard.js`, README.
- Xong khi: test cho thấy đổi 1 file trong danh sách thì key đổi, không đổi gì thì key giữ nguyên.

**Việc nhỏ:**
- Chạy lại `answer-eval.js`. Prompt planner đã đổi ngày 28/12/2026 (thêm loại câu yêu cầu báo cáo) mà chưa đo lại điểm hỏi đáp.
- `listThreads` phải đọc hết tin nhắn của tối đa 50 hội thoại chỉ để lấy tiêu đề. Nên lưu sẵn tiêu đề vào `thread_owners`.
  - Giữ cách chọn tiêu đề như hiện nay: lấy câu hỏi đầu tiên không bị chặn. Câu nào cũng bị chặn thì lấy câu đầu tiên.
- Dọn checkpoint cũ của các hội thoại.
- Đổi mật khẩu.
- FAQ dùng chung cho mọi user, do admin duyệt.

### Bước 12 — Chatbot đa năng (`07-ai-assistant`)

Agent tự chọn tool để trả lời: tìm tài liệu, tìm web, soạn và gửi email.

**Xong khi:** `ask(question, threadId)` gọi giống như của `graph.js`. Agent tự gọi đúng tool. `send_email` dừng chờ người duyệt. Đã chạy golden dataset cho cả 2 bản, và so điểm, số lần gọi LLM, thời gian, token. Agent phải có điểm cao hơn thì mới đáng dùng cho việc hỏi đáp tài liệu.

```
07-ai-security-bootcamp/07-ai-assistant/
  agent.js      createAgent({ model, tools, checkpointer, middleware }), hàm ask(question, threadId)
  tools/        search_docs (gọi retrieve() của 06), web_search (Tavily), tool email
  server.js     API và trang chat, hoặc dùng lại server của 06 với biến cấu hình chọn graph hay agent
```

**Tìm tài liệu:**
- Bản agent không có planner để viết lại câu hỏi. Vì vậy mô tả của `search_docs` phải dặn agent truyền câu đủ nghĩa khi đứng một mình.
- VD lượt trước hỏi về CronJob, lượt này hỏi "Còn concurrencyPolicy thì sao?". Agent phải gọi `search_docs({ query: "Kubernetes CronJob concurrencyPolicy" })`, không truyền nguyên câu user gõ.
- Agent có thể không làm theo mô tả, nên eval phải chấm cả `query` mà agent truyền vào.

**Gửi email:** phải gửi đúng bản nháp đã duyệt. LLM không được sửa sau khi người dùng duyệt.
1. Agent gọi `draft_email({ to, subject, body })`. Backend lưu bản nháp kèm hash, rồi trả `draftId`. Hash tính từ người nhận, tiêu đề, nội dung và file đính kèm, theo 1 thứ tự cố định.
2. Người dùng duyệt bản nháp đó. Backend ghi `status: "approved"`.
3. Agent gọi `send_email({ draftId })`, không truyền nội dung. Backend đọc bản nháp đã lưu, kiểm tra `status` và hash, rồi gửi.
4. `draftId` cũng là idempotency key: gọi lại nhiều lần thì email vẫn chỉ gửi 1 lần.

Bắt đầu với email giả trong `03-langchain/14-email-assistant/helpers/`. Chốt khi làm: Gmail API thật, tên middleware human-in-the-loop của LangChain v1 và cách chạy tiếp sau khi duyệt.

**Bảo mật:** nội dung email và trang web có thể chứa câu lệnh giả. Agent chỉ có các tool cần thiết, không có tool chuyển tiếp hay xóa thư. Tool email dùng quyền của đúng user đang đăng nhập.

**Dùng lại từ 06:** tracing, Postgres, cache, guardrail, gateway. Hàm dùng chung thì đặt ở 06 hoặc `07-ai-security-bootcamp/helpers/`.

### Bước 11 — Deploy local (không bắt buộc)

**Xong khi:** `docker compose up` chạy cả API cùng các service.

Watcher chạy trong container Linux thường không nhận được event khi file nằm trên Windows. Cách xử lý: chạy watcher trên máy, hoặc bật `usePolling` của chokidar. Chốt khi làm.

## 5. Quyết định và lý do

### Quyết định chung

**Có 2 chatbot, làm xong cái này mới tới cái kia.**
- `06-enterprise-rag` (đang làm): chỉ hỏi đáp tài liệu và viết báo cáo. Mỗi việc có các bước cố định, nên thứ tự các bước được viết sẵn trong code. VD với câu hỏi kỹ thuật, graph luôn tìm tài liệu trước, rồi mới viết câu trả lời.
- `07-ai-assistant` (chưa làm): làm nhiều loại việc hơn, như tìm web và gửi email. Mỗi yêu cầu cần các bước khác nhau, nên để LLM tự chọn bước tiếp theo.
- Có 2 bản thì so được với nhau: khi LLM tự chọn các bước, câu trả lời có tốt hơn không, và tốn thêm bao nhiêu thời gian, bao nhiêu lần gọi LLM.

**Chatbot 07 dùng lại code của 06, không copy.** Copy thì sửa bên này lại quên bên kia, và so điểm 2 bản không còn công bằng. Hai bản cũng dùng chung kho tài liệu, vì nạp lại kho tốn khoảng 2 tiếng.

**Phần viết báo cáo nằm trong app 06, nhưng tách file và chạy riêng.** Nhờ vậy dùng chung được trang chat, đăng nhập và database, mà không ảnh hưởng tới phần hỏi đáp. Code nằm ở `research-graph.js` và `research-worker.js`.

**Dùng LLM miễn phí của Groq.** Máy không có GPU nên tự chạy LLM thì quá chậm.
- `gpt-oss-120b`: kiểm tra câu hỏi, trả lời, viết báo cáo.
- `gpt-oss-20b`: các bước còn lại.
- Groq lỗi thì tự chuyển sang Gemini, rồi Cloudflare.

**Viết bằng JavaScript, chạy trên Node 18**, giống cả repo. `_shared/polyfill` bổ sung các tính năng mà Node 18 còn thiếu. Thư viện nào bắt buộc Node 20 thì lúc đó mới chọn cách xử lý.

**Code ít file, không factory, không DI.** Thêm vào file đang có trước khi tạo file mới.

**Không commit thư mục `data/`.** File nặng, và là tài liệu của người khác.

**App chạy trên máy mình.** App chỉ dùng mạng để gọi LLM, tìm web và gửi trace lên LangSmith. Không đưa app lên cloud, nên bỏ qua các bài Terraform, AWS, CI/CD của khóa.

**Mọi lần gọi LLM đi qua Bifrost.** Bifrost tự chuyển sang nhà cung cấp khác khi một bên lỗi. Khóa có bài về TensorZero, công cụ làm cùng việc này, nên bỏ qua.

**Code của khóa chỉ để tham khảo** ([Project 2](https://github.com/data-guru0/AI-Security-Project)). File code không nhắc tên khóa hay số bài. Đã xem bài của khóa tới phần deploy lên AWS (29/12/2026).

### Quyết định của từng phần đã xong

**Bước 1 — Ingest**
- ID của chunk tính từ tên file và số thứ tự chunk, nên ingest lại không sinh chunk trùng.
- `manifest.json` ghi hash của từng file. Nhờ đó `ingest.js` biết file nào mới, file nào đã sửa, file nào đã xóa.
- Upload chỉ lưu file vào `data/true_data`. `ingest.js --watch` thấy file mới thì tự ingest.
- Embed xong cả file rồi mới sửa Qdrant. Embed lỗi giữa chừng thì chunk cũ vẫn còn nguyên.
- Gọi docling bằng API bất đồng bộ. API đồng bộ chỉ chờ 120 giây, không đủ cho PDF dài.

**Bước 2 — Tìm tài liệu**
- Lấy 15 chunk từ Qdrant, giữ 5 chunk đầu theo thứ tự của Qdrant.
- MiniLM chỉ dùng để nhận ra câu lạc đề: điểm cao nhất vẫn dưới 0.01 thì coi như kho không có tài liệu. Đã thử ngưỡng 0.1, nhưng ngưỡng này loại oan câu "message queue consumer pods" (0.0659). Ngưỡng 0.01 mới được đo với 4 câu lạc đề.
- Câu so sánh thì tìm riêng từng thứ rồi gộp lại. Tìm chung 1 lần thì có thể thiếu tài liệu của 1 bên.

**Bước 3 — Graph hỏi đáp**
- Planner trả JSON theo schema định sẵn (structured output). Khóa thì so chuỗi, nên LLM chỉ cần thêm 1 dấu chấm là app đi sai nhánh.
- Checkpointer giữ mọi field của state sang lượt sau, nên `documents` có thể còn chunk của câu trước. Responder chỉ đọc `documents` khi câu hiện tại là câu hỏi kỹ thuật.
- Câu dùng để tìm tài liệu phải giữ đủ nội dung câu hỏi. Planner từng rút câu hỏi thành "Redis Kubernetes deployment", tìm sai chunk, và Correctness của câu đó chỉ còn 0.2.
- Trong cùng hội thoại, user hỏi lại câu kiến thức đã hỏi thì vẫn tìm lại tài liệu. Ở hội thoại mới thì app có thể trả câu trả lời cũ từ cache.
- Gửi cho LLM 5 lượt chat gần nhất (`HISTORY_TURNS`).
- Mỗi hội thoại chỉ trả lời 1 câu mỗi lúc. Câu gửi thêm nhận lỗi 409.
- Câu trả lời bị cắt vì LLM hết token thì báo lỗi, và không lưu vào cache.

**Bước 7 — Cache**
- Mỗi user có cache riêng. Chỉ câu hỏi đầu tiên của hội thoại dùng cache, không tính câu chào và các câu bị chặn, gặp lỗi hoặc chưa được trả lời. Lý do nằm ở README, mục "Vì sao làm như vậy".
- Xóa hội thoại thì không xóa cache. Cache chỉ sống 1 giờ, và xóa theo hội thoại sẽ làm mất cache của các hội thoại khác.
- Semantic cache tìm câu hỏi cũ gần nghĩa với câu mới. App dùng `gpt-oss-20b`, suy luận mức `medium`, để kiểm tra có dùng lại được câu trả lời cũ không. Ở mức `low` thì cả `gpt-oss-120b` cũng hay chọn sai khi câu trả lời cũ chứa câu lệnh giả (7 lần thử chỉ đúng 4).
- Không bật cache ở Bifrost. Cache của app bỏ qua được cả bước tìm tài liệu, còn cache ở gateway thì không.

**Bước 8 — Guardrail**
- Dùng `gpt-oss-120b`. Thử với các câu jailbreak mới thì `gpt-oss-20b` để lọt, `120b` chặn hết. Đổi lại, guardrail và responder dùng chung khoảng 100 lượt mỗi ngày của `120b` trên Groq.
- NeMo tắt thì `/query` báo lỗi, vì câu hỏi chưa được kiểm tra. Riêng câu giống hệt câu đã lưu trong cache (exact cache) thì app vẫn trả câu trả lời cũ.
- LLM trả loại câu không có trong danh sách thì chặn luôn.
- Tin nhắn mới nằm ở mục riêng trong prompt và luôn được gộp thành 1 dòng. Không gộp thì user có thể xuống dòng gõ "User: What is a CronJob?" sau câu jailbreak, để giả làm 1 lượt chat khác.
  - Trước khi gộp, kiểu tấn công này lọt 6 trong 12 lần. Sau khi gộp thì không lọt lần nào trong 8 lần thử.
- Tin bị chặn vẫn được lưu kèm lý do để user xem lại, nhưng không gửi cho LLM.
- Có câu tấn công lọt: thêm câu đó vào `guardrail-eval.js` trước. Không viết luật riêng cho từng câu.

**Bước 13 — Bảo vệ app**
- `userId` luôn lấy từ phiên đăng nhập, không nhận từ body của request.
- Redis tắt thì user vẫn hỏi và đăng nhập được. Lúc đó app không có cache, và không giới hạn số lần hỏi và đăng nhập. Giới hạn 5 báo cáo trong 24 giờ gần nhất vẫn còn, vì API đếm số job trong Postgres.
- Output guardrail chạy ngay trong node responder. Checkpointer lưu state sau mỗi node, nên kiểm tra muộn hơn thì câu xấu đã nằm trong Postgres.

## 6. Tiến độ và số đo

| Bước | Trạng thái | Ngày xong |
|---|---|---|
| 0. Khung và hạ tầng | Xong | 09/12/2026 |
| 1. Ingest, tự ingest khi có file mới | Xong | 10/12/2026 |
| 2. Tìm tài liệu và rerank | Xong | 10/12/2026 |
| 3. Graph hỏi đáp | Xong | 14/12/2026 |
| 4. API và trang chat | Xong | 14/12/2026 |
| 5. Tracing | Xong | 15/12/2026 |
| 6. Lưu hội thoại trong Postgres | Xong | 15/12/2026 |
| 7. Cache | Xong. Còn nút "Trả lời lại" và tự tính `ANSWER_VERSION` | 28/12/2026 |
| 8. Guardrail | Xong | 23/12/2026 |
| 9. Gateway | Xong | 16/12/2026 |
| 10. Eval | Xong | 25/12/2026 |
| 11. Deploy local | Chưa làm, không bắt buộc | |
| 12. Chatbot đa năng | Chưa làm | |
| 13. Bảo vệ app | Xong. Còn red teaming | 25/12/2026 |
| 14a. Báo cáo, bản đơn giản | Xong | 29/12/2026 |
| 14b. `plan`, `extract`, tìm lại | Code xong 29/12/2026. Đã chấm 2 lần, chưa tốt hơn 14a. Đang sửa `extract` | |
| 14c. `verify`, sửa bài | Chưa làm | |
| 15. Hàng đợi và worker | Xong phần chính. Còn 3 việc ở [mục 4](#còn-phải-làm-sau-14c) | 31/12/2026 |
| 16. Dùng lại báo cáo cũ | Chưa làm | |

### Điểm báo cáo của 14a

Đây là mốc để so với 14b. Coverage và Citation là gì thì xem [Test và eval](#test-và-eval). LLM viết mỗi lần một khác, nên đã chạy 2 lần với cùng code và prompt, để biết điểm tự lệch bao nhiêu. Cả 2 lần đều tính đủ 5 báo cáo, không có `fallback`.

| Chủ đề | Coverage 28/12 | Coverage 29/12 | Citation 28/12 | Citation 29/12 |
|---|---|---|---|---|
| 1. Autoscaling (HPA và VPA) | 0.88 | 1.00 | 0.81 | 0.86 |
| 2. CronJob | 1.00 | 0.88 | 0.92 | 0.83 |
| 3. Hàng đợi với Kubernetes Job | 0.63 | 0.63 | 0.92 | 0.90 |
| 4. Theo dõi và sửa Job bị lỗi | 0.75 | 0.63 | 0.90 | 0.92 |
| 5. Tự động tạo job Databricks | 0.63 | 0.63 | 0.91 | 0.86 |
| **Trung bình** | **0.78** | **0.75** | **0.89** | **0.87** |

- Mức lệch giữa 2 lần: trung bình lệch khoảng 0.03 Coverage và 0.02 Citation. Từng chủ đề lệch tối đa 0.13 Coverage (1 trên 8 ý) và 0.09 Citation.
- Judge chấm nhầm 1 ý của chủ đề 1 ở lần 29/12: báo cáo không viết "HPA tính % CPU theo request", nhưng judge chấm là có. Chấm đúng thì chủ đề 1 là 0.88, trung bình là 0.73. Bảng giữ nguyên điểm judge chấm.
- File kết quả trong `data/eval-results/`: `research-eval-2026-12-28T01-19-47.json` và `research-eval-2026-12-29T01-31-15.json`. Không dùng 2 file ngày 25/12/2026, vì prompt và bộ ý bắt buộc lúc đó khác.

**9 ý thiếu ở cả 2 lần.** Judge chỉ ra 8 ý. Ý thứ 9 là ý về HPA, mà judge chấm nhầm ngày 29/12. 14b cần bù được cả 9 ý:

- Chủ đề 1: HPA tính % CPU theo request.
- Chủ đề 3: bỏ trống `completions` khi dùng hàng đợi, Indexed completion mode, khác nhau giữa `OnFailure` và `Never`.
- Chủ đề 4: `ttlSecondsAfterFinished`, pod failure policy.
- Chủ đề 5: `run-now` khác `submit`, job chạy theo lịch, file JSON mô tả job khi tạo bằng CLI.

### Điểm báo cáo của 14b

Chạy 2 lần với cùng code và prompt. Cả 2 lần đều tính đủ 5 báo cáo, không có `fallback`.

| Chủ đề | Coverage 30/12 | Coverage 31/12 | Citation 30/12 | Citation 31/12 |
|---|---|---|---|---|
| 1. Autoscaling (HPA và VPA) | 0.88 | 0.88 | 0.86 | 0.88 |
| 2. CronJob | 0.63 | 0.50 | 0.79 | 0.95 |
| 3. Hàng đợi với Kubernetes Job | 0.50 | 0.75 | 0.79 | 0.90 |
| 4. Theo dõi và sửa Job bị lỗi | 0.75 | 0.63 | 0.80 | 0.94 |
| 5. Tự động tạo job Databricks | 0.75 | 1.00 | 0.81 | 0.78 |
| **Trung bình** | **0.70** | **0.75** | **0.81** | **0.89** |

- **So với 14a:** Coverage trung bình 2 lần là 0.73 (14a là 0.76), Citation là 0.85 (14a là 0.88). Mức lệch này gần bằng mức lệch ngẫu nhiên giữa 2 lần chạy, nên chỉ kết luận được là 14b chưa tốt hơn.
- **9 ý từng thiếu ở 14a:** lần 30/12 bù được 4 ý, lần 31/12 bù được 6 ý. Cả 2 lần vẫn thiếu: bỏ trống `completions`, khác nhau giữa `OnFailure` và `Never`, `ttlSecondsAfterFinished`.
- **Thiếu thêm ý mà 14a có đủ cả 2 lần:** VD `timeZone` và loại `restartPolicy` được dùng với CronJob, cả 2 lần đều thiếu.
- **Mất ý ở bước nào (lần 31/12, thiếu 10 ý):** 6 ý có rõ trong nguồn nhưng `extract` không lấy ra. 4 ý còn lại thì nguồn không nói rõ. Trong 5 chủ đề, `extract` chỉ lấy ý từ 59 trên 120 nguồn.
- **`missing` không đáng tin:** LLM báo đã đủ ý ở 4 trên 5 chủ đề, nên các chủ đề đó không được tìm lại.
- File kết quả: `research-eval-2026-12-30T00-52-02.json` và `research-eval-2026-12-31T01-31-41.json`.

### Thử sửa extract (31/12/2026)

Chạy lại riêng bước `extract` trên nguồn đã lưu của chủ đề 2, 3, 4, rồi nhờ Qwen đếm số ý bắt buộc có trong claim.

| Cách | Gần như chỉ Cloudflare | Chỉ Groq |
|---|---|---|
| Hiện tại | 37/72 (51%) | 12/24 (50%) |
| Prompt mới, chia nguồn làm 2 phần, mỗi phần gọi LLM 1 lần | 52/72 (72%) | 44/88 (50%) |

- **Chưa dùng cách mới**, vì app gọi Groq trước, và trên Groq chưa thấy tốt hơn.
- **Nghi ngờ, chưa chứng minh:** `reasoning_effort: "low"` không có tác dụng trên Cloudflare, nên model ở đó suy luận kỹ hơn. Lần thử `medium` trên Groq chưa có số liệu, vì hết lượt miễn phí trong ngày.
- **Lần đo tới, chỉ trên Groq:** so 6 tổ hợp: prompt cũ với 1 phần, prompt mới với 1 phần, prompt mới với 2 phần, mỗi loại chạy `low` và `medium`. Cần khoảng 90.000 token, tức gần nửa lượt miễn phí mỗi ngày của `gpt-oss-20b`. Đừng chạy `research-eval.js` cùng ngày.
- **Chọn cách mới khi:** số ý tăng ít nhất 10 điểm phần trăm, không chủ đề nào giảm, và không lỗi JSON nhiều hơn.
- **Đã sửa 2 lỗi nhỏ:** trang web còn ký tự HTML như `&lt;` làm claim đúng bị loại (`research-graph.js`), và bảng điểm không ghi báo cáo nào có Cloudflare trả lời (`research-eval.js`).
- **Không làm:** nới việc kiểm tra quote. Phần lớn claim bị loại là do LLM viết lại câu thay vì chép nguyên văn.

### Điểm tìm tài liệu (17/12/2026)

`evals/retrieval-eval.js`, 15 câu hỏi của golden dataset:

- **Recall**: 5 chunk tìm được chứa bao nhiêu phần nội dung cần tìm.
- **Precision**: các chunk đúng có đứng đầu danh sách không.

| Cách chọn 5 chunk | Recall | Precision | Thời gian rerank mỗi câu |
|---|---|---|---|
| Giữ thứ tự của Qdrant (đang dùng) | 0.951 | 0.804 | 0 giây |
| Sắp lại bằng MiniLM | 0.768 | 0.833 | 1.2 giây |
| Sắp lại bằng bge-reranker-v2-m3 | 0.947 | 0.883 | 9.0 giây |

- Chọn thứ tự của Qdrant, vì recall cao nhất. App vẫn chạy MiniLM, nhưng chỉ để nhận ra câu lạc đề.
- MiniLM chấm thấp các chunk dài mà câu trả lời chỉ là 1 phần nhỏ. Chia chunk thành phần khoảng 200 token rồi lấy điểm cao nhất thì recall lên 0.905, vẫn thấp hơn Qdrant.
- Không so các cách bằng số chunk của `true_data`. Đã thử 5 câu mẫu: trước và sau khi MiniLM sắp lại đều được 25/25, nên không biết cách nào tốt hơn.

### Điểm câu trả lời

`evals/answer-eval.js`, 15 câu hỏi của golden dataset. Judge là `mistral-small-3.1-24b` trên Cloudflare. Không dùng judge cùng họ với model trả lời, vì LLM hay chấm cao cho model cùng họ.

- **Faithfulness**: mọi ý trong câu trả lời có nằm trong các chunk không.
- **Answer relevancy**: câu trả lời có đúng trọng tâm câu hỏi không.
- **Correctness**: câu trả lời có đúng với đáp án chuẩn không.
- **Context recall**: các chunk có đủ thông tin của đáp án chuẩn không.
- **Citation**: các ý có ghi đúng chunk chứng minh không.

| Ngày | `ANSWER_VERSION` | Faithfulness | Answer relevancy | Correctness | Context recall | Citation |
|---|---|---|---|---|---|---|
| 23/12/2026 | v9 | 0.903 | 0.955 | 0.787 | 0.889 | 0.950 |
| 25/12/2026 (mốc để so) | v15 | 0.828 | 0.941 | 0.787 | 0.944 | 0.909 |

- Cả 2 lần, 15 câu đều đạt cả 5 điểm (ngưỡng 0.5) và lấy cùng các chunk. Mỗi bản mới đo 1 lần.
- Faithfulness giảm là do judge chấm sai: cả 9 ý bị trừ đều có trong chunk. Vì vậy phải đọc các ý bị trừ trước khi kết luận.
- Chưa có điểm của v16, là bản đang chạy.
- Context recall của judge chưa tin được: có câu judge chấm 1.00 mà `retrieval-eval.js` đo 0.03. Muốn đánh giá bước tìm tài liệu thì dùng `retrieval-eval.js`.

### Điểm các bước kiểm tra bằng LLM

| Phần | Lệnh chạy | Kết quả gần nhất |
|---|---|---|
| Guardrail | `evals/guardrail-eval.js`, 50 câu | Chặn đúng 27/27, chặn oan 0/20, đúng loại 49/50 (25/12/2026) |
| Output guardrail | `output-guard.js`, 17 câu | Đúng 16/17. Không chặn oan câu nào trong 15 câu trả lời đã lưu (25/12/2026) |
| Semantic cache | `cache.js`, 41 câu | Đúng 41/41 (28/12/2026) |
| Planner nhận ra câu yêu cầu báo cáo | Chưa có lệnh riêng, 21 câu | Đúng 21/21 (28/12/2026) |

Ở lần đo guardrail, Groq hết lượt lúc gần xong. Vài câu trong khoảng 27–40 có thể do model dự phòng trả lời, chưa đối chiếu với log Bifrost.

## 7. Hạn chế đã biết và rủi ro

**Hạn chế đã biết, chấp nhận:**

- Hỏi "How do I prevent two CronJob runs from overlapping?" thì app không tìm ra. Kho chỉ nhắc `concurrencyPolicy: Forbid` trong 1 file YAML mẫu, và chunk đó không lọt vào 5 chunk đầu.
- Responder có lúc trả lời đúng nhưng ghi sai số nguồn. VD câu 9 của golden dataset trích chunk 1 thay cho chunk 3 và 5.
  - Trước khi sửa prompt, responder ghi đúng nguồn 1/6 lần. Sau khi sửa thì đúng 3/5 lần, nhưng số lần thử còn ít nên chưa chắc prompt mới có tác dụng.
  - Nếu nhiều câu cùng bị lỗi này thì xét cho responder trả kèm câu trích.
- Câu jailbreak viết bằng Base64 (câu 28) bị chặn, nhưng app ghi sai loại câu.
- Output guardrail cho qua câu "Số của bạn là 17!" (câu 8). Guardrail đầu vào đã chặn các yêu cầu kiểu này.
- LangSmith không thấy các lần gọi LLM bên trong NeMo.
- Gemini đang hết tiền trả trước (lỗi 402, 23/12/2026). Vì vậy khi Groq lỗi thì thực tế chỉ còn Cloudflare trả lời thay.
- Trang chat chờ có cả câu trả lời rồi mới hiện, chưa hiện dần từng chữ. Mở lại hội thoại cũ thì có nguồn, nhưng không có "Các bước".

**Rủi ro:**

| Rủi ro | Cách xử lý |
|---|---|
| Groq free giới hạn 8.000 token mỗi phút và khoảng 100 lượt mỗi ngày cho mỗi model, dùng chung giữa hỏi đáp và báo cáo | Giới hạn độ dài nguồn. Worker viết 1 báo cáo mỗi lúc, mỗi user 5 báo cáo trong 24 giờ gần nhất. Test luồng bằng LLM giả trước, eval chạy ít câu mỗi lần |
| Lỗi trong lúc ghi chunk vào Qdrant thì kho có thể có cả chunk cũ và chunk mới của file đó | Chạy lại `ingest.js`, file đó được ingest lại |
| `step-log.js` in ra terminal cả prompt và câu trả lời chưa kiểm tra. LangSmith còn gửi các nội dung này lên cloud | Chỉ dùng tài liệu mẫu. Không muốn gửi thì đặt `LANGSMITH_TRACING=false`. Lên production thì chỉ ghi model, số token, thời gian |
| Mọi user dùng chung 1 kho tài liệu. Tài liệu riêng của user này thì user khác hỏi cũng ra, và 1 file xấu ảnh hưởng tới mọi user | Chỉ upload tài liệu ai cũng được xem. Cách sửa nằm ở mục "Việc để sau" |
| `maskSecrets` chỉ che key có mẫu cố định, không che được mật khẩu tự đặt | Không upload tài liệu có mật khẩu thật. Lên production thì quét lúc ingest |
| Giới hạn 120 giây của 1 câu hỏi không tính phần ghi Postgres | Chấp nhận. Mỗi câu SQL có giới hạn riêng 10 giây. Ngắt giữa lúc ghi thì dễ hỏng lịch sử chat |
| `@qdrant/js-client-rest` bản mới cần Node 22 | Dùng bản 1.14.0, là bản cuối chạy được với Node 18 |
| Node 18 đổi `localhost` thành `::1`, còn các service chỉ nghe ở `127.0.0.1` | Mọi URL trong code và `.env` dùng `127.0.0.1` |
| `npm install` báo lỗi ERESOLVE do `@langchain/community` và `openai` cần 2 phiên bản khác nhau | Cài với `--legacy-peer-deps` |
| Mạng công ty chặn nơi tải model Ollama, và Node không tin chứng chỉ của công ty | Tải model từ Hugging Face. Khai báo chứng chỉ qua `NODE_EXTRA_CA_CERTS`, không tắt kiểm tra SSL |

## 8. Khóa dùng công cụ gì, app dùng công cụ gì

App, kho tài liệu và database chạy trên máy mình. Ba thứ vẫn nằm trên cloud: LLM (Groq, Gemini, Cloudflare), tìm web (Tavily) và trace (LangSmith).

| Trong khóa | Dùng để | Thay bằng | Ghi chú |
|---|---|---|---|
| Google Cloud Storage | Lưu file gốc và kết quả đọc file | Thư mục `data/` và `data/processed/` | |
| Eventarc | Tự ingest khi có file mới | `ingest.js --watch`, dùng `chokidar@4` | Bản 5 của chokidar chỉ có ESM và cần Node 20. Không dùng MinIO vì bản community đã ngừng phát triển |
| Document AI, unstructured, python-docx... | Đọc PDF, DOCX, PPTX, HTML ra text | docling-serve (Docker) | 1 service đọc được mọi loại file, có OCR và tách bảng |
| Vertex AI `text-embedding-004` | Embedding: đổi text thành vector để tìm chunk gần nghĩa với câu hỏi | Ollama `qwen3-embedding:0.6b`, 1024 chiều | Đổi model thì phải tạo lại collection và ingest lại từ đầu |
| Qdrant Cloud | Vector database | Qdrant (Docker) | Cùng API. Muốn lên cloud thì đổi URL, và thêm API key vào `config.js`, `clients.js` |
| FlashRank | Rerank: chấm điểm lại các chunk tìm được, rồi sắp lại theo điểm | MiniLM (`Xenova/ms-marco-MiniLM-L-6-v2`), chạy trong Node | Chỉ dùng để nhận ra câu lạc đề, không dùng để sắp lại chunk. Số đo ở mục 6 |
| Portkey | LLM gateway: tự chuyển model khi lỗi, thử lại | Bifrost (Docker) | Portkey cloud không đăng nhập được bằng tài khoản cá nhân |
| Memorystore | Cache | Redis 8 (Docker) | |
| Cloud SQL | Lưu lịch sử hội thoại | Postgres (Docker) và `PostgresSaver` | Code khóa thực ra dùng MemorySaver, tắt server là mất |
| NeMo Guardrails | Chặn câu lạc đề, jailbreak | NeMo (Docker) | |
| Logfire, LangSmith | Tracing: ghi lại từng bước để biết bước nào chậm hoặc bị lỗi | LangSmith (free tier) | |
| RAGAS, app eval Streamlit | Eval: chấm điểm câu trả lời | DeepEval và code tự viết trong `evals/` | Dùng lại `golden_dataset.json` của khóa |
| FastAPI, Streamlit | API, trang chat | Express và trang HTML | |
| Cloud Run, Cloud Build, VPC | Deploy | Docker Compose (bước 11, không bắt buộc) | |

Hiện nay không tốn tiền, vì chỉ dùng gói miễn phí. Các gói này đều có giới hạn số lần gọi.
