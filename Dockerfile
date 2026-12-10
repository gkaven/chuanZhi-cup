# 章鱼面试助手 · 后端镜像
# 两个刻意的设计：不 COPY .env（密钥只通过 compose 的 env_file 注入，不进镜像层）；
#   把 embedding 模型烤进镜像并置离线变量（否则容器首次检索会联网拉 95MB 模型，
#   无网或被墙的机器上会卡住再静默降级成 MySQL LIKE，表现出来像检索不准）
FROM python:3.11-slim

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    HF_HOME=/app/.hf

COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY backend/ ./backend/
COPY data/ ./data/

# 本地模型目录由 scripts/prepare_model.ps1 从本机 HuggingFace 缓存复制而来（不进 git）
COPY models/bge-small-zh-v1.5/ ./models/bge-small-zh-v1.5/
ENV EMBED_MODEL=/app/models/bge-small-zh-v1.5 \
    EMBED_DEVICE=cpu

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/docs', timeout=3)" || exit 1

CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8001"]