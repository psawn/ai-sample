# Claude Code skills

| Skill | Dùng để |
|---|---|
| `code-comments` | Viết, sửa comment trong code và README |
| `cross-review` | Claude và ChatGPT cùng review code, comment, note Notion, game (asset, gameplay, UI/UX) |
| `notion-course-notes` | Biến script khóa học thành note Notion |

## Cài trên máy mới

Claude Code đọc skill ở `~/.claude/skills`, nên phải copy vào đó. Chạy bằng Git Bash, ở thư mục gốc của repo:

```bash
mkdir -p ~/.claude/skills
cp -r claude-skills/{code-comments,cross-review,notion-course-notes} ~/.claude/skills/
```

Mở phiên Claude Code mới, gõ `/` để kiểm tra đã thấy 3 skill.

Cần thêm cho từng skill:

- `cross-review`: Node.js, `npm i -g @openai/codex`, rồi `codex login`. Review video gameplay thì cài thêm `ffmpeg`.
- `notion-course-notes`: Node.js, và kết nối Notion trong Claude.

## Sau khi sửa skill

Skill được sửa ở `~/.claude/skills`. Copy ngược về repo rồi commit:

```bash
cp -r ~/.claude/skills/{code-comments,cross-review,notion-course-notes} claude-skills/
```
