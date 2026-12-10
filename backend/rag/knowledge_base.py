"""
RAG 知识库 — Chroma 向量检索（BGE 中文 embedding），MySQL LIKE 仅作降级路径。
原文仍以 MySQL 为准，向量库只存 id -> 向量；索引由 build_index() 从业务表现有行构建。
"""
import logging
import threading

from backend.config import CHROMA_PATH, EMBED_DEVICE, EMBED_MODEL, RAG_MIN_SCORE
from backend.utils.db import get_db

logger = logging.getLogger(__name__)

# 允许检索的集合 -> (表名, 文本列)
COLLECTIONS = {
    "interview_guide": ("interview_guide", "content"),
    "questions": ("questions", "question_text"),
}

_client = None
_collections = {}
_model = None
_lock = threading.Lock()


def _get_client():
    """Chroma 持久化客户端，进程内只建一次。"""
    global _client
    if _client is None:
        with _lock:
            if _client is None:
                import chromadb
                _client = chromadb.PersistentClient(path=CHROMA_PATH)
                logger.info("Chroma 已连接: %s", CHROMA_PATH)
    return _client


def get_collection(name: str):
    """按集合名取（或建）collection，统一 cosine 距离。"""
    if name not in COLLECTIONS:
        raise ValueError(f"未知集合: {name}")
    if name not in _collections:
        _collections[name] = _get_client().get_or_create_collection(
            name=name, metadata={"hnsw:space": "cosine"})
    return _collections[name]


def _get_model():
    """BGE 模型懒加载单例：首次调用加载，之后复用，不能每个请求重载。"""
    global _model
    if _model is None:
        with _lock:
            if _model is None:
                from sentence_transformers import SentenceTransformer
                _model = SentenceTransformer(EMBED_MODEL, device=EMBED_DEVICE)
                logger.info("embedding 模型已加载: %s device=%s", EMBED_MODEL, EMBED_DEVICE)
    return _model


def encode(texts: list[str]) -> list[list[float]]:
    """归一化编码，文档与查询走同一通道，cosine 距离才能直接换算成相似度。

    不加 BGE 的 query 指令前缀：本库实测无前缀区分度更大
    （自我介绍 0.6369/无关查询 0.3279，加前缀后为 0.6227/0.3899）。
    """
    return _get_model().encode(
        list(texts), batch_size=32, normalize_embeddings=True, show_progress_bar=False
    ).tolist()


def _drop_collection(name: str):
    """删掉同名旧 collection（旧向量的维度/模型可能与当前不一致）。"""
    _collections.pop(name, None)
    try:
        _get_client().delete_collection(name)
        logger.info("已删除旧 collection: %s", name)
    except Exception as e:
        logger.info("collection %s 无需删除: %s", name, e)


def build_index(collection_name: str, rebuild: bool = False) -> int:
    """从 MySQL 现有行重建向量索引，返回写入条数；rebuild 先删旧集合。"""
    if collection_name not in COLLECTIONS:
        raise ValueError(f"未知集合: {collection_name}")
    table, col = COLLECTIONS[collection_name]
    extra = ", topic" if table == "interview_guide" else ""
    db = get_db()
    try:
        with db.cursor() as cur:
            cur.execute(f"SELECT id{extra}, {col} AS text FROM {table} ORDER BY id")
            rows = [r for r in cur.fetchall() if (r["text"] or "").strip()]
    finally:
        db.close()

    if rebuild:
        _drop_collection(collection_name)
    if not rows:
        logger.warning("集合 %s 在 MySQL 中没有可索引的文本", collection_name)
        return 0

    prefix = "q" if table == "questions" else "g"
    get_collection(collection_name).upsert(
        ids=[f"{prefix}_{r['id']}" for r in rows],
        documents=[r["text"] for r in rows],
        embeddings=encode([r["text"] for r in rows]),
        metadatas=[{"source_type": collection_name, "topic": r.get("topic") or ""} for r in rows],
    )
    return len(rows)


def search_scored(collection_name: str, query: str, n_results: int = 3) -> list[dict]:
    """向量召回，score = 1 - cosine 距离，低于阈值的丢弃。"""
    coll = get_collection(collection_name)
    total = coll.count()
    if total == 0:
        raise RuntimeError(f"collection {collection_name} 为空，请先执行 init_kb")
    res = coll.query(
        query_embeddings=encode([query]),
        n_results=min(max(n_results * 4, 10), total),
        include=["documents", "metadatas", "distances"],
    )
    ids = (res.get("ids") or [[]])[0]
    docs = (res.get("documents") or [[]])[0]
    metas = (res.get("metadatas") or [[]])[0]
    dists = (res.get("distances") or [[]])[0]
    hits = [
        {"id": i, "content": d, "topic": (m or {}).get("topic", ""), "score": round(1 - float(s), 4)}
        for i, d, m, s in zip(ids, docs, metas, dists)
    ]
    return [h for h in hits if h["score"] >= RAG_MIN_SCORE][:n_results]


def _like_search(collection_name: str, query: str, n_results: int) -> list[str]:
    """降级路径：改造前的 LIKE 子串匹配，只取查询前 20 字。"""
    table, col = COLLECTIONS[collection_name]
    keyword = f"%{query[:20]}%"
    db = get_db()
    try:
        with db.cursor() as cur:
            cur.execute(f"SELECT {col} FROM {table} WHERE {col} LIKE %s LIMIT %s", (keyword, n_results))
            rows = cur.fetchall()
            return [r[col] for r in rows] if rows else []
    except Exception:
        logger.exception("降级 LIKE 检索也失败 collection=%s query=%s", collection_name, query)
        return []
    finally:
        db.close()


def search(collection_name: str, query: str, n_results: int = 3) -> list[str]:
    """对外签名不变：走向量检索，异常或全部低于阈值时回落 MySQL LIKE。"""
    query = (query or "").strip()
    if collection_name not in COLLECTIONS:
        logger.warning("未知集合 %s，返回空结果", collection_name)
        return []
    if not query:
        return []
    try:
        hits = search_scored(collection_name, query, n_results)
        if hits:
            logger.debug("向量命中 top1=%s score=%s", hits[0]["id"], hits[0]["score"])
            return [h["content"] for h in hits]
        logger.debug("向量分数均低于 %.2f，降级 LIKE: %s", RAG_MIN_SCORE, query)
    except Exception as e:
        logger.warning(
            "向量检索不可用，降级 MySQL LIKE：collection=%s query=%s 原因=%s",
            collection_name, query, e,
        )
    return _like_search(collection_name, query, n_results)


def keyword_search(collection_name: str, query: str, n_results: int = 3) -> list[str]:
    """公开的关键词检索入口：语义与 _like_search 完全一致，供 /api/rag/search 的 mode=keyword 使用。"""
    return _like_search(collection_name, query, n_results)


def add_documents(collection_name: str, docs: list[str], ids: list[str], metadatas: list[dict] = None):
    """写入面试宝典表 interview_guide。

    questions 集合不走这里：题库本身就在 questions 表里，索引由 build_index 从该表构建。
    """
    if collection_name != "interview_guide":
        raise ValueError(f"add_documents 只支持 interview_guide，收到: {collection_name}")
    db = get_db()
    try:
        with db.cursor() as cur:
            for i, doc in enumerate(docs):
                meta = (metadatas or [{}])[i]
                cur.execute(
                    "INSERT IGNORE INTO interview_guide (id, category, topic, content) VALUES (%s,%s,%s,%s)",
                    (ids[i], meta.get("category", ""), meta.get("topic", ""), doc)
                )
        db.commit()
    finally:
        db.close()
