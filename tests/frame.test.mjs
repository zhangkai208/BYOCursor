import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  oneFrame,
  fitFrame,
  BlackFrameError,
  looksBlack,
  readVisibleFrame,
} from '../src/renderer/src/frame.ts'

function media(audio = false) {
  let stopped = 0
  const video = {
    stop() {
      stopped++
    },
  }
  const mic = {
    stop() {
      stopped++
    },
  }
  return {
    getVideoTracks: () => [video],
    getAudioTracks: () => (audio ? [mic] : []),
    getTracks: () => (audio ? [mic, video] : [video]),
    count: () => stopped,
  }
}
test('横竖屏等比压缩、小窗口不放大、拒绝空帧', () => {
  assert.deepEqual(fitFrame(3840, 2160), { width: 1440, height: 810 })
  assert.deepEqual(fitFrame(1080, 1920), { width: 810, height: 1440 })
  assert.deepEqual(fitFrame(800, 600), { width: 800, height: 600 })
  assert.throws(() => fitFrame(0, 800))
})
test('截图成功、编码异常和意外音频都立即关闭所有轨道', async () => {
  const good = media(),
    bad = media(),
    mic = media(true)
  assert.equal(
    await oneFrame(
      async () => good,
      async () => 'frame',
    ),
    'frame',
  )
  await assert.rejects(
    oneFrame(
      async () => bad,
      async () => {
        throw Error('encode failed')
      },
    ),
    /encode failed/,
  )
  await assert.rejects(
    oneFrame(
      async () => mic,
      async () => assert.fail(),
    ),
    /invalid source/,
  )
  assert.deepEqual([good.count(), bad.count(), mic.count()], [1, 1, 2])
})
test('超时后关闭迟到的视频流，不再读取画面', async () => {
  const source = media()
  const { promise, resolve } = Promise.withResolvers()
  let read = false
  await assert.rejects(
    oneFrame(
      () => promise,
      async () => {
        read = true
      },
      5,
    ),
    /timeout/,
  )
  resolve(source)
  await new Promise(setImmediate)
  assert.equal(source.count(), 1)
  assert.equal(read, false)
})
test('关闭对话框时立即结束正在编码的流；已取消时不申请新流', async () => {
  const controller = new AbortController()
  const source = media()
  const started = Promise.withResolvers()
  const result = oneFrame(
    async () => source,
    () => {
      started.resolve()
      return new Promise(() => {})
    },
    8000,
    controller.signal,
  )
  await started.promise
  controller.abort()
  await assert.rejects(result, /cancelled/)
  assert.equal(source.count(), 1)
  await assert.rejects(
    oneFrame(
      () => assert.fail(),
      () => assert.fail(),
      8000,
      controller.signal,
    ),
    { name: 'AbortError' },
  )
})

test('纯黑、近黑和只有小光标的画面不可用，深色界面仍可读取', () => {
  const pixels = new Uint8ClampedArray(640 * 480 * 4)
  assert.equal(looksBlack(pixels), true)
  pixels.fill(5)
  pixels.fill(255, 0, 20 * 20 * 4)
  assert.equal(looksBlack(pixels), true)
  pixels.fill(255, 0, 640 * 12 * 4)
  assert.equal(looksBlack(pixels), false)
  assert.equal(looksBlack(pixels.fill(24)), false)
})
test('黑帧后等到有效画面才返回，全黑时有界停止，不重试其他错误', async () => {
  const signal = new AbortController().signal
  let tries = 0
  const wait = async () => {
    tries++
  }
  const black = () => {
    throw new BlackFrameError()
  }
  assert.equal(await readVisibleFrame(() => (tries < 3 ? black() : 'ok'), wait, signal), 'ok')
  assert.equal(tries, 3)
  tries = 0
  await assert.rejects(readVisibleFrame(black, wait, signal), BlackFrameError)
  assert.equal(tries, 10)
  tries = 0
  await assert.rejects(
    readVisibleFrame(
      () => {
        throw Error('closed')
      },
      wait,
      signal,
    ),
    /closed/,
  )
  assert.equal(tries, 1)
})
test('等待有效帧时取消，不再绘制画面', async () => {
  const control = new AbortController()
  await assert.rejects(
    readVisibleFrame(
      () => assert.fail(),
      async () => control.abort(),
      control.signal,
    ),
    { name: 'AbortError' },
  )
})
