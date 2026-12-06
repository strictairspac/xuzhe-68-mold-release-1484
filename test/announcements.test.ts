import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Announcement, QueueSnapshot, Speaker, SpeakerHandle } from '../src/core/announcements'
import { AnnouncementQueue } from '../src/core/announcements'
import { collectNotches, describeNotch, notchesBySegment, type Notch } from '../src/core/notches'
import type { Item, Result } from '../src/core/types'

/* ----------------------------- 假发声器 ----------------------------- */

type SpokenCall = { text: string; handle: FakeHandle }

class FakeHandle implements SpeakerHandle {
  cancelled = false
  private readonly onBoundary?: (index: number) => void
  private readonly onEnd?: () => void
  private readonly onError?: () => void
  private readonly text: string
  constructor(callbacks: { onBoundary?: (i: number) => void; onEnd?: () => void; onError?: () => void }, text: string) {
    this.onBoundary = callbacks.onBoundary
    this.onEnd = callbacks.onEnd
    this.onError = callbacks.onError
    this.text = text
  }
  start() {}
  cancel() { this.cancelled = true }
  /** 测试用：按字数逐字推进，模拟 boundary 事件（异步，贴近真实 TTS）。 */
  async speakThrough(chars: number) {
    for (let i = 1; i <= Math.min(chars, this.text.length); i++) {
      if (this.cancelled) return
      this.onBoundary?.(i)
      await Promise.resolve()
    }
  }
  /** 测试用：完整自然播完。 */
  end() { if (!this.cancelled) this.onEnd?.() }
  /** 测试用：模拟故障（未播完）。 */
  fail() { if (!this.cancelled) this.onError?.() }
}

class FakeSpeaker implements Speaker {
  readonly spoken: SpokenCall[] = []
  speak(text: string, callbacks: { onBoundary?: (i: number) => void; onEnd?: () => void; onError?: () => void }): SpeakerHandle {
    const handle = new FakeHandle(callbacks, text)
    this.spoken.push({ text, handle })
    return handle
  }
}

/* ------------------------------- 夹具 ------------------------------- */

const notch = (side: 'left' | 'right', segmentId: string, segment = `段${segmentId}`): Notch => ({
  segmentId,
  segment,
  side,
  sideLabel: side === 'left' ? '左壁' : '右壁',
  detail: '轴距 6 mm，左右缘相对外扩量 -0.5 / 0.7 mm，侧壁角 -4.76 / 6.65°。',
})

function setupQueue() {
  const speaker = new FakeSpeaker()
  const snapshots: QueueSnapshot[] = []
  const queue = new AnnouncementQueue(speaker, snap => snapshots.push(snap))
  return { speaker, snapshots, queue }
}

const result = (overrides: Partial<Result> = {}): Result => ({
  headline: '',
  summary: '',
  metrics: [],
  findings: [],
  plot: { title: '', unit: '°', marks: [], variant: 'line' },
  ...overrides,
})

/* ------------------------------ 用例 ------------------------------ */

test('每句播报都先交代哪侧再交代哪段', () => {
  const text = describeNotch(notch('left', 'MD03', '底角以上 → 凹纹起头'))
  assert.match(text, /^左壁，/)
  assert.ok(text.includes('底角以上 → 凹纹起头段'))
})

test('collectNotches 把双侧倒扣拆成同段左右两处凹口', () => {
  const r = result({
    findings: [
      { id: 'MD03', title: '底角以上 → 凹纹起头', value: '双侧倒扣', detail: 'd', tone: 'warn' },
      { id: 'MD04', title: '凹纹起头 → 凹纹肩口', value: '右侧倒扣', detail: 'd', tone: 'warn' },
      { id: 'MD05', title: '凹纹肩口 → 口侧过渡', value: '双侧可通过', detail: 'd', tone: 'good' },
    ],
  })
  const notches = collectNotches(r)
  assert.deepEqual(notches.map(n => `${n.side}:${n.segmentId}`), ['left:MD03', 'right:MD03', 'right:MD04'])
})

test('notchesBySegment 只保留仍在输入里的截面段', () => {
  const items: Item[] = [
    { id: 'MD02', name: '底角以上', group: '底段', values: {}, note: '' },
    { id: 'MD03', name: '凹纹起头', group: '腰段', values: {}, note: '' },
  ]
  const r = result({ findings: [{ id: 'MD03', title: 't', value: '左侧倒扣', detail: 'd', tone: 'warn' }] })
  const map = notchesBySegment(items, r)
  assert.equal(map.size, 1)
  assert.equal(map.get('MD03')?.[0]?.side, 'left')
})

test('探针首次扫到凹口立即开报，听完才登记 heard', () => {
  const { speaker, queue } = setupQueue()
  const n = notch('left', 'MD03')
  assert.equal(queue.probe(n), true)
  assert.equal(speaker.spoken.length, 1)
  assert.deepEqual(queue.snapshot().heard, [])
  speaker.spoken[0]!.handle.end()
  assert.deepEqual(queue.snapshot().heard, ['left:MD03'])
})

test('来回扫同一凹口只报一遍，再扫直接忽略', () => {
  const { speaker, queue } = setupQueue()
  const n = notch('left', 'MD03')
  queue.probe(n)
  speaker.spoken[0]!.handle.end()
  assert.equal(queue.probe(n), false)
  queue.probe(n)
  assert.equal(speaker.spoken.length, 1)
})

test('四秒场景：左壁整句不打断，右壁风险一换侧就插到待播队首', () => {
  const { speaker, snapshots, queue } = setupQueue()
  const leftN = notch('left', 'MD03', '左壁凹口段')
  const rightN = notch('right', 'MD04', '右壁倒扣段')

  // 探针在左壁划到凹口，左壁整句开始播，还要四秒才念完
  queue.probe(leftN)
  const leftHandle = speaker.spoken[0]!.handle
  assert.equal(speaker.spoken[0]!.text.slice(0, 2), '左壁')

  // 探针已划到右壁倒扣段：不抢当前半句，而是把右壁风险排到待播最前
  const enqueued = queue.probe(rightN)
  assert.equal(enqueued, true)
  assert.equal(speaker.spoken.length, 1, '左壁整句不被打断')
  const pending = queue.snapshot().pending
  assert.equal(pending[0]?.side, 'right')
  assert.equal(pending[0]?.urgent, true)

  // 左壁念完，立刻播右壁眼前风险
  leftHandle.end()
  assert.equal(speaker.spoken.length, 2)
  assert.equal(speaker.spoken[1]!.text.slice(0, 2), '右壁')
  speaker.spoken[1]!.handle.end()

  // 两侧各自登记一次
  assert.deepEqual(queue.snapshot().heard, ['left:MD03', 'right:MD04'])
  assert.ok(snapshots.length > 0)
})

test('同侧新凹口按顺序排队，不插队', () => {
  const { speaker, queue } = setupQueue()
  queue.probe(notch('left', 'MD03'))
  assert.equal(queue.probe(notch('left', 'MD04')), true)
  assert.equal(queue.snapshot().pending[0]?.urgent, false)
  assert.equal(queue.snapshot().pending[0]?.segmentId, 'MD04')
})

test('点名重听始终重播且插队首，不重复登记听完的凹口', () => {
  const { speaker, queue } = setupQueue()
  const n = notch('left', 'MD03')
  queue.probe(n)
  speaker.spoken[0]!.handle.end()
  assert.deepEqual(queue.snapshot().heard, ['left:MD03'])

  // 中间已排了另一段
  queue.probe(notch('right', 'MD05'))
  queue.replay(n)
  assert.equal(queue.snapshot().pending[0]?.key, 'left:MD03')
  assert.equal(queue.snapshot().pending[0]?.manual, true)

  // 重听完整播完，heard 仍是同一条，没有重复登记
  speaker.spoken[1]!.handle.end()
  speaker.spoken[2]!.handle.end()
  assert.deepEqual(queue.snapshot().heard, ['left:MD03', 'right:MD05'])
})

test('翻转拔模方向后旧方向待播（含在播半句）全部作废', () => {
  const { speaker, queue } = setupQueue()
  queue.probe(notch('left', 'MD03'))
  queue.probe(notch('right', 'MD04'))
  assert.equal(queue.snapshot().pending.length, 1)

  queue.flipDirection()

  // 在播的被取消，待播清空，登记清空
  assert.equal((speaker.spoken[0]!.handle as FakeHandle).cancelled, true)
  assert.equal(queue.snapshot().playing, undefined)
  assert.deepEqual(queue.snapshot().pending, [])
  assert.deepEqual(queue.snapshot().heard, [])

  // 旧句即使迟到 end 事件也不会再登记
  speaker.spoken[0]!.handle.end()
  assert.deepEqual(queue.snapshot().heard, [])

  // 新方向重新扫同一凹口可以再报
  assert.equal(queue.probe(notch('left', 'MD03')), true)
  assert.equal(speaker.spoken.length, 2)
})

test('摘下耳机半句暂停回队首，戴回从断点恢复且听完才登记', async () => {
  const { speaker, queue } = setupQueue()
  const n = notch('left', 'MD03', '左壁长句凹口段')
  queue.probe(n)
  const handle = speaker.spoken[0]!.handle as FakeHandle
  await handle.speakThrough(4) // 念了 4 个字时摘下耳机

  queue.setHeadphones(false)
  assert.equal(handle.cancelled, true)
  assert.equal(queue.snapshot().playing, undefined)
  assert.equal(queue.snapshot().pending[0]?.key, 'left:MD03')
  assert.deepEqual(queue.snapshot().heard, [], '中断的半句不登记为听完')

  // 戴回耳机：从第 4 个字之后恢复（文本被切片），而不是从头重念
  queue.setHeadphones(true)
  const resumed = speaker.spoken[1]!
  assert.equal(resumed.text, speaker.spoken[0]!.text.slice(4))
  resumed.handle.end()
  assert.deepEqual(queue.snapshot().heard, ['left:MD03'], '恢复后听完只登记一次')
})

test('未播完故障按断点回到队首，重试不重复登记', async () => {
  const { speaker, queue } = setupQueue()
  const n = notch('left', 'MD03', '左壁长句凹口段')
  queue.probe(n)
  const first = speaker.spoken[0]!.handle as FakeHandle
  await first.speakThrough(3)
  assert.equal(queue.snapshot().playing?.spokenChars, 3)
  first.fail()

  // 故障瞬间未登记为听完
  assert.deepEqual(queue.snapshot().heard, [])

  // 自动重试：从断点切片续播，而不是从头重念
  assert.equal(speaker.spoken[1]!.text, speaker.spoken[0]!.text.slice(3))
  speaker.spoken[1]!.handle.end()
  assert.deepEqual(queue.snapshot().heard, ['left:MD03'], '听完只登记一次')
})

test('摘机期间入队的换侧风险，戴回后先于普通待播播报', () => {
  const { speaker, queue } = setupQueue()
  queue.probe(notch('left', 'MD03')) // 正在播左壁
  queue.setHeadphones(false) // 左壁半句回队首

  // 摘机时探针划到右壁
  queue.probe(notch('right', 'MD04'))
  assert.equal(queue.snapshot().pending[0]?.side, 'right', '换侧风险仍插队首')
  assert.equal(queue.snapshot().pending[1]?.side, 'left')

  queue.setHeadphones(true)
  assert.equal(speaker.spoken[1]!.text.slice(0, 2), '右壁')
})

test('重复入队防护：已在待播队列里的凹口不重复登记', () => {
  const { queue } = setupQueue()
  const n = notch('left', 'MD03')
  assert.equal(queue.probe(n), true)
  assert.equal(queue.probe(n), false, '正在播报时再扫不重复入队')
})

test('snapshot 不泄漏内部 resumeAt 字段', () => {
  const { queue } = setupQueue()
  queue.probe(notch('left', 'MD03'))
  const pending: Announcement[] = queue.snapshot().pending
  assert.equal(pending.length, 0)
  assert.equal(queue.snapshot().playing?.segmentId, 'MD03')
})
