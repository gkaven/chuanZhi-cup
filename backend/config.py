from dotenv import load_dotenv
import os

load_dotenv()

DB_HOST = os.getenv("DB_HOST", "127.0.0.1")
DB_PORT = int(os.getenv("DB_PORT", 3306))
DB_USER = os.getenv("DB_USER", "root")
DB_PASSWORD = os.getenv("DB_PASSWORD", "")
DB_NAME = os.getenv("DB_NAME", "interview_assistant")

REDIS_HOST = os.getenv("REDIS_HOST", "127.0.0.1")
REDIS_PORT = int(os.getenv("REDIS_PORT", 6379))

JWT_SECRET = os.getenv("JWT_SECRET", "change_me")
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", 2))

KIMI_API_KEY = os.getenv("LLM_API_KEY")
KIMI_BASE_URL = os.getenv("LLM_BASE_URL", "https://code.newcli.com/droid/super")
KIMI_MODEL = os.getenv("LLM_MODEL", "claude-opus-4-7")

# 向量库：相对路径一律按仓库根解析，避免 uvicorn / 脚本启动目录不同而各写一份
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROMA_PATH = os.getenv("CHROMA_PATH", "./data/chroma")
if not os.path.isabs(CHROMA_PATH):
    CHROMA_PATH = os.path.join(_ROOT, CHROMA_PATH)

EMBED_MODEL = os.getenv("EMBED_MODEL", "BAAI/bge-small-zh-v1.5")
EMBED_DEVICE = os.getenv("EMBED_DEVICE", "cpu")
# 相似度阈值：实测正例 0.61~0.72、无关查询 0.33~0.42，取 0.5 留出间隔
RAG_MIN_SCORE = float(os.getenv("RAG_MIN_SCORE", 0.5))

XUNFEI_APP_ID = os.getenv("XUNFEI_APP_ID")
XUNFEI_SECRET_KEY = os.getenv("XUNFEI_SECRET_KEY")
