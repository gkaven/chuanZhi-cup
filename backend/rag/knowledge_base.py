"""
RAG 知识库 — 基于 MySQL 的关键词检索（当前未引入向量检索）
检索直连业务表，不另外维护向量集合。
"""
import logging

from backend.utils.db import get_db

logger = logging.getLogger(__name__)

# 允许检索的集合 -> (表名, 文本列)
COLLECTIONS = {
    "interview_guide": ("interview_guide", "content"),
    "questions": ("questions", "question_text"),
}


def add_documents(collection_name: str, docs: list[str], ids: list[str], metadatas: list[dict] = None):
    """写入面试宝典表 interview_guide。

    questions 集合不走这里：题库本身就在 questions 表里，检索时直连该表，
    再导入一次只会造成重复数据。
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


def search(collection_name: str, query: str, n_results: int = 3) -> list[str]:
    """MySQL LIKE 关键词检索，返回命中的文本列表。"""
    if collection_name not in COLLECTIONS:
        logger.warning("未知集合 %s，返回空结果", collection_name)
        return []
    table, col = COLLECTIONS[collection_name]
    # 取查询词前 20 字做关键词匹配
    keyword = f"%{(query or '').strip()[:20]}%"
    db = get_db()
    try:
        with db.cursor() as cur:
            cur.execute(f"SELECT {col} FROM {table} WHERE {col} LIKE %s LIMIT %s", (keyword, n_results))
            rows = cur.fetchall()
            return [r[col] for r in rows] if rows else []
    except Exception:
        logger.exception("检索失败 collection=%s query=%s", collection_name, query)
        return []
    finally:
        db.close()
