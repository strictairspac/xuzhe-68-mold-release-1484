<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Item, Snapshot } from '../core/types'
import { AnnouncementQueue, type QueueSnapshot } from '../core/announcements'
import { BrowserSpeaker, watchHeadphones } from '../core/speech'
import { collectNotches, describeNotch, notchKey, type Notch, type WallSide } from '../core/notches'

const props = defineProps<{ run: Snapshot; items: Item[] }>()

const speaker = new BrowserSpeaker()
const queue = new AnnouncementQueue(speaker, snap => { snapshot.value = snap })

const snapshot = ref<QueueSnapshot>(queue.snapshot())

const direction = computed(() => String(props.run.parameters.direction ?? '向顶口'))
const ordered = computed(() => {
  const ids = props.run.inputs.map(entry => entry.split(' · ').pop() as string)
  const byId = new Map(props.items.map(item => [item.id, item]))
  const picked = ids.map(id => byId.get(id)).filter((item): item is Item => Boolean(item))
  const towardsTop = direction.value === '向顶口'
  return [...picked].sort((a, b) => {
    const za = Number(a.values.z)
    const zb = Number(b.values.z)
    return towardsTop ? za - zb : zb - za
  })
})

const notches = computed<Notch[]>(() => collectNotches(props.run.result))
const notchAt = computed(() => {
  const map = new Map<string, Notch[]>()
  for (const n of notches.value) {
    const list = map.get(n.segmentId) ?? []
    list.push(n)
    map.set(n.segmentId, list)
  }
  return map
})

const wall = ref<WallSide>('left')
const probeIndex = ref(0)
const activeKey = ref<string | undefined>(undefined)
const sweepLog = ref<string[]>([])

const heardSet = computed(() => new Set(snapshot.value.heard))

function sweepTo(index: number, side: WallSide) {
  probeIndex.value = index
  wall.value = side
  const id = ordered.value[index]?.id
  const found = (id ? notchAt.value.get(id) ?? [] : []).filter(n => n.side === side)
  for (const n of found) {
    activeKey.value = notchKey(n)
    if (queue.probe(n)) sweepLog.value.unshift(`扫到：${describeNotch(n)}`)
  }
}

function sweepSide(side: WallSide) {
  if (side === wall.value) return
  // 探针从当前壁划到另一壁：若另一壁同段有倒扣，队列会把它当作换侧风险插队首。
  sweepTo(probeIndex.value, side)
}

function move(step: number) {
  const next = Math.min(ordered.value.length - 1, Math.max(0, probeIndex.value + step))
  sweepTo(next, wall.value)
}

function replay(n: Notch) {
  queue.replay(n)
  sweepLog.value.unshift(`重听：${describeNotch(n)}`)
}

function toggleHeadphones() {
  queue.setHeadphones(!snapshot.value.headphonesOn)
}

// 翻转拔模方向：旧方向待播提示（含在播半句）作废，登记清空后重新累计。
watch(direction, () => {
  queue.flipDirection()
  probeIndex.value = 0
  wall.value = 'left'
  activeKey.value = undefined
  sweepLog.value = []
})

// 切换到另一份演算：同样清空旧队列，避免上一份的提示混入新剖面。
watch(() => props.run.id, () => {
  queue.flipDirection()
  probeIndex.value = 0
  wall.value = 'left'
  activeKey.value = undefined
  sweepLog.value = []
})

const stopWatching = watchHeadphones(connected => queue.setHeadphones(connected))
onBeforeUnmount(() => {
  stopWatching()
  queue.dispose()
})
</script>

<template>
  <section class="panel probe-panel" data-testid="probe-panel">
    <h2>探针剖面跟读</h2>
    <p class="muted">沿{{ direction }}移动探针扫过左右壁；每句先报哪侧、再报哪段。换侧风险插队首，同凹口只报一遍，点名可重听。</p>

    <div class="probe-controls">
      <div class="probe-wall" role="group" aria-label="探针所在壁">
        <button type="button" class="app-button secondary" :disabled="wall === 'left'" @click="sweepSide('left')">划到左壁</button>
        <button type="button" class="app-button secondary" :disabled="wall === 'right'" @click="sweepSide('right')">划到右壁</button>
      </div>
      <div class="probe-step" role="group" aria-label="探针轴向位置">
        <AppButton secondary :disabled="probeIndex === 0" @click="move(-1)">上一道</AppButton>
        <span class="probe-where">{{ ordered[probeIndex]?.name }}（{{ wall === 'left' ? '左壁' : '右壁' }}）</span>
        <AppButton secondary :disabled="probeIndex >= ordered.length - 1" @click="move(1)">下一道</AppButton>
      </div>
      <AppButton secondary :data-testid="'headphones-toggle'" @click="toggleHeadphones">
        {{ snapshot.headphonesOn ? '摘下耳机' : '戴回耳机' }}
      </AppButton>
    </div>

    <ol class="probe-track" :data-wall="wall">
      <li v-for="(item, index) in ordered" :key="item.id" :class="{ on: index === probeIndex }">
        <button type="button" @click="sweepTo(index, wall)">
          <span class="probe-dot" :data-risk="Boolean((notchAt.get(item.id) ?? []).some(n => n.side === wall))" />
          <span class="probe-name">{{ item.name }}</span>
        </button>
      </li>
    </ol>

    <div class="probe-audio" aria-live="polite">
      <StatusPill :tone="snapshot.headphonesOn ? 'good' : 'warn'">{{ snapshot.headphonesOn ? '耳机已连接' : '耳机已摘下·半句暂停' }}</StatusPill>
      <div v-if="snapshot.playing" class="probe-now" data-testid="probe-now">
        <small>正在播报（{{ snapshot.playing.side === 'left' ? '左壁' : '右壁' }}）</small>
        <p>{{ snapshot.playing.text }}</p>
      </div>
      <p v-else class="muted">当前没有正在播报的提示。</p>
      <ul v-if="snapshot.pending.length" class="probe-queue" data-testid="probe-queue">
        <li v-for="ann in snapshot.pending" :key="ann.key" :class="{ urgent: ann.urgent }">
          <StatusPill :tone="ann.urgent ? 'warn' : 'neutral'">{{ ann.side === 'left' ? '左壁' : '右壁' }}·{{ ann.urgent ? '优先' : '排队' }}{{ ann.manual ? '·重听' : '' }}</StatusPill>
          <span>{{ ann.text }}</span>
        </li>
      </ul>
    </div>

    <div class="probe-notches">
      <h3>本剖面倒扣凹口（{{ notches.length }} 处）</h3>
      <p v-if="!notches.length" class="muted">当前演算没有倒扣，探针扫不到凹口。</p>
      <ul v-else class="notch-list">
        <li v-for="n in notches" :key="notchKey(n)" :class="{ active: activeKey === notchKey(n), heard: heardSet.has(notchKey(n)) }">
          <div>
            <strong>{{ n.sideLabel }} · {{ n.segment }}段</strong>
            <small>{{ n.detail }}</small>
          </div>
          <div class="notch-actions">
            <StatusPill v-if="heardSet.has(notchKey(n))" tone="good">已听完</StatusPill>
            <AppButton secondary @click="replay(n)">点名重听</AppButton>
          </div>
        </li>
      </ul>
    </div>

    <ul v-if="sweepLog.length" class="probe-log" aria-label="探针扫描记录">
      <li v-for="(line, i) in sweepLog.slice(0, 6)" :key="i">{{ line }}</li>
    </ul>
  </section>
</template>

<style scoped>
.probe-controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 14px; }
.probe-wall, .probe-step { display: flex; gap: 8px; align-items: center; }
.probe-where { font: 600 13px var(--code); color: var(--accent); white-space: nowrap; }
.probe-track { list-style: none; display: flex; gap: 6px; overflow-x: auto; padding: 0 0 10px; margin: 0 0 14px; }
.probe-track li { flex: 1 0 auto; }
.probe-track button { display: grid; justify-items: center; gap: 5px; padding: 8px 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); min-width: 86px; }
.probe-track li.on button { border-color: var(--accent); background: var(--panel-strong); }
.probe-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--muted); }
.probe-dot[data-risk=true] { background: var(--warn); }
.probe-name { font-size: 12px; }
.probe-audio { border-top: 1px solid var(--line); padding-top: 12px; display: grid; gap: 8px; }
.probe-now { background: var(--panel-strong); padding: 10px 12px; border-left: 3px solid var(--accent); }
.probe-now p { margin: 4px 0 0; color: var(--fg); }
.probe-queue { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.probe-queue li { display: flex; gap: 8px; align-items: center; font-size: 13px; }
.probe-queue li.urgent span { color: var(--warn); font-weight: 600; }
.probe-notches { margin-top: 16px; }
.notch-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.notch-list li { display: flex; justify-content: space-between; gap: 10px; align-items: start; border: 1px solid var(--line); padding: 10px 12px; background: var(--bg); }
.notch-list li.heard { border-color: var(--good); }
.notch-list li.active { outline: 2px solid var(--accent); outline-offset: 1px; }
.notch-list small { display: block; color: var(--muted); margin-top: 3px; }
.notch-actions { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }
.probe-log { list-style: none; padding: 10px 12px 0; margin: 14px 0 0; border-top: 1px dashed var(--line); font-size: 12px; color: var(--muted); display: grid; gap: 4px; }
</style>
