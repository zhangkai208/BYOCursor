// A screenshot is a local, single-use frame, never a persistent video connection.
export function fitFrame(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2) {
    throw new Error('empty frame')
  }
  const scale = Math.min(1, 1440 / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export async function oneFrame(
  open: () => Promise<MediaStream>,
  read: (stream: MediaStream, signal: AbortSignal) => Promise<string>,
  timeoutMs = 8000,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const lifetime = new AbortController()
  let stream: MediaStream | undefined
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = (media: MediaStream) => media.getTracks().forEach((track) => track.stop())
  let rejectCancel!: (err: Error) => void
  const cancel = new Promise<never>((_, reject) => {
    rejectCancel = reject
  })
  const abort = () => rejectCancel(new Error('cancelled'))
  const capture = open().then((media) => {
    if (expired || signal?.aborted) {
      stop(media)
      throw Error('expired')
    }
    stream = media
    if (media.getVideoTracks().length !== 1 || media.getAudioTracks().length)
      throw Error('invalid source')
    return read(media, lifetime.signal)
  })
  try {
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    return await Promise.race([
      cancel,
      capture,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('capture timeout')), timeoutMs)
      }),
    ])
  } finally {
    signal?.removeEventListener('abort', abort)
    expired = true
    lifetime.abort()
    clearTimeout(timer)
    if (stream) stop(stream)
  }
}

export class BlackFrameError extends Error {}

// Allow dark themes, but ignore a small bright cursor on an otherwise black window.
export function looksBlack(pixels: Uint8ClampedArray) {
  const limit = (pixels.length / 4) * 0.003
  let visible = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 12 && ++visible > limit) return false
  }
  return true
}

function toJpeg(source: CanvasImageSource, w: number, h: number) {
  const { width, height } = fitFrame(w, h)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) throw Error('no canvas')
  ctx.drawImage(source, 0, 0, width, height)
  if (looksBlack(ctx.getImageData(0, 0, width, height).data)) throw new BlackFrameError()
  const result = canvas.toDataURL('image/jpeg', 0.88)
  if (!result.startsWith('data:image/jpeg;base64,') || result.length > 4194304)
    throw Error('invalid image')
  return result
}

// A static window may not deliver a new frame callback. Bound each wait as well
// as the total number of attempts, and detach the callback when the dialog closes.
function nextFrame(video: HTMLVideoElement, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const id = video.requestVideoFrameCallback(done)
    const timer = setTimeout(done, 250)
    signal.addEventListener('abort', done, { once: true })
    function done() {
      clearTimeout(timer)
      video.cancelVideoFrameCallback(id)
      signal.removeEventListener('abort', done)
      resolve()
    }
  })
}

export async function readVisibleFrame(
  read: () => string,
  wait: () => Promise<void>,
  signal: AbortSignal,
) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    await wait()
    signal.throwIfAborted()
    try {
      return read()
    } catch (error) {
      if (!(error instanceof BlackFrameError) || attempt >= 9) throw error
    }
  }
}

async function encodeFrame(stream: MediaStream, signal: AbortSignal) {
  const video = document.createElement('video')
  video.muted = true
  video.srcObject = stream
  try {
    await video.play()
    return await readVisibleFrame(
      () => {
        if (stream.getVideoTracks()[0].readyState !== 'live') throw Error('closed')
        return toJpeg(video, video.videoWidth, video.videoHeight)
      },
      () => nextFrame(video, signal),
      signal,
    )
  } finally {
    video.pause()
    video.srcObject = null
  }
}

export async function captureWindow(ticket: string, signal: AbortSignal) {
  if (!(await window.byocursor.armWindow(ticket))) throw Error('invalid selection')
  return oneFrame(
    () => navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }),
    encodeFrame,
    8000,
    signal,
  )
}

// Only decode the image supplied by an explicit paste event. Never poll the clipboard.
export async function pastedFrame(file: File) {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 16 * 1024 * 1024)
    throw Error('invalid clipboard image')
  const bitmap = await createImageBitmap(file)
  try {
    return toJpeg(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}
