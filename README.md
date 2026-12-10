# 章鱼面试助手（chuanzhibei）

一个面向大学生求职场景的**面试辅助 Web 应用**：用户在一个对话入口里发消息、传文件，后端先判断意图，再把请求分发给对应的处理模块（简历评估、面试录音分析、面试题生成、求职信、薪资参考、职业规划），处理过程通过 SSE 实时推送回前端。

> 阅读提示：本文的每一句技术描述都对应仓库里的真实代码。第 8 节列出了「装了但没用到」「写了但跑不通」的地方，**建议先看那一节再动手部署**，否则很容易按想象去搭环境。

---

## 1. 项目简介

一句话：**一个带文件上传、能流式输出、有账号体系和管理后台的面试辅导工具**，业务逻辑几乎全部沉淀在「组装 prompt → 调大模型 → 解析 JSON → 落库」这条链路上。

它解决什么问题：

| 用户痛点 | 本项目的做法 |
| --- | --- |
| 简历写得好不好，自己看不出来 | 规则检查（完整性）+ 字符级 TF-IDF 查重 + 大模型逐项打分，产出结构化报告 |
| 面试完不知道哪里答得差 | 上传录音 → 讯飞转写（带角色分离）→ 大模型拆问答对 → 逐题评估 → 综合评分 |
| 不知道会被问什么 | 按简历内容生成 10 道题（基础 5 / 项目 3 / 综合 2） |
| 求职信、薪资谈判、职业规划没思路 | 三个独立的文本生成模块 |

技术形态上它是一个**前后端分离的单体应用**：

- 后端：FastAPI，5 个 router，无 ORM（直接写 SQL），无任务队列；
- 前端：React 19 + TypeScript + Vite 的单页应用，路由 8 个页面，暗色 antd 主题；
- 依赖服务：MySQL（业务数据 + 知识库表）、Redis（会话热缓存）、讯飞开放平台（语音转写）、一个 OpenAI 兼容的大模型端点。

> 关于「智能」的边界，必须先说清楚：**"意图识别"是一次普通的大模型 JSON 调用**（`backend/agents/master_agent.py`，temperature=0.1，max_tokens=50），识别失败会退化成按附件后缀猜。系统里没有规划器、没有工具调用循环、没有状态机编排。

---

## 2. 核心功能

### 2.1 对话入口与意图路由

- `POST /api/chat` 接受 `{session_id?, message, attachments?}`，返回 `text/event-stream`。
- 先调 `detect_intent()` 拿 `{intent, confidence}`，支持 7 种意图：`resume_eval` / `audio_analysis` / `question_gen` / `cover_letter` / `salary_negotiation` / `career_plan` / `chat`。
- 前端能看到"思考过程"，是因为后端把每一步都当事件推了出去：

```text
data: {"type":"routing","agent":"resume_eval","message":"意图识别完成：resume_eval（置信度 95%）"}
data: {"type":"progress","step":"parsing","agent":"resume_eval","message":"解析简历文件内容..."}
data: {"type":"result","report":{...},"message":"简历评估完成，综合评分：82分"}
data: [DONE]
```

- 会话 ID 通过响应头 `X-Session-Id` 回传；不传就由后端 `uuid4()` 生成。
- 历史消息双写：Redis 键 `session:{user_id}:{session_id}`（`setex` 7 天，只留最近 20 条）+ MySQL `sessions` 表（留最近 50 条）。

### 2.2 简历评估

实现在 `backend/agents/resume_agent.py`，三段式：

1. **规则评估**（第 86–92 行）：用关键字命中率判断"姓名/联系方式/教育经历/工作经历/技能"五项是否存在，缺项计入 `missing`，算出完整性得分。
2. **查重**（第 24–48 行）：从 `resume_templates` 表取最多 500 份模板文本，与当前简历一起做 `TfidfVectorizer(analyzer="char", ngram_range=(2,3))` + 余弦相似度，`max_sim > 0.8` 判为套模板。**注意这是字符 n-gram 的 TF-IDF，不是语义相似度**。
3. **大模型评估**：把简历前 3000 字丢给模型，要求返回 `{score, completeness, format, ai_suggestions}`；JSON 解析失败时用规则分兜底，并在建议里写明失败原因。

结果写入 `eval_reports`（`report_type='resume_eval'`），返回体带 `report_id` 供前端跳转报告页。

### 2.3 面试录音分析

实现在 `backend/agents/audio_agent.py`，是全项目最重的一条链路（243 行）：

1. **文件级去重**：对音频算 MD5，用 `JSON_EXTRACT(report_json,'$.file_hash')` 在 `eval_reports` 里查历史报告，命中直接返回并标记 `cached: true`。
2. **语音转写**：调讯飞「录音文件转写」REST 接口（`https://raasr.xfyun.cn/v2/api`），签名是 `md5(appid+ts)` 再过 `hmac-sha1(secret)` 做 base64；请求带 `roleType=1` 开启角色分离，轮询拉取结果。
3. **角色标注**：解析 `lattice → json_1best → st.rl`，按讯飞约定把角色编号 0/2/4 记为「面试官」，其余记为「求职者」，拼成 `【面试官】…` 形式的分行文本。
4. **问答分离**：把带角色标注的全文交给大模型，要它输出 `{"qa_pairs":[{"question","answer"}]}`；这一步失败不阻断流程，会用空列表继续。
5. **逐题评估**：每题先查知识库拿参考上下文，再让模型返回 `{accuracy, score, reference, suggestion}`；同时把题目去重后写入 `questions` 表（`source='audio_user_{user_id}'`）。
6. **综合评分**：先算各题平均分，再让模型给出 `{overall_score, strengths, improvements, summary}`，最终入库。

### 2.4 面试题生成

`backend/agents/question_agent.py`：取简历前 2000 字 + 知识库检索结果前 1000 字组 prompt，按「基础 5 题 / 项目 3 题 / 综合 2 题」生成，返回 `{target_position, questions:[{type,difficulty,question,key_points}]}`。

### 2.5 三个文本生成模块

`backend/agents/extra_agents.py`，共同点是都有 `try/except` 兜底，失败时返回带错误信息的占位结构而不是抛异常：

- `cover_letter()` → Markdown 求职信（temperature=0.7）；
- `salary_negotiation()` → `{market_range, strategy, talking_points, notes}`；
- `career_plan()` → `{short_term, mid_term, long_term, action_items}`。

### 2.6 账号与权限

- 注册/登录：`bcrypt` 之外的 `sha256_crypt`（passlib）哈希密码，JWT HS256 签发，默认有效期 2 小时（`JWT_EXPIRE_HOURS`）。
- `current_user` 依赖把 token 里的 `sub` 还原成 `user_id`；`require_admin` 再查一次 `users.role` 是否为 `admin`。
- 管理后台能力：题库增删查、用户列表、改角色、统计面板（用户数/报告数/题量/各类型报告数/平均分）。

### 2.7 前端页面

| 路由 | 页面文件 | 作用 |
| --- | --- | --- |
| `/`（未登录） | `frontend/src/pages/Landing.tsx` | 落地页 |
| `/login` | `frontend/src/pages/Login.tsx` | 注册 + 登录 |
| `/`（已登录） | `frontend/src/pages/Chat.tsx` | 主对话页，593 行，含文件上传、思考流、快捷指令 |
| `/report/:id` | `frontend/src/pages/Report.tsx` | 报告详情 |
| `/admin` | `frontend/src/pages/Admin.tsx` | 题库/用户/统计 |
| `/profile` | `frontend/src/pages/Profile.tsx` | 个人中心与历史报告 |
| `/knowledge` | `frontend/src/pages/KnowledgeBase.tsx` | 知识库浏览与检索（管理员可见增删按钮） |
| `/interview-sim` | `frontend/src/pages/InterviewSim.tsx` | 模拟面试（5 道固定题，逐题调用 `/api/chat` 打分） |

---

## 3. 技术栈

### 后端

| 领域 | 选型 | 版本/说明 |
| --- | --- | --- |
| Web 框架 | FastAPI + uvicorn | 依赖见 `Dockerfile` |
| 数据库访问 | PyMySQL | `DictCursor` + `utf8mb4`，手写 SQL，无 ORM（`backend/utils/db.py`） |
| 缓存 | redis-py | 连接池，`decode_responses=True` |
| 认证 | python-jose + passlib | JWT HS256 / `sha256_crypt` |
| 大模型 | openai SDK | 自定义 `base_url`，默认模型 `claude-opus-4-7` |
| 文件解析 | pdfplumber、python-docx | PDF / DOCX / TXT / MD |
| 查重 | scikit-learn | 字符级 TF-IDF + 余弦相似度 |
| 语音 | requests | 直接调讯飞 REST，没用官方 SDK |
| 配置 | python-dotenv | 启动时 `load_dotenv()` |

### 前端

`react@^19.2.6`、`react-dom`、`antd@^6.4.3` + `@ant-design/icons`、`axios@^1.16.1`、`react-router-dom@^7.15.1`、`react-markdown@^10.1.0`、`framer-motion@^12.40.0`；构建用 `vite@^8.0.12` + `typescript@~6.0.2`（以上均取自 `frontend/package.json`）。

### 运行时

MySQL 8.0 / Redis 7 / Python 3.10（`Dockerfile` 的 `FROM python:3.10-slim`）/ Node 20。

---

## 4. 系统架构

### 4.1 请求流程

```text
浏览器（React SPA :5173）
   │  fetch + ReadableStream 读 SSE
   ▼
FastAPI（uvicorn :8001）
   ├─ /api/auth    注册 / 登录 / 当前用户      → MySQL users
   ├─ /api/upload  简历、录音落盘             → data/uploads/
   ├─ /api/chat    意图识别 → 分发 → SSE 推送
   │     ├─ resume_eval        → resume_agent   → MySQL resumes / eval_reports
   │     ├─ audio_analysis     → audio_agent    → 讯飞 REST → MySQL eval_reports / questions
   │     ├─ question_gen       → question_agent → 知识库检索 + LLM
   │     ├─ cover_letter       → extra_agents
   │     ├─ salary_negotiation → extra_agents
   │     ├─ career_plan        → extra_agents
   │     └─ chat               → 直接对话（带最近 10 条历史）
   ├─ /api/report  报告详情 / 历史列表
   └─ /api/admin   题库 / 用户 / 统计（需 admin）
   ▼
MySQL（7 张业务表）+ Redis（会话缓存）
```

### 4.2 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/` | 健康检查，返回 `{"status":"ok"}` |
| POST | `/api/auth/register` | 注册 |
| POST | `/api/auth/login` | 登录，返回 `access_token` + `username` |
| GET | `/api/auth/me` | 当前用户信息 |
| POST | `/api/chat` | 主入口，SSE 流式响应 |
| GET | `/api/sessions` | 会话列表（最多 20 条） |
| GET | `/api/sessions/{id}` | 会话消息 |
| DELETE | `/api/sessions/{id}` | 删除会话（同时清 Redis） |
| POST | `/api/upload/resume` | 上传简历并立即解析入库 |
| POST | `/api/upload/audio` | 上传录音，仅落盘 |
| GET | `/api/report/{id}` | 报告详情 |
| GET | `/api/reports` | 报告列表（最多 20 条） |
| GET | `/api/questions` | 题库只读列表（登录用户即可，供知识库页浏览） |
| POST | `/api/rag/search` | 知识库检索测试，返回关键词命中的文本列表 |
| GET | `/api/rag/collections` | 可检索的集合列表 |
| GET/POST/DELETE | `/api/admin/questions` | 题库管理（仅管理员） |
| GET/PATCH | `/api/admin/users` | 用户列表 / 改角色 |
| GET | `/api/admin/analytics` | 统计面板 |

### 4.3 数据表（按代码里的 SQL 反推）

| 表 | 关键字段 | 被谁用 |
| --- | --- | --- |
| `users` | `id, username, email, password_hash, role, created_at` | `backend/api/auth.py`、`backend/api/admin.py` |
| `resumes` | `id, user_id, file_path, parsed_content, created_at` | `backend/api/upload.py`、`backend/agents/resume_agent.py` |
| `eval_reports` | `id, user_id, resume_id, report_type, report_json, score, created_at` | 三个 agent + `backend/api/report.py` |
| `sessions` | `id, user_id, session_id, messages_json, created_at` | `backend/api/chat.py` |
| `questions` | `id, category, difficulty, question_text, answer_text, source, created_at` | `backend/api/admin.py`、`backend/agents/audio_agent.py` |
| `interview_guide` | `id(varchar), category, topic, content` | `backend/rag/knowledge_base.py` |
| `resume_templates` | `id, parsed_text` | `backend/agents/resume_agent.py`（查重） |

两个隐含约束：`eval_reports.report_json` 要能走 `JSON_EXTRACT`（MySQL 5.7+）；`sessions` 上要有 `(user_id, session_id)` 或 `session_id` 的唯一索引，否则 `chat.py` 里的 `ON DUPLICATE KEY UPDATE` 永远命中不到重复键。

---

## 5. 目录结构

```text
chuanzhibei/
├── backend/
│   ├── main.py                 FastAPI 实例、CORS、5 个 router 挂载
│   ├── config.py               全部环境变量读取处
│   ├── agents/                 6 个能力模块（代码里叫 agent，实为普通函数模块）
│   │   ├── master_agent.py     意图识别
│   │   ├── resume_agent.py     简历评估（规则 + 查重 + LLM）
│   │   ├── audio_agent.py      录音分析（讯飞 ASR + 评估）
│   │   ├── question_agent.py   面试题生成
│   │   └── extra_agents.py     求职信 / 薪资 / 职业规划
│   ├── api/                    5 个 router：auth / chat / upload / report / admin
│   ├── rag/                    知识库读写（knowledge_base.py、init_kb.py）
│   └── utils/                  db.py（连接）、file_parser.py（解析）、redis_client.py
├── frontend/
│   ├── src/
│   │   ├── App.tsx             路由表 + antd 暗色主题
│   │   ├── pages/              8 个页面
│   │   ├── components/         AgentFlow.tsx、OctopusIcon.tsx
│   │   ├── services/api.ts     axios 实例（baseURL 硬编码 :8001）
│   │   └── assets/
│   ├── vite.config.ts          dev 端口 5173，strictPort
│   └── package.json
├── data/                       运行时目录（.gitignore 已忽略，不入库）
│   ├── uploads/resumes/        上传的简历
│   ├── uploads/audio/          上传的录音
│   ├── chroma/、chroma2/       Chroma 持久化目录（chroma2 为本机 .env 实际使用；chroma 是早期 512 维的遗留）
│   ├── interview_guide/        空目录
│   └── questions/              空目录
├── Dockerfile                  后端镜像（依赖清单实际写在这里）
├── docker-compose.yml          backend + frontend + mysql + redis
├── main.py                     PyCharm 生成的示例脚本，与本项目无关
└── .gitignore
```

注：`backend`、`backend/api` 等子包各自有 `__init__.py`，但 `backend/` 本身没有——它靠 PEP 420 命名空间包被识别，所以**必须在仓库根目录启动**，否则 `backend.xxx` 导入会失败。

---

## 6. 快速开始

### 6.0 先说一件必须你自己补的事

**仓库里没有任何建表脚本**：全文检索 `CREATE TABLE` 命中 0 条，没有 `.sql` 文件，没有迁移工具，没有初始化 SQL。你只能照着 4.3 节的字段清单自己建 7 张表，否则第一次注册就会因为 `users` 不存在而报 SQL 错误。

依赖清单（`requirements.txt`）与配置模板（`.env.example`）已经在仓库里，不用再抄。

### 6.1 准备依赖服务

```bash
# MySQL（建议 8.0，因为用到了 JSON_EXTRACT）
# 建库：interview_assistant，字符集 utf8mb4
# 然后按 4.3 节自行建表（示例，字段按需补齐非空与默认值）
```

```sql
CREATE TABLE users (
  id            BIGINT PRIMARY KEY AUTO_INCREMENT,
  username      VARCHAR(64)  NOT NULL,
  email         VARCHAR(128) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(16)  NOT NULL DEFAULT 'user',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- 其余 6 张表请参照 4.3 节，注意：
--   sessions 需要 UNIQUE KEY (user_id, session_id)
--   eval_reports.report_json 用 JSON 或 LONGTEXT
--   interview_guide.id 为 VARCHAR（写入的是 'guide_0' 这类字符串）
```

Redis 7 默认 `127.0.0.1:6379` 起一个即可。

### 6.2 后端

```bash
# 1) 装依赖（版本与作者本机实测通过的组合一致，含 chromadb + sentence-transformers）
pip install -r requirements.txt

# 2) 在仓库根目录把示例变量文件复制成 .env 再填值
copy .env.example .env        # Windows
cp .env.example .env          # macOS / Linux

# 3) 从仓库根目录启动，不要 cd 进 backend
uvicorn backend.main:app --host 0.0.0.0 --port 8001 --reload
```

验证：`curl http://127.0.0.1:8001/` 应返回 `{"status":"ok"}`。

> 注意：`backend/agents/*.py` 在**模块顶层**就创建了 `OpenAI(api_key=LLM_API_KEY, base_url=LLM_BASE_URL)`，而 `backend/api/chat.py` 又以模块顶层语句 import 了 `master_agent`。所以 `LLM_API_KEY` 必须在启动前配好，代码里没有空值兜底。

### 6.3 知识库（可选）

```bash
python -m backend.rag.init_kb
```

它会往 `interview_guide` 表写入 8 条内置话术，并单独打印 `questions` 表的真实条数（该表不需要导入，检索时直连），最后为两个集合建 Chroma 向量索引（首次会加载 BGE 模型，约 25 秒）。

跑完可以用离线评测复核检索质量：

```bash
python -m backend.rag.eval_rag
```

5 组固定查询（含一条无关查询用于验证拒答），实测结果 5/5 通过，单次检索 13–22ms、平均约 16ms。

> **实测提醒（2026-12）**：`interview_guide` 为空时，知识库页的检索测试对任何查询都返回 0 条——不是接口坏了，是表里没数据。跑过本脚本后「自我介绍」能命中 1 条；但「怎么回答自我介绍」仍返回 0，因为检索是 `LIKE %关键词%` 精确子串匹配，不做分词和语义召回（见 8.2）。

### 6.4 前端

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

前端请求地址是**写死的**：`frontend/src/services/api.ts` 里 `baseURL: 'http://localhost:8001/api'`，`frontend/src/pages/Chat.tsx:192` 也是直接 `fetch('http://localhost:8001/api/chat')`。换端口或换域名必须改源码。

### 6.5 Docker 方式

```bash
# 0) 先准备两样 compose 不会替你做的事：
#    a. 复制 .env 并填好 LLM_API_KEY / XUNFEI_*（没有它后端模块顶层就会崩）
#    b. 把 BGE 模型放到 models/bge-small-zh-v1.5/
powershell -ExecutionPolicy Bypass -File scripts\prepare_model.ps1

docker compose up --build
```

镜像里刻意做了两件事（见 `Dockerfile` 注释）：

- **不 COPY `.env`**：密钥只通过 compose 的 `env_file` 注入，不落进镜像层。
- **把 embedding 模型烤进镜像 + 置 `HF_HUB_OFFLINE=1`**：否则容器第一次检索会联网拉 95MB 模型；无网或连不上 HuggingFace 的机器上会先卡住、再报错、最后静默降级成 MySQL LIKE，表现出来像「检索不准」。模型目录约 110MB，已在 `.gitignore` 里，用上面的脚本从本机 HuggingFace 缓存复制。

compose 里四个服务都配了 healthcheck，`backend` 等 mysql/redis 变 `service_healthy` 才启动，`frontend` 等 backend 健康才启动——`depends_on` 只保证容器被启动，不保证服务可用，这一层要显式声明。

仍然**省不掉建表**（MySQL 容器只建空库 `interview_assistant`，见 8.1）。另外 MySQL root 密码在 compose 里是明文 `123456`，仅供参考，别照搬。

---

## 7. 环境变量

全部读取点集中在 `backend/config.py`，通过 `load_dotenv()` 从仓库根目录的 `.env` 加载。

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `DB_HOST` | 否 | `127.0.0.1` | MySQL 地址 |
| `DB_PORT` | 否 | `3306` | MySQL 端口 |
| `DB_USER` | 否 | `root` | 数据库用户 |
| `DB_PASSWORD` | 否 | 空串 | 数据库密码 |
| `DB_NAME` | 否 | `interview_assistant` | 库名 |
| `REDIS_HOST` | 否 | `127.0.0.1` | Redis 地址 |
| `REDIS_PORT` | 否 | `6379` | Redis 端口 |
| `JWT_SECRET` | **是** | `change_me` | JWT 签名密钥，默认值必须改 |
| `JWT_EXPIRE_HOURS` | 否 | `2` | token 有效期（小时） |
| `LLM_API_KEY` | **是** | 无 | 大模型 API Key，缺失会导致导入期失败 |
| `LLM_BASE_URL` | 否 | `https://code.newcli.com/droid/super` | OpenAI 兼容端点 |
| `LLM_MODEL` | 否 | `claude-opus-4-7` | 模型名 |
| `XUNFEI_APP_ID` | 录音功能必填 | 无 | 讯飞开放平台 AppID |
| `XUNFEI_SECRET_KEY` | 录音功能必填 | 无 | 讯飞 SecretKey |
| `CHROMA_PATH` | 否 | `./data/chroma` | Chroma 持久化目录；相对路径按仓库根解析（`config.py:24-26`），本机 `.env` 实测用的是 `./data/chroma2` |
| `EMBED_MODEL` | 否 | `BAAI/bge-small-zh-v1.5` | 中文 embedding 模型；容器里指到 `/app/models/bge-small-zh-v1.5` |
| `EMBED_DEVICE` | 否 | `cpu` | 向量编码设备 |
| `RAG_MIN_SCORE` | 否 | `0.5` | 相似度阈值，低于此分视为未命中并回落 LIKE |

```dotenv
# 变量示例，与仓库根的 .env.example 一致（复制成 .env 再填值；.gitignore 已忽略 .env）
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=interview_assistant
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
JWT_SECRET=please-change-this
JWT_EXPIRE_HOURS=2
LLM_API_KEY=sk-xxxx
LLM_BASE_URL=https://your-endpoint/v1
LLM_MODEL=claude-opus-4-7
XUNFEI_APP_ID=
XUNFEI_SECRET_KEY=
```

## 8. 已知限制

### 8.1 运行前提

- 无 DDL、无 `.sql`、无迁移脚本 → 7 张表全靠手建（这条仍然成立，是最硬的门槛）；
- `data/` 被 `.gitignore` 忽略，`data/questions`、`data/interview_guide` 在本地是空目录；
- `.env.example` 与 `requirements.txt` 已补齐（此前缺失）。

结论：这是一个**需要作者本机环境才能直接运行**的工程，不是克隆即可用的模板。

### 8.2 检索能力的真实边界

主路径是 **Chroma 持久化集合 + BGE 中文 embedding**，不再是 MySQL 关键词匹配：

- 建索引：`backend/rag/knowledge_base.py:80` `build_index()` 从 MySQL 现有行取文本 upsert 进 Chroma，id 前缀 `g_` / `q_`；
- 编码：`knowledge_base.py:59` `encode()` 用 `sentence-transformers` 加载 `BAAI/bge-small-zh-v1.5`，`:66` `normalize_embeddings=True`；
- 打分：`knowledge_base.py:110` `search_scored()`，`score = 1 - cosine 距离`，`:129` 低于 `RAG_MIN_SCORE`（默认 0.5）的丢弃；
- 降级：向量库异常、或全部命中都低于阈值时，`:162` 记一条 warning 后回落 `_like_search()`（`:132`，仍是原来的 `LIKE %前20字%`）。

`POST /api/rag/search` 的 `mode` 参数（`backend/api/rag.py:23`、`:48-64`）可以并排对比两路：`vector`（默认）、`keyword`（只走 LIKE）、`both`（同时返回带分数的 `hits` 与 `keyword`）。知识库页的「关键词 vs 向量对比」开关就是打 `both`。

实测（`python -m backend.rag.eval_rag`，5 组固定查询）：通过 5/5，单次检索 13–22ms、平均约 16ms。最关键的对照是「怎么回答自我介绍」——旧 LIKE 返回 0 条，向量检索 top1 命中且 score=0.6369。

真实边界要说清楚：语料只有 17 条（`interview_guide` 8 条 + `questions` 9 条），所有召回结论都只在这个规模上成立；`questions` 集合没有 topic 元数据；`RAG_MIN_SCORE=0.5` 是在这 17 条上标定出来的（正例 0.61–0.72、无关查询 0.33–0.42），语料换量级后必须重新标定。

### 8.3 待完善

- 建表脚本与迁移仍未纳入版本管理（配置模板 `requirements.txt` / `.env.example` 已补）；
- 知识库语料仅 17 条，扩容后需要重跑 `eval_rag` 重新标定 `RAG_MIN_SCORE`；
- SSE 链路中仍有同步阻塞调用，长任务会占住工作线程；
- 缺少单元测试、CI 与结构化日志。
