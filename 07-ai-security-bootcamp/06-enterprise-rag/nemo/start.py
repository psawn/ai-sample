# Lệnh khởi động của container nemo (docker-compose.yml gọi file này).
#
# 1. Gộp CA công ty vào CA mặc định của Python. CA là chứng chỉ gốc, dùng để kiểm tra kết nối HTTPS.
#    Mạng công ty ký lại mọi kết nối HTTPS bằng CA riêng.
#    Hiện chưa cần CA này: NeMo gọi LLM qua Bifrost và embed bằng Ollama, không gọi thẳng ra internet.
#    Đổi model embedding sang Gemini thì cần. Thiếu CA đó thì gọi Gemini báo CERTIFICATE_VERIFY_FAILED.
# 2. Bật NeMo server.
# 3. Gửi thử "hello" để NeMo embed các câu mẫu trong rails.co ngay lúc khởi động.
#    Mặc định NeMo chờ tin nhắn đầu tiên mới embed. Nếu lúc đó Ollama đang tắt, mọi tin nhắn sau đều lỗi,
#    kể cả khi Ollama đã chạy lại.
# Bước nào thất bại thì thoát với mã 1, để Docker khởi động lại container và thử từ đầu.

import glob
import json
import os
import signal
import subprocess
import sys
import time
import urllib.request

import certifi

CA_FILE = "/tmp/ca.pem"
SERVER_URL = "http://127.0.0.1:8000"

with open(CA_FILE, "wb") as out:
    # /certs trống (máy không ở mạng công ty) thì file chỉ chứa CA mặc định.
    for path in [certifi.where(), *glob.glob("/certs/*.pem")]:
        with open(path, "rb") as ca:
            out.write(ca.read() + b"\n")

server = subprocess.Popen(
    ["nemoguardrails", "server", "--config", "/config", "--port", "8000"],
    env={
        **os.environ,
        "SSL_CERT_FILE": CA_FILE,
        # Chỉ dùng khi đổi model embedding sang Gemini. NeMo đọc key của model embedding từ OPENAI_API_KEY.
        "OPENAI_API_KEY": os.environ.get("GEMINI_API_KEY", ""),
    },
)
# docker stop gửi SIGTERM cho file này. Không chuyển tiếp thì Docker phải chờ 10 giây rồi mới tắt được.
signal.signal(signal.SIGTERM, lambda *_: server.terminate())


def wait_until_ready():
    for _ in range(60):
        try:
            urllib.request.urlopen(f"{SERVER_URL}/v1/health", timeout=2)
            return
        except OSError:
            time.sleep(1)
    raise RuntimeError("NeMo server không khởi động được sau 60 lần thử")


def warm_up():
    body = {
        "model": "groq/openai/gpt-oss-120b",  # trùng với model main trong config.yml
        "messages": [{"role": "user", "content": "hello"}],
        "guardrails": {"config_id": "enterprise-rag"},
    }
    request = urllib.request.Request(
        f"{SERVER_URL}/v1/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        reply = json.load(response)["choices"][0]["message"]["content"]
    # "hello" là câu mẫu của intent chào hỏi, nên câu trả lời đúng phải mở đầu bằng "[DIALOG]".
    if not reply.startswith("[DIALOG] "):
        raise RuntimeError(f"NeMo trả lời sai khi gửi thử: {reply}")


try:
    wait_until_ready()
    warm_up()
    print("NeMo đã embed xong câu mẫu, sẵn sàng nhận tin nhắn.", flush=True)
except Exception as error:
    print(f"Khởi động NeMo thất bại: {error}", flush=True)
    server.terminate()
    sys.exit(1)

sys.exit(server.wait())
