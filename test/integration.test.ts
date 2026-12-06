import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from '../src/domain/analysis'
import { collectNotches, notchesBySegment, type Notch } from '../src/core/notches'
import { AnnouncementQueue } from '../src/core/announcements'
import type { Speaker, SpeakerHandle } from '../src/core/announcements'
import type { Item } from '../src/core/types'

/* 构造一段「左壁有凹口」的偏心截面：沿向顶口时左缘先外扩后回收。 */
const items: Item[] = [
  { id: 'S1', name: '一道', group: 'g', values: { z: 0, left: -10, right: 10 }, note: '' },
  { id: 'S2', name: '二道', group: 'g', values: { z: 6, left: -12, right: 12 }, note: '' },
  { id: 'S3', name: '三道', group: 'g', values: { z: 12, left: -11, right: 13 }, note: '' },
]

const params = { direction: '向顶口', tolerance: 0.04, minAngle: 0.8 }

class SyncSpeaker implements Speaker {
  readonly texts: string[] = []
  private end: (() => void) | undefined
  speak(text: string, cb: { onEnd?: () => void }): SpeakerHandle {
    this.texts.push(text)
    this.end = cb.onEnd
    return { start() {}, cancel() {}, finish: () => this.end?.() } as SpeakerHandle & { finish: () => void }
  }
}

test('真实演算链路：左壁凹口被识别，且每句带左右壁与段名', () => {
  const result = evaluate(items, params)
  const notches = collectNotches(result)
  assert.ok(notches.some(n => n.side === 'left' && n.segmentId === 'S3'), '三道截面左缘回收应判左壁倒扣')
  for (const n of notches) {
    assert.match(n.sideLabel + n.segment, /壁/)
  }
})

test('真实演算链路：探针来回扫同一左壁凹口只报一遍，翻转方向后旧提示作废', () => {
  const result = evaluate(items, params)
  const bySegment = notchesBySegment(items, result)
  const leftNotch = (bySegment.get('S3') ?? []).find(n => n.side === 'left') as Notch
  assert.ok(leftNotch)

  const speaker = new SyncSpeaker()
  const queue = new AnnouncementQueue(speaker)

  // 探针两次扫过同一凹口（来回扫）
  assert.equal(queue.probe(leftNotch), true)
  assert.equal(queue.probe(leftNotch), false)
  assert.equal(speaker.texts.length, 1)
  assert.match(speaker.texts[0]!, /^左壁，/)

  // 翻转拔模方向：旧待播作废、登记清空，同凹口在新方向可重新被报
  queue.flipDirection()
  assert.deepEqual(queue.snapshot().heard, [])
  assert.equal(queue.probe(leftNotch), true)
  assert.equal(speaker.texts.length, 2)
})

test('反向抽拔会得到与正向不同的倒扣集合', () => {
  const forward = evaluate(items, params)
  const reverse = evaluate(items, { ...params, direction: '向模底' })
  const f = collectNotches(forward).map(n => `${n.side}:${n.segmentId}`).sort()
  const r = collectNotches(reverse).map(n => `${n.side}:${n.segmentId}`).sort()
  assert.notDeepEqual(f, r)
})
