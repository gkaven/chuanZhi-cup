# -*- coding: utf-8 -*-
"""
初始化面试宝典知识库：MySQL 写入样例数据，并按 MySQL 现有行重建 Chroma 向量索引。

索引以 MySQL 为准，脚本可反复执行：每次都会重建两个 collection，
避免旧向量（换模型 / 改文本后维度或内容不一致）残留在库里。
"""
import sys, os, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..'))

from backend.rag.knowledge_base import add_documents, build_index
from backend.utils.db import get_db

SAMPLE_GUIDE = [
    {"topic": "自我介绍", "content": "自我介绍要点：1.简洁有力，控制在2分钟内；2.突出与岗位相关的经历和技能；3.展示个人亮点和成就；4.表达对岗位的热情。"},
    {"topic": "职业规划", "content": "职业规划回答要点：1.短期目标与岗位匹配；2.中期目标体现成长路径；3.长期目标展示抱负；4.说明如何在公司实现目标。"},
    {"topic": "优缺点", "content": "优缺点回答技巧：优点要结合岗位需求举例说明；缺点要选择不影响核心工作的方面，并说明改进措施。"},
    {"topic": "项目经历", "content": "项目经历描述使用STAR法则：Situation(背景)、Task(任务)、Action(行动)、Result(结果)，结果要量化。"},
    {"topic": "离职原因", "content": "离职原因回答原则：不抱怨前公司，聚焦个人成长需求，说明新机会与自身发展的契合度。"},
    {"topic": "薪资期望", "content": "薪资谈判技巧：了解市场行情，给出合理区间，强调自身价值，可适当留有谈判空间。"},
    {"topic": "团队合作", "content": "团队合作题回答要点：举具体案例，说明自己在团队中的角色，如何协调分歧，最终达成目标。"},
    {"topic": "压力处理", "content": "压力处理回答：举例说明如何在高压环境下保持效率，使用时间管理和优先级排序方法。"},
]


def init_guide():
    """表为空时灌入 SAMPLE_GUIDE，然后按表内现有行重建索引。"""
    db = get_db()
    try:
        with db.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS c FROM interview_guide")
            n = cur.fetchone()["c"]
    finally:
        db.close()

    if n:
        print(f"interview_guide 已有 {n} 条，跳过写入")
    else:
        docs = [g["content"] for g in SAMPLE_GUIDE]
        # id 列是 int，样例顺序号直接当主键用
        ids = [str(i + 1) for i in range(len(SAMPLE_GUIDE))]
        metas = [{"topic": g["topic"]} for g in SAMPLE_GUIDE]
        add_documents("interview_guide", docs, ids, metas)
        print(f"interview_guide 已写入: {len(docs)} 条")

    print(f"interview_guide 向量索引已重建: {build_index('interview_guide', rebuild=True)} 条")


def init_questions():
    """题库本来就在 questions 表里，只做向量化。"""
    print(f"questions 向量索引已重建: {build_index('questions', rebuild=True)} 条")


if __name__ == "__main__":
    t0 = time.perf_counter()
    print("初始化知识库向量索引...")
    init_guide()
    init_questions()
    print(f"完成，耗时 {time.perf_counter() - t0:.2f}s")
