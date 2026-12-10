import { useEffect, useRef, useState } from 'react'
import api from '../services/api'

type Light = 'pending' | 'ok' | 'slow' | 'down'

const TEXT: Record<Light, string> = { pending: '检测中…', ok: '后端已连接', slow: '后端响应较慢', down: '后端未连接' }

/** 侧栏底部连通灯：绿=200、黄=超过 1500ms、红=失败；挂载探一次，之后 30s 一次，页面隐藏时暂停 */
export default function BackendStatusLight() {
  const [light, setLight] = useState<Light>('pending')
  const [cost, setCost] = useState(0)
  const timer = useRef<number | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const stop = () => { if (timer.current !== null) { window.clearInterval(timer.current); timer.current = null } }
    const start = () => { stop(); timer.current = window.setInterval(probe, 30000) }

    const probe = async () => {
      if (document.hidden) return
      const t0 = performance.now()
      let ok = false
      try { await api.get('/questions', { timeout: 8000 }); ok = true } catch { ok = false }
      if (!ok) {
        try { await api.get('/rag/collections', { timeout: 8000 }); ok = true } catch { ok = false }
      }
      if (!alive.current) return
      const ms = Math.round(performance.now() - t0)
      setCost(ok ? ms : 0)
      setLight(ok ? (ms > 1500 ? 'slow' : 'ok') : 'down')
    }

    probe()
    start()
    const onVisible = () => {
      if (document.hidden) stop()
      else { probe(); start() }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive.current = false
      stop()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return (
    <div className="sb-status" title={cost ? TEXT[light] + ' · ' + cost + 'ms' : TEXT[light]}>
      <span className={'dot is-' + light} />
      <span className="sb-status-text">{TEXT[light]}</span>
    </div>
  )
}
