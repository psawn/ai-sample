# Claude Code skills

| Skill | Dùng để |
|---|---|
| `code-comments` | Viết, sửa comment trong code và README |
| `cross-review` | Claude và ChatGPT cùng review code, comment, note Notion, game (asset, gameplay, UI/UX) |
| `notion-course-notes` | Biến script khóa học thành note Notion |

## Cài trên máy mới

Claude Code đọc skill ở `~/.claude/skills`, nên phải copy vào đó. Chạy bằng Git Bash:

```bash
git clone -b upgrade/langchain-v1 https://github.com/psawn/ai-sample.git   # đã clone rồi thì git pull
cd ai-sample
mkdir -p ~/.claude/skills
cp -r claude-skills/{code-comments,cross-review,notion-course-notes} ~/.claude/skills/
```

Mở phiên Claude Code mới, gõ `/` để kiểm tra đã thấy 3 skill.

Cần thêm cho từng skill:

- `cross-review`: Node.js, `npm i -g @openai/codex`, rồi `codex login`. Review video gameplay thì cài thêm `ffmpeg`.
- `notion-course-notes`: Node.js, và kết nối Notion trong Claude.

## Cách dùng

Nhắn yêu cầu bình thường, Claude tự chọn skill phù hợp. Muốn gọi đích danh thì gõ `/tên-skill` rồi viết yêu cầu phía sau.

### code-comments

- "Viết lại comment file `cache.js` cho dễ hiểu"
- "Comment dài quá, rút gọn giúp"
- "Review comment file này": một agent Claude khác chấm lại, tốn thêm token.

### cross-review

- "Cho ChatGPT xem code file `graph.js`"
- "2 bên cùng review comment file này"
- "2 bên cùng xem note Notion này: <link trang>"
- "2 bên review sprite `hero.png`, đặt cạnh các sprite đang có"
- "2 bên so sánh gameplay 2 bản này: `a.mp4`, `b.mp4`"
- "2 bên review UI/UX màn hình shop, ảnh ở `screenshots/`"

Trình duyệt tự mở trang theo dõi 2 bên tranh luận. Xong thì trang hiện báo cáo và phần so sánh cũ/mới. Bạn đồng ý thì Claude mới sửa file.

Review game thì nên nói thêm thể loại, nền tảng và người chơi nhắm tới. So sánh 2 bản thì quay cùng màn, cùng tình huống.

### notion-course-notes

- "Đưa script này vào Notion" (dán script hoặc gửi file kèm theo)
- "Update vào note Notion giúp", sau khi hỏi đáp xong một khái niệm
- "Note này phẳng quá, viết lại cho dễ hiểu: <link trang>"

Máy mới chưa có memory về các trang note, nên lần đầu hãy gửi kèm link trang.

## Sau khi sửa skill

Skill được sửa ở `~/.claude/skills`. Đứng ở thư mục gốc của repo, copy ngược về rồi commit:

```bash
cp -r ~/.claude/skills/{code-comments,cross-review,notion-course-notes} claude-skills/
```
