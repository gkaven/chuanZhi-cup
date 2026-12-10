import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'

/** 规范 §4 的全部硬参数 */
const NODE_MIN = 48
const NODE_MAX = 90
const AREA_PER_NODE = 9000
const LINK_DIST = 120
const LINK_ALPHA = 0.18
const NODE_COLOR = 'rgba(15,23,42,0.45)'
const LINE_COLOR = '37,99,235'
const NODE_RADIUS = 1.6
const MOUSE_RADIUS = 140
const PUSH_MAX = 46
const RETURN_EASE = 0.06
const PUSH_EASE = 0.18
const PULSE_MS = 240
const PULSE_BOOST = 2.2
const PULSE_RADIUS = 220

interface Props {
  className?: string
  style?: CSSProperties
}

/**
 * 侧栏粒子矩阵：Canvas 2D + DPR + ResizeObserver。
 * 监听 window mousemove，鼠标在右侧内容区时 clientX 仍然有效（换算后可为负/越界），
 * 因此靠近侧栏右边缘的粒子同样被推开 —— 这就是跨区域联动。
 */
export default function ParticleField({ className, style }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let w = 0
    let h = 0
    let dpr = 1
    let n = 0
    let bx = new Float32Array(0)
    let by = new Float32Array(0)
    let vx = new Float32Array(0)
    let vy = new Float32Array(0)
    let ox = new Float32Array(0)
    let oy = new Float32Array(0)

    const mouse = { x: 0, y: 0, inside: false }
    const pulse = { x: 0, y: 0, start: -1 }
    let raf = 0
    let running = false

    const allocate = (count: number) => {
      n = count
      bx = new Float32Array(count)
      by = new Float32Array(count)
      vx = new Float32Array(count)
      vy = new Float32Array(count)
      ox = new Float32Array(count)
      oy = new Float32Array(count)
      for (let i = 0; i < count; i++) {
        bx[i] = Math.random() * w
        by[i] = Math.random() * h
        vx[i] = (Math.random() - 0.5) * 0.22
        vy[i] = (Math.random() - 0.5) * 0.22
      }
    }

    const paint = (now: number, animate: boolean) => {
      ctx.clearRect(0, 0, w, h)

      const pulseAge = pulse.start >= 0 ? (now - pulse.start) / PULSE_MS : 2
      const pulseOn = animate && pulseAge < 1
      const pulseRadius = pulseOn ? PULSE_RADIUS * (1 - pulseAge) : 0

      if (animate) {
        const pushed = mouse.inside
        for (let i = 0; i < n; i++) {
          let x = bx[i] + vx[i]
          if (x < 0) { x = 0; vx[i] = -vx[i] } else if (x > w) { x = w; vx[i] = -vx[i] }
          bx[i] = x
          let y = by[i] + vy[i]
          if (y < 0) { y = 0; vy[i] = -vy[i] } else if (y > h) { y = h; vy[i] = -vy[i] }
          by[i] = y

          let tx = 0
          let ty = 0
          if (pushed) {
            const dx = bx[i] - mouse.x
            const dy = by[i] - mouse.y
            const d = Math.sqrt(dx * dx + dy * dy)
            if (d < MOUSE_RADIUS && d > 0.0001) {
              const force = (1 - d / MOUSE_RADIUS) * PUSH_MAX
              tx = (dx / d) * force
              ty = (dy / d) * force
              ox[i] += (tx - ox[i]) * PUSH_EASE
              oy[i] += (ty - oy[i]) * PUSH_EASE
            } else {
              ox[i] += (0 - ox[i]) * RETURN_EASE
              oy[i] += (0 - oy[i]) * RETURN_EASE
            }
          } else {
            ox[i] += (0 - ox[i]) * RETURN_EASE
            oy[i] += (0 - oy[i]) * RETURN_EASE
          }
          if (ox[i] > PUSH_MAX) ox[i] = PUSH_MAX
          else if (ox[i] < -PUSH_MAX) ox[i] = -PUSH_MAX
          if (oy[i] > PUSH_MAX) oy[i] = PUSH_MAX
          else if (oy[i] < -PUSH_MAX) oy[i] = -PUSH_MAX
        }
      }

      ctx.lineWidth = 1
      for (let i = 0; i < n; i++) {
        const xi = bx[i] + ox[i]
        const yi = by[i] + oy[i]
        for (let j = i + 1; j < n; j++) {
          const xj = bx[j] + ox[j]
          const yj = by[j] + oy[j]
          const dx = xi - xj
          const dy = yi - yj
          const d = Math.sqrt(dx * dx + dy * dy)
          if (d >= LINK_DIST) continue
          let alpha = LINK_ALPHA * (1 - d / LINK_DIST)
          if (pulseOn) {
            const mx = (xi + xj) * 0.5 - pulse.x
            const my = (yi + yj) * 0.5 - pulse.y
            if (Math.sqrt(mx * mx + my * my) < pulseRadius) alpha *= PULSE_BOOST
          }
          if (alpha > 1) alpha = 1
          ctx.strokeStyle = 'rgba(' + LINE_COLOR + ',' + alpha.toFixed(3) + ')'
          ctx.beginPath()
          ctx.moveTo(xi, yi)
          ctx.lineTo(xj, yj)
          ctx.stroke()
        }
      }

      ctx.fillStyle = NODE_COLOR
      for (let i = 0; i < n; i++) {
        ctx.beginPath()
        ctx.arc(bx[i] + ox[i], by[i] + oy[i], NODE_RADIUS, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    const loop = (now: number) => {
      paint(now, true)
      raf = requestAnimationFrame(loop)
    }

    const start = () => {
      if (running || reduceMotion) return
      running = true
      raf = requestAnimationFrame(loop)
    }

    const stop = () => {
      running = false
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      w = Math.max(1, Math.round(rect.width))
      h = Math.max(1, Math.round(rect.height))
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const area = w * h
      let count = Math.round(area / AREA_PER_NODE)
      if (count < NODE_MIN) count = NODE_MIN
      if (count > NODE_MAX) count = NODE_MAX
      if (count !== n) allocate(count)
      if (!running) paint(performance.now(), false)
    }

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      /* 只做平移，不裁剪：鼠标在内容区时 x 会大于侧栏宽度，左侧边缘粒子仍在 140px 内被推开 */
      mouse.x = e.clientX - rect.left
      mouse.y = e.clientY - rect.top
      mouse.inside = true
    }

    const onLeave = () => { mouse.inside = false }

    const onClick = (e: MouseEvent) => {
      if (reduceMotion) return
      const rect = canvas.getBoundingClientRect()
      pulse.x = e.clientX - rect.left
      pulse.y = e.clientY - rect.top
      pulse.start = performance.now()
    }

    const onVisibility = () => {
      if (document.hidden) stop()
      else start()
    }

    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    window.addEventListener('mousemove', onMove, { passive: true })
    window.addEventListener('click', onClick, { passive: true })
    document.addEventListener('mouseleave', onLeave)
    document.addEventListener('visibilitychange', onVisibility)

    resize()
    if (reduceMotion) paint(performance.now(), false)
    else start()

    return () => {
      stop()
      observer.disconnect()
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('click', onClick)
      document.removeEventListener('mouseleave', onLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className={className}
      aria-hidden="true"
      style={{ display: 'block', width: '100%', height: '100%', ...style }}
    />
  )
}
