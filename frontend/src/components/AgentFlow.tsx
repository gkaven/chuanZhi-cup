export interface FlowStep {
  type?: string
  agent?: string
  message: string
}

const TYPE_LABEL: Record<string, string> = {
  routing: '调度',
  progress: '处理',
  result: '结果',
  error: '错误',
}

/**
 * 规范 §8：Agent 流程改为纯文字步骤列表 —— 没有画布、没有光晕、没有动画章鱼。
 * ChatPanel 用它在消息里回放思考步骤，以及实时展示流式步骤。
 */
export default function AgentFlow({ steps }: { steps: FlowStep[] }) {
  if (!steps.length) return null
  return (
    <ol className="flow">
      {steps.map((step, i) => (
        <li className="flow-item" key={i}>
          <span className="flow-idx">{String(i + 1).padStart(2, '0')}</span>
          <span>
            <span className="flow-type">{TYPE_LABEL[step.type || ''] || step.type || '步骤'}</span>
            {step.agent ? <span className="flow-type">{step.agent} · </span> : null}
            {step.message}
          </span>
        </li>
      ))}
    </ol>
  )
}
