import type { Speaker, SpeakerCallbacks, SpeakerHandle } from './announcements'

/**
 * 基于浏览器 Web Speech API 的发声器。
 *
 * 关键约定：调用 cancel() 后置 cancelled 标志并忽略随后到达的 end / error 事件，
 * 让「摘下耳机」表现为暂停而不是播完，断点恢复由队列负责。
 */
export class BrowserSpeaker implements Speaker {
  private supported = typeof window !== 'undefined' && 'speechSynthesis' in window

  speak(text: string, callbacks: SpeakerCallbacks): SpeakerHandle {
    if (!this.supported) {
      return {
        start() { callbacks.onEnd?.() },
        cancel() { /* 无语音环境下退化为立即走完，不保留待播 */ },
      }
    }
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'zh-CN'
    utterance.rate = 1
    let cancelled = false
    utterance.onboundary = event => { if (!cancelled) callbacks.onBoundary?.(event.charIndex) }
    utterance.onend = () => { if (!cancelled) callbacks.onEnd?.() }
    utterance.onerror = () => { if (!cancelled) callbacks.onError?.() }
    return {
      start: () => window.speechSynthesis.speak(utterance),
      cancel: () => {
        cancelled = true
        window.speechSynthesis.cancel()
      },
    }
  }
}

export type HeadphoneChange = (connected: boolean) => void

/**
 * 监听音频输出设备变化：检测到耳机（kind=audiooutput，且非默认/通信虚拟设备）
 * 被拔出或接入时回调。浏览器不支持 enumerateDevices 时静默跳过，由页面按钮兜底。
 */
export function watchHeadphones(onChange: HeadphoneChange): () => void {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return () => {}
  let hadHeadphones = false
  const probe = async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const has = devices.some(device =>
        device.kind === 'audiooutput' && /耳机|headphone|headset|ear/i.test(device.label))
      if (hadHeadphones && !has) onChange(false)
      else if (!hadHeadphones && has) onChange(true)
      hadHeadphones = has
    } catch {
      /* 无设备权限时拿不到 label，交给手动开关 */
    }
  }
  const listener = () => { void probe() }
  navigator.mediaDevices.addEventListener('devicechange', listener)
  void probe()
  return () => navigator.mediaDevices.removeEventListener('devicechange', listener)
}
