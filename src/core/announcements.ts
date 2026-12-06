import type { WallSide } from './notches'
import { describeNotch, notchKey, type Notch } from './notches'

export type Announcement = {
  key: string
  text: string
  side: WallSide
  segmentId: string
  /** 换侧风险或点名重听：插到待播队首，让师傅一换侧就先听见眼前风险。 */
  urgent: boolean
  /** 点名重听不受「只报一遍」限制，也不改写已听完登记。 */
  manual: boolean
}

type Pending = Announcement & { resumeAt?: number }

export type Playing = { key: string; text: string; side: WallSide; segmentId: string; spokenChars: number }
export type QueueSnapshot = {
  headphonesOn: boolean
  playing: Playing | undefined
  pending: Announcement[]
  heard: string[]
}

export type SpeakerCallbacks = {
  onBoundary?: (charIndex: number) => void
  onEnd?: () => void
  onError?: () => void
}

export type SpeakerHandle = { start: () => void; cancel: () => void }

/** 发声器契约：cancel() 之后不得再回调 onEnd / onError，避免中断被误判成听完。 */
export type Speaker = {
  speak: (text: string, callbacks: SpeakerCallbacks) => SpeakerHandle
}

/**
 * 探针语音播报队列。
 *
 * 规则：
 * - 每句先报哪侧、再报哪段；探针扫到凹口入队，换侧风险插队首，同侧按顺序排队。
 * - 同一凹口在一个拔模方向内只报一遍，点名重听例外。
 * - 翻转拔模方向：旧方向待播（含正在播的半句）全部作废，听到登记清空。
 * - 摘下耳机：当前半句暂停并回到队首；戴回后从断点继续，听完才登记，重试不重复登记。
 */
export class AnnouncementQueue {
  private pending: Pending[] = []
  private current: { ann: Pending; handle: SpeakerHandle; chars: number; epoch: number } | undefined
  private heardKeys = new Set<string>()
  private lastSide: WallSide | undefined
  private epoch = 0
  private headphonesOn = true

  private readonly speaker: Speaker
  private readonly listener?: (snapshot: QueueSnapshot) => void

  constructor(speaker: Speaker, listener?: (snapshot: QueueSnapshot) => void) {
    this.speaker = speaker
    this.listener = listener
  }

  /** 探针扫过一处凹口。返回是否真的入队（已听过/已排队则跳过）。 */
  probe(notch: Notch): boolean {
    const key = notchKey(notch)
    if (this.heardKeys.has(key) || this.alreadyQueued(key)) return false
    const urgent = this.lastSide !== undefined && this.lastSide !== notch.side
    this.enqueue(this.toAnnouncement(notch, urgent, false), urgent)
    this.lastSide = notch.side
    this.pump()
    this.emit()
    return true
  }

  /** 点名重听：始终插队首、完整重播，不改动「已听完」登记。 */
  replay(notch: Notch): void {
    const key = notchKey(notch)
    this.pending = this.pending.filter(item => item.key !== key)
    this.enqueue(this.toAnnouncement(notch, true, true), true)
    this.lastSide = notch.side
    this.pump()
    this.emit()
  }

  /** 翻转拔模方向：旧方向待播提示作废，登记随新方向重新累计。 */
  flipDirection(): void {
    this.epoch += 1
    this.current?.handle.cancel()
    this.current = undefined
    this.pending = []
    this.heardKeys.clear()
    this.lastSide = undefined
    this.emit()
  }

  /** 摘/戴耳机。摘下时半句暂停回队首，戴回时从断点恢复。 */
  setHeadphones(on: boolean): void {
    if (on === this.headphonesOn) return
    this.headphonesOn = on
    if (!on && this.current) {
      const reached = this.current.chars
      const paused: Pending = { ...this.current.ann, resumeAt: reached }
      this.current.handle.cancel()
      this.current = undefined
      this.pending.unshift(paused)
      this.emit()
      return
    }
    this.emit()
    if (on) this.pump()
  }

  get headphones(): boolean {
    return this.headphonesOn
  }

  snapshot(): QueueSnapshot {
    return {
      headphonesOn: this.headphonesOn,
      playing: this.current
        ? {
            key: this.current.ann.key,
            text: this.current.ann.text,
            side: this.current.ann.side,
            segmentId: this.current.ann.segmentId,
            spokenChars: this.current.chars,
          }
        : undefined,
      pending: this.pending.map(({ resumeAt: _resumeAt, ...ann }) => ann),
      heard: [...this.heardKeys],
    }
  }

  dispose(): void {
    this.current?.handle.cancel()
    this.current = undefined
    this.pending = []
  }

  private toAnnouncement(notch: Notch, urgent: boolean, manual: boolean): Pending {
    return {
      key: notchKey(notch),
      text: describeNotch(notch),
      side: notch.side,
      segmentId: notch.segmentId,
      urgent,
      manual,
    }
  }

  private alreadyQueued(key: string): boolean {
    return this.current?.ann.key === key || this.pending.some(item => item.key === key)
  }

  private enqueue(ann: Pending, urgent: boolean): void {
    if (urgent) this.pending.unshift(ann)
    else this.pending.push(ann)
  }

  private pump(): void {
    if (this.current || !this.headphonesOn) return
    const ann = this.pending.shift()
    if (!ann) return
    const epoch = this.epoch
    const offset = ann.resumeAt ?? 0
    const handle = this.speaker.speak(ann.text.slice(offset), {
      onBoundary: charIndex => {
        if (this.current && this.current.epoch === epoch && this.current.ann.key === ann.key) {
          this.current.chars = offset + charIndex
        }
      },
      onEnd: () => this.finish(epoch, true),
      onError: () => this.finish(epoch, false),
    })
    handle.start()
    this.current = { ann, handle, chars: offset, epoch }
  }

  private finish(epoch: number, completed: boolean): void {
    const active = this.current
    if (!active || epoch !== this.epoch) return
    const reached = active.chars
    const ann = active.ann
    this.current = undefined
    if (completed) {
      // 自然播完才登记；中断重试不会提前登记，最终也只登记一次。
      this.heardKeys.add(ann.key)
    } else {
      this.pending.unshift({ ...ann, resumeAt: reached })
    }
    this.pump()
    this.emit()
  }

  private emit(): void {
    this.listener?.(this.snapshot())
  }
}
