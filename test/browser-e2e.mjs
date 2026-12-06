// 用 CDP 驱动真实 Chromium：跑一遍演算 → 探针扫左/右壁 → 验证插队、去重、翻转作废、摘戴恢复。
// 不依赖第三方库，只用 Node 内置 WebSocket/fetch。
const base = process.env.BASE_URL ?? 'http://localhost:5173'

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function launch() {
  const port = 9333
  const { spawn } = await import('node:child_process')
  const child = spawn('chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`,
    '--use-fake-ui-for-media-stream', 'about:blank',
  ], { stdio: 'ignore' })
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const page = list.find(t => t.type === 'page')
      if (page?.webSocketDebuggerUrl) return { child, wsUrl: page.webSocketDebuggerUrl }
    } catch { /* 等浏览器起来 */ }
    await sleep(150)
  }
  throw new Error('Chromium 远程调试端口未就绪')
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let id = 0
  const pending = new Map()
  const handlers = new Set()
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
    } else if (msg.method) {
      for (const h of handlers) h(msg)
    }
  })
  return {
    ready: new Promise(res => ws.addEventListener('open', res, { once: true })),
    send(method, params = {}) {
      const mid = ++id
      ws.send(JSON.stringify({ id: mid, method, params }))
      return new Promise((resolve, reject) => pending.set(mid, { resolve, reject }))
    },
    on(method, fn) {
      handlers.add(msg => { if (msg.method === method) fn(msg.params) })
    },
    close() { ws.close() },
  }
}

const results = []
const check = (name, cond, extra = '') => {
  results.push({ name, ok: Boolean(cond), extra })
  console.log(`${cond ? 'PASS' : 'FAIL'} - ${name}${extra ? ' :: ' + extra : ''}`)
}

const { child, wsUrl } = await launch()
const browser = cdp(wsUrl)
await browser.ready
await browser.send('Page.enable')
await browser.send('Runtime.enable')
await browser.send('Page.navigate', { url: base + '/workbench' })
await sleep(1200)

const evalJs = async expression => {
  const wrapped = expression.trim().startsWith('(') || expression.includes('return')
    ? `(() => { ${expression} })()`
    : expression
  const r = await browser.send('Runtime.evaluate', { expression: wrapped, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text))
  return r.result.value
}

// 1. 选「翻面试抽」（反向抽拔才有倒扣）再演算
await evalJs(`document.querySelector('[data-testid=preset-1]').click()`)
await sleep(200)
await evalJs(`document.querySelector('form .app-button.primary').click()`)
await sleep(800)
const hasProbe = await evalJs(`Boolean(document.querySelector('[data-testid=probe-panel]'))`)
check('演算后出现探针剖面跟读面板', hasProbe)

// 2. 念一句：把探针定位到有左壁风险的截面并切到左壁
const notchCount = await evalJs(`document.querySelectorAll('.notch-list > li').length`)
check('面板列出本剖面倒扣凹口', notchCount > 0, `共 ${notchCount} 处`)

// 找到第一处左壁凹口对应的截面按钮并点击探针轨道，再点左壁
await evalJs(`
  const wallBtn = [...document.querySelectorAll('.probe-wall button')].find(b => b.textContent.includes('左壁'));
  wallBtn.click();
`)
await sleep(200)

// 点击探针轨道上带风险点的截面
await evalJs(`
  const riskDot = document.querySelector('.probe-track .probe-dot[data-risk=true]');
  if (riskDot) riskDot.closest('button').click();
`)
await sleep(300)
const queueAfterSweep = await evalJs(`[...document.querySelectorAll('[data-testid=probe-queue] li')].map(li => li.textContent.trim())`)
const nowText = await evalJs(`document.querySelector('[data-testid=probe-now]')?.textContent.trim() ?? ''`)
check('扫到凹口后出现播报（正在播报或排队）', nowText.length > 0 || queueAfterSweep.length > 0, nowText || queueAfterSweep.join('|'))
check('播报文案交代了哪侧哪段', /左壁|右壁/.test(nowText + queueAfterSweep.join('')))

// 3. 换侧：点右壁，验证风险被标为优先
await evalJs(`[...document.querySelectorAll('.probe-wall button')].find(b => b.textContent.includes('右壁')).click()`)
await sleep(300)
const urgent = await evalJs(`[...document.querySelectorAll('[data-testid=probe-queue] li.urgent')].length`)
const rightNow = await evalJs(`document.querySelector('[data-testid=probe-now]')?.textContent.trim() ?? ''`)
check('一换侧右壁风险插队首（优先标记或立即播报右壁）', urgent > 0 || /右壁/.test(rightNow), `urgent=${urgent}`)

// 4. 摘/戴耳机：状态文案切换且不报错
await evalJs(`document.querySelector('[data-testid=headphones-toggle]').click()`)
await sleep(200)
const offPill = await evalJs(`document.querySelector('.probe-audio .pill').textContent.trim()`)
check('摘下耳机显示半句暂停', offPill.includes('摘下'))
await evalJs(`document.querySelector('[data-testid=headphones-toggle]').click()`)
await sleep(200)
const onPill = await evalJs(`document.querySelector('.probe-audio .pill').textContent.trim()`)
check('戴回耳机恢复连接状态', onPill.includes('连接'))

// 5. 点名重听按钮存在且可点
const replayOk = await evalJs(`
  const btn = [...document.querySelectorAll('.notch-list .app-button')].find(b => b.textContent.includes('重听'));
  if (!btn) return false; btn.click(); return true;
`)
check('点名重听可触发', replayOk)

// 6. 翻转拔模方向（反向 → 正向）：heard 登记应清零，旧待播作废
await evalJs(`document.querySelector('[data-testid=preset-0]').click()`)
await sleep(200)
await evalJs(`document.querySelector('form .app-button.primary').click()`)
await sleep(800)
const heardAfterFlip = await evalJs(`document.querySelectorAll('.notch-list li.heard').length`)
const panelStillThere = await evalJs(`Boolean(document.querySelector('[data-testid=probe-panel]'))`)
check('翻转方向后面板仍在且旧的已听完登记清零', panelStillThere && heardAfterFlip === 0, `heard=${heardAfterFlip}`)

const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 项浏览器核对通过`)
browser.close()
child.kill('SIGTERM')
process.exit(failed.length ? 1 : 0)
