import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WindowTickets, resolveWindow } from '../src/main/tickets.ts'
const item = { id: 'window:105:0', name: '订单登记' }
test('只列出其他应用的具名窗口，不接受屏幕、自己的窗口或伪造票据', () => {
  const pool = new WindowTickets()
  const entries = pool.list(
    [
      item,
      { id: 'screen:1:0', name: 'Desktop' },
      { id: 'window:106:1', name: 'own' },
      { id: 'window:107:0', name: ' ' },
      { id: 'window:108:0', name: 'BYOCursor' },
    ],
    'window:108:0',
  )
  assert.deepEqual(
    entries.map((x) => x.title),
    [item.name],
  )
  assert.equal(pool.arm(item.id), false)
  assert.equal(pool.pending, false)
})
test('窗口票据一次有效，刷新即失效，目标改名或消失时拒绝捕获', () => {
  const pool = new WindowTickets()
  const next = () => pool.list([item], '')[0].ticket
  const old = next()
  next()
  assert.equal(pool.arm(old), false)
  assert.ok(pool.arm(next()))
  const selected = pool.take()
  assert.equal(pool.take(), undefined)
  assert.equal(resolveWindow([item], selected), item)
  assert.equal(resolveWindow([], selected), undefined)
  assert.equal(resolveWindow([{ ...item, name: '另一个文件' }], selected), undefined)
})
