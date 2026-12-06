import type { Finding, Item, Result } from './types'

export type WallSide = 'left' | 'right'

/**
 * 探针可扫到的一处倒扣（凹口）。同一相邻截面段在左壁、右壁各算一处，
 * segmentId 取自该段靠拔模方向末端的量点截面 id，与 Finding.id 口径一致。
 */
export type Notch = {
  segmentId: string
  segment: string
  side: WallSide
  sideLabel: string
  detail: string
}

const sideLabel: Record<WallSide, string> = { left: '左壁', right: '右壁' }

/** 从演算结果中逐段拆出左、右壁倒扣；「双侧倒扣」会得到同段两处凹口。 */
export function collectNotches(result: Result): Notch[] {
  const notches: Notch[] = []
  for (const finding of result.findings) {
    if (finding.tone !== 'warn' || !finding.value.includes('倒扣')) continue
    const sides: WallSide[] = []
    if (finding.value === '左侧倒扣' || finding.value === '双侧倒扣') sides.push('left')
    if (finding.value === '右侧倒扣' || finding.value === '双侧倒扣') sides.push('right')
    for (const side of sides) {
      notches.push({
        segmentId: finding.id,
        segment: finding.title,
        side,
        sideLabel: sideLabel[side],
        detail: finding.detail,
      })
    }
  }
  return notches
}

export function notchKey(notch: Notch): string {
  return `${notch.side}:${notch.segmentId}`
}

/** 每句播报都先交代哪侧、再交代哪段，保证师傅只听声音就能定位。 */
export function describeNotch(notch: Notch): string {
  return `${notch.sideLabel}，${notch.segment}段，${notch.detail}`
}

/** 探针位置（按拔模方向排序后的截面序号）→ 该位置可扫到的凹口。 */
export function notchesBySegment(items: Item[], result: Result): Map<string, Notch[]> {
  const order = new Map(items.map(item => [item.id, item.name]))
  const map = new Map<string, Notch[]>()
  for (const notch of collectNotches(result)) {
    if (!order.has(notch.segmentId)) continue
    const list = map.get(notch.segmentId) ?? []
    list.push(notch)
    map.set(notch.segmentId, list)
  }
  return map
}
