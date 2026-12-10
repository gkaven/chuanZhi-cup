from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.api.auth import current_user
from backend.rag.knowledge_base import COLLECTIONS, search
from backend.utils.db import get_db

router = APIRouter()

MAX_N_RESULTS = 20


class SearchIn(BaseModel):
    query: str
    collection: Optional[str] = "interview_guide"
    n_results: Optional[int] = 3


@router.get("/rag/collections")
def list_collections(user_id: int = Depends(current_user)):
    """列出可检索的集合，供前端下拉使用。"""
    return {
        "collections": [
            {"name": name, "table": table, "field": field}
            for name, (table, field) in COLLECTIONS.items()
        ]
    }


@router.post("/rag/search")
def rag_search(data: SearchIn, user_id: int = Depends(current_user)):
    """知识库检索测试入口：登录用户均可调用。"""
    query = (data.query or "").strip()
    if not query:
        raise HTTPException(status_code=400, detail="query 不能为空")
    collection = data.collection or "interview_guide"
    if collection not in COLLECTIONS:
        raise HTTPException(status_code=400, detail=f"未知集合: {collection}")
    n = data.n_results if isinstance(data.n_results, int) else 3
    n = max(1, min(n, MAX_N_RESULTS))
    results = search(collection, query, n)
    return {
        "query": query,
        "collection": collection,
        "count": len(results),
        "results": results,
    }


@router.get("/questions")
def list_questions(page: int = 1, size: int = 100, keyword: Optional[str] = None,
                   user_id: int = Depends(current_user)):
    """题库只读列表：所有登录用户可用，增删仍走 /api/admin/questions（管理员）。"""
    page = max(1, page)
    size = max(1, min(size, 200))
    where, params = "", []
    if keyword:
        where = "WHERE question_text LIKE %s"
        params.append(f"%{keyword}%")
    db = get_db()
    try:
        with db.cursor() as cur:
            cur.execute(
                f"SELECT id, category, difficulty, question_text, answer_text, source "
                f"FROM questions {where} ORDER BY id DESC LIMIT %s,%s",
                (*params, (page - 1) * size, size)
            )
            items = cur.fetchall()
            cur.execute(f"SELECT COUNT(*) AS total FROM questions {where}", tuple(params))
            total = cur.fetchone()["total"]
        return {"items": items, "total": total, "page": page}
    finally:
        db.close()
