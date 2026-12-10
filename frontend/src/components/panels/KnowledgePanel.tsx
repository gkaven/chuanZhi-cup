import { useEffect, useState } from 'react'
import { Button, Checkbox, Form, Input, Modal, Spin, message } from 'antd'
import api from '../../services/api'

interface Props { isAdmin: boolean }

interface Hit { content?: string; score?: number; topic?: string; id?: string | number }

const MODE_IDLE = '待检索 · 链路为 Chroma 向量库（BGE 嵌入），未命中时降级到 MySQL LIKE'

/** 迁移自 pages/KnowledgeBase.tsx：列表 + 检索测试 + 管理员增删；第二阶段补「关键词 vs 向量」对比 */
export default function KnowledgePanel({ isAdmin }: Props) {
  const [items, setItems] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [searchVal, setSearchVal] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [testQuery, setTestQuery] = useState('')
  const [testResult, setTestResult] = useState<string[]>([])
  const [hits, setHits] = useState<Hit[]>([])
  const [keyword, setKeyword] = useState<Hit[]>([])
  const [compare, setCompare] = useState(false)
  const [modeText, setModeText] = useState(MODE_IDLE)
  const [tested, setTested] = useState(false)
  const [testing, setTesting] = useState(false)
  const [form] = Form.useForm()

  const load = () => {
    setLoading(true)
    api.get('/questions').then(r => setItems(r.data.items || [])).catch(() => setItems([])).finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  const add = async (vals: any) => {
    await api.post('/admin/questions', vals)
    message.success('添加成功')
    form.resetFields()
    setModalOpen(false)
    load()
  }

  const del = async (id: number) => {
    await api.delete(`/admin/questions/${id}`)
    setItems(i => i.filter(x => x.id !== id))
  }

  /** POST /api/rag/search：mode=both 时后端同时返回 hits（向量，带 score）与 keyword（MySQL LIKE） */
  const testRag = async () => {
    if (!testQuery.trim()) return
    setTesting(true)
    try {
      const res = await api.post('/rag/search', { query: testQuery, mode: compare ? 'both' : 'vector' })
      const h: Hit[] = res.data.hits || []
      const k: Hit[] = res.data.keyword || []
      const results: string[] = res.data.results || []
      setHits(h)
      setKeyword(k)
      setTestResult(results)
      setTested(true)
      const top = h.reduce((m, x) => Math.max(m, Number(x.score) || 0), 0)
      if (h.length > 0) setModeText(`本次命中：向量检索（Chroma + BGE 嵌入）${h.length} 条，最高分 ${top.toFixed(3)}`)
      else if (results.length > 0) setModeText(`本次命中：关键词兜底（MySQL LIKE）${results.length} 条，向量未过阈值`)
      else setModeText('本次两路均未命中：向量低于阈值且 LIKE 无匹配')
      if (!results.length && !h.length) message.info('知识库中没有匹配内容')
    } catch (e: any) {
      setHits([]); setKeyword([]); setTestResult([]); setTested(false)
      const status = e?.response?.status
      setModeText(status === 401 ? '检索失败：登录已过期（401），请重新登录' : '检索失败：' + (e?.response?.data?.detail || '后端未响应'))
      message.error(e?.response?.data?.detail || '检索失败，请稍后重试')
    } finally { setTesting(false) }
  }

  const filtered = items.filter(i => i.question_text?.includes(searchVal))

  return (
    <div className="panel">
      <header className="panel-head">
        <div>
          <h1 className="panel-h1">知识库</h1>
          <p className="panel-desc">面试题库与检索测试：先看检索是否命中，再决定往题库里补什么。</p>
        </div>
        {isAdmin && <Button type="primary" onClick={() => setModalOpen(true)}>添加题目</Button>}
      </header>

      <div className="panel-body">
        <section className="card">
          <div className="card-title">知识库检索测试</div>
          <div className="card-sub">检索链路：Chroma 向量库（BGE 嵌入）为主，未过阈值时降级 MySQL LIKE；每行结论都来自真实响应。</div>
          <div className="row" style={{ marginTop: 8 }}>
            <span className="muted" style={{ fontSize: 12 }}>{modeText}</span>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <Input
              value={testQuery}
              onChange={e => setTestQuery(e.target.value)}
              placeholder="输入问题，测试知识库检索效果..."
              onPressEnter={testRag}
            />
            <Button onClick={testRag} loading={testing} type="primary">检索</Button>
          </div>
          <div style={{ marginTop: 10 }}>
            <Checkbox checked={compare} onChange={e => { setCompare(e.target.checked); setTested(false) }}>
              关键词 vs 向量对比（同一条查询并排展示两路条数与内容）
            </Checkbox>
          </div>

          {compare ? (
            <div className="cmp-grid">
              <div className="cmp-col">
                <div className="cmp-head">
                  <span className="cmp-title">向量检索 · Chroma + BGE</span>
                  <span className="cmp-count">{tested ? hits.length + ' 条' : '—'}</span>
                </div>
                {hits.length === 0 && <div className="muted">{tested ? '无命中（低于相似度阈值）' : '输入查询后点「检索」'}</div>}
                {hits.map((h, i) => (
                  <div key={i} className="cmp-item is-vector">
                    <span className="cmp-score">{typeof h.score === 'number' ? h.score.toFixed(3) : ''}</span>
                    {h.content || h.topic}
                  </div>
                ))}
              </div>
              <div className="cmp-col">
                <div className="cmp-head">
                  <span className="cmp-title">关键词检索 · MySQL LIKE</span>
                  <span className="cmp-count">{tested ? keyword.length + ' 条' : '—'}</span>
                </div>
                {keyword.length === 0 && <div className="muted">{tested ? '无命中（无字面匹配）' : '输入查询后点「检索」'}</div>}
                {keyword.map((k, i) => (
                  <div key={i} className="cmp-item is-keyword">{k.content}</div>
                ))}
              </div>
            </div>
          ) : (
            <>
              {testResult.length > 0 && (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {testResult.map((r, i) => <div key={i} className="search-result">{r}</div>)}
                </div>
              )}
              {tested && testResult.length === 0 && (
                <div className="muted" style={{ marginTop: 12 }}>没有命中任何内容。换一种问法，或往题库里补一条相关题目。</div>
              )}
            </>
          )}
        </section>

        <section className="card">
          <div className="spread" style={{ marginBottom: 12 }}>
            <span className="muted">共 {filtered.length} 条</span>
            <Input
              value={searchVal}
              onChange={e => setSearchVal(e.target.value)}
              placeholder="搜索题目..."
              style={{ width: 220 }}
              allowClear
            />
          </div>

          {loading ? <Spin /> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filtered.length === 0 && <div className="muted">题库为空。</div>}
              {filtered.map((item: any) => (
                <div key={item.id} className="list-item">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="list-item-text">{item.question_text}</div>
                    {item.answer_text && <div className="list-item-sub">{item.answer_text.slice(0, 80)}...</div>}
                    <div className="kb-tags">
                      {item.category && <span className="tag is-blue">{item.category}</span>}
                      {item.difficulty && (
                        <span className={'tag ' + (item.difficulty === 'hard' ? 'is-red' : item.difficulty === 'medium' ? 'is-yellow' : 'is-green')}>
                          {item.difficulty}
                        </span>
                      )}
                      {item.source && <span className="tag">{item.source}</span>}
                    </div>
                  </div>
                  {isAdmin && <Button size="small" danger onClick={() => del(item.id)}>删除</Button>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal title="添加面试题" open={modalOpen} onCancel={() => setModalOpen(false)} footer={null}>
        <Form form={form} layout="vertical" onFinish={add}>
          <Form.Item name="question_text" label="题目" rules={[{ required: true }]}>
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item name="answer_text" label="参考答案">
            <Input.TextArea rows={3} />
          </Form.Item>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Form.Item name="category" label="分类" style={{ flex: 1 }}>
              <Input />
            </Form.Item>
            <Form.Item name="difficulty" label="难度" initialValue="medium" style={{ flex: 1 }}>
              <Input />
            </Form.Item>
          </div>
          <Button type="primary" htmlType="submit" block>添加</Button>
        </Form>
      </Modal>
    </div>
  )
}
