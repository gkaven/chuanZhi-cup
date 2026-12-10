# -*- coding: utf-8 -*-
"""
RAG 离线评测：5 组固定查询 × 两个集合，打印 top3 原文与相似度分数。

用法：.venv\\Scripts\\python.exe -m backend.rag.eval_rag
需要 MySQL 可用（索引从表里构建），不需要启动 FastAPI。
"""
import sys, os, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..'))

# Windows 控制台默认 GBK，会把中文与 ✓/✗ 变成乱码或直接抛 UnicodeEncodeError
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

from backend.config import CHROMA_PATH, EMBED_MODEL, RAG_MIN_SCORE
from backend.rag.knowledge_base import build_index, encode, search_scored

COLLECTIONS = ("interview_guide", "questions")
K = 3

# (查询, 期望集合, 期望 top1 topic；None 表示应低分拒答)
CASES = [
    ("怎么回答自我介绍？", "interview_guide", "自我介绍"),
    ("面试官问我的缺点怎么答", "interview_guide", "优缺点"),
    ("word2vec 负采样", "questions", "word2vec"),
    ("你未来五年的职业规划", "interview_guide", "职业规划"),
    ("今天天气怎么样", None, None),
]


def build_all():
    print("=== 首次构建索引（含 embedding 模型加载）===")
    t_all = time.perf_counter()
    for name in COLLECTIONS:
        t = time.perf_counter()
        n = build_index(name, rebuild=True)
        print(f"  {name}: {n} 条, {time.perf_counter() - t:.2f}s")
    print(f"  索引构建总耗时: {time.perf_counter() - t_all:.2f}s")
    print(f"  Chroma 目录: {CHROMA_PATH} | 模型: {EMBED_MODEL} | 阈值 RAG_MIN_SCORE={RAG_MIN_SCORE}")


def run():
    build_all()
    cold = time.perf_counter()
    encode(["预热"])
    print(f"=== 检索评测（模型预热 {time.perf_counter() - cold:.2f}s）===")

    stats, verdicts = [], []
    for i, (query, want_coll, want_topic) in enumerate(CASES, 1):
        print(f"\n[{i}] 查询：{query}")
        print(f"    期望：集合 {want_coll or '无'} / topic {want_topic or '无（应拒答）'}")
        top1_all = {}
        for name in COLLECTIONS:
            t = time.perf_counter()
            hits = search_scored(name, query, K)
            dt = (time.perf_counter() - t) * 1000
            stats.append(dt)
            print(f"    -- {name} ({dt:.1f}ms) --")
            if not hits:
                print("      （无命中：全部低于阈值）")
            for rank, h in enumerate(hits, 1):
                text = h["content"].replace("\n", " ")[:48]
                print(f"      #{rank} score={h['score']:.4f} [{h['topic'] or '-'}] {text}")
            if hits:
                top1_all[name] = hits[0]

        if want_topic is None:
            ok = all(h["score"] < RAG_MIN_SCORE for h in top1_all.values())
            verdicts.append(ok)
            print(f"    => {'拒答正确 ✓' if ok else '拒答失败 ✗（有集合超过阈值）'}")
            continue
        best = top1_all.get(want_coll)
        # questions 集合没有 topic 元数据（题目本身就是 topic），所以断言命中 topic 或正文任一字段
        want = want_topic.strip().lower()
        hit_topic = bool(best) and want in (best["topic"] or "").lower()
        hit_content = bool(best) and want in best["content"].lower()
        ok = hit_topic or hit_content
        verdicts.append(ok)
        where = "topic" if hit_topic else ("正文" if hit_content else "无")
        print(f"    => {'命中 ✓' if ok else '未命中 ✗'} (匹配字段={where}, top1 topic={best['topic'] if best else '无'}, "
              f"score={best['score'] if best else '-'})")

    print(f"\n=== 汇总 ===")
    print(f"  通过 {sum(verdicts)}/{len(verdicts)}")
    print(f"  单次检索耗时: min={min(stats):.1f}ms avg={sum(stats)/len(stats):.1f}ms max={max(stats):.1f}ms")


if __name__ == "__main__":
    run()
