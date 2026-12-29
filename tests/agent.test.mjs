import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentPrompt, parseDecision, permitted } from '../src/main/decision.ts'
import { clickLimit } from '../src/shared/agent.ts'
const frame = {
  title: '本地标题',
  image: '仅图片通道',
  buttons: [{ id: 1, label: '下一页', x: 0.1, y: 0.2, width: 0.2, height: 0.1 }],
  history: [],
}
const step = { action: 'click', id: 1, reason: '查看下一页' }
const decide = (data, current = frame) => parseDecision(JSON.stringify(data), current)
test('只接受本帧中的一个按钮或结束判断', () => {
  assert.deepEqual(decide(step), step)
  assert.deepEqual(parseDecision('```json\n' + JSON.stringify(step) + '\n```', frame), step)
  for (const action of ['done', 'stop'])
    assert.deepEqual(decide({ action, reason: '结束' }), { action, reason: '结束' })
  for (const v of [
    [step],
    null,
    { ...step, id: '1' },
    { ...step, id: 2 },
    { ...step, action: 'run' },
    { ...step, x: 0 },
    { ...step, reason: '' },
    { ...step, action: 'done' },
  ])
    assert.equal(decide(v), undefined)
  assert.equal(parseDecision('not JSON', frame), undefined)
})
test('敏感操作和超出步数均不可执行，仍可核对最后结果', () => {
  for (const label of [
    '确 定',
    '发 送',
    'Ｄｅｌｅｔｅ',
    'Pay now',
    '\u202e下一页',
    '立即付款',
    '清空',
    'Submit',
    '保存并退出',
  ]) {
    assert.equal(permitted(label), false)
    assert.equal(decide(step, { ...frame, buttons: [{ ...frame.buttons[0], label }] }), undefined)
  }
  const last = { ...frame, history: Array(clickLimit).fill('下一页') }
  assert.equal(decide(step, last), undefined)
  assert.equal(decide({ action: 'done', reason: '看到结果' }, last).action, 'done')
})
test('提示词带目标、历史和按钮位置，不拼接标题、图片或底层控件标识', () => {
  const prompt = agentPrompt('找到说明', {
    ...frame,
    history: ['目录'],
    buttons: [{ ...frame.buttons[0], key: '内部标识' }],
  })
  for (const s of ['找到说明', '目录', '下一页', '"x":200', '"y":250'])
    assert.ok(prompt.includes(s))
  for (const s of ['内部标识', frame.title, frame.image]) assert.ok(!prompt.includes(s))
})
