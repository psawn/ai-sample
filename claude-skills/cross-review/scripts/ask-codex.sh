#!/usr/bin/env bash
# Gửi 1 prompt cho ChatGPT qua Codex CLI (chỉ đọc, không sửa file), lưu câu trả lời cuối ra file.
#
# Cách dùng: ask-codex.sh <prompt-file> <output-file> [workdir] [ảnh...]
#   prompt-file : file markdown chứa prompt (tránh lỗi quoting khi prompt dài)
#   output-file : nơi lưu câu trả lời cuối của Codex
#   workdir     : thư mục Codex làm việc (repo chứa file cần review). Mặc định: thư mục hiện tại
#   ảnh         : các file PNG/JPG/WebP gửi kèm (screenshot, sprite, contact sheet). Có ảnh thì phải ghi cả workdir
#
# Log đầy đủ (kể cả lỗi hết hạn mức) ghi vào <output-file>.log

set -u
PROMPT_FILE="$1"
OUTPUT_FILE="$2"
WORKDIR="${3:-$(pwd)}"
LOG_FILE="${OUTPUT_FILE}.log"
shift $(( $# < 3 ? $# : 3 ))

IMAGE_ARGS=()
for img in "$@"; do
  if [ ! -f "$img" ]; then
    echo "LỖI: không thấy ảnh: $img" >&2
    exit 5
  fi
  IMAGE_ARGS+=("--image=$(realpath "$img")")
done

if ! command -v codex >/dev/null 2>&1; then
  echo "LỖI: chưa cài Codex CLI. Chạy: npm i -g @openai/codex" >&2
  exit 2
fi
if ! codex login status >/dev/null 2>&1; then
  echo "LỖI: Codex chưa đăng nhập. User cần tự chạy: codex login" >&2
  exit 3
fi
if [ ! -f "$PROMPT_FILE" ]; then
  echo "LỖI: không thấy prompt file: $PROMPT_FILE" >&2
  exit 4
fi

mkdir -p "$(dirname "$OUTPUT_FILE")"
# Chạy lại cùng 1 vòng: còn file cũ thì viewer hiện "xong" với câu trả lời cũ.
rm -f "$OUTPUT_FILE"

codex exec \
  --sandbox read-only \
  --skip-git-repo-check \
  -C "$WORKDIR" \
  -o "$OUTPUT_FILE" \
  ${IMAGE_ARGS[@]+"${IMAGE_ARGS[@]}"} \
  - < "$PROMPT_FILE" > "$LOG_FILE" 2>&1
STATUS=$?

if [ $STATUS -ne 0 ] || [ ! -s "$OUTPUT_FILE" ]; then
  echo "LỖI: codex exec thất bại (exit $STATUS). 20 dòng cuối của log:" >&2
  tail -20 "$LOG_FILE" >&2
  if grep -qiE "usage limit|rate limit|quota" "$LOG_FILE"; then
    echo "→ Có vẻ đã hết hạn mức Codex của gói ChatGPT. Chờ hạn mức hồi hoặc chuyển sang OpenAI API key." >&2
  fi
  exit 1
fi

echo "OK: đã lưu câu trả lời của Codex vào $OUTPUT_FILE"
