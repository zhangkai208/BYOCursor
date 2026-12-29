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
  read: (stream: MediaStream) => Promise<string>,
  timeoutMs = 8000,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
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
    return read(media)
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
    clearTimeout(timer)
    if (stream) stop(stream)
  }
}

async function encodeFrame(stream: MediaStream) {
  const video = document.createElement('video')
  video.muted = true
  video.srcObject = stream
  try {
    await video.play()
    if (stream.getVideoTracks()[0].readyState !== 'live') throw Error('closed')
    const canvas = document.createElement('canvas')
    const { width, height } = fitFrame(video.videoWidth, video.videoHeight)
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw Error('no canvas')
    ctx.drawImage(video, 0, 0, width, height)
    const result = canvas.toDataURL('image/jpeg', 0.88)
    if (!result.startsWith('data:image/jpeg;base64,') || result.length > 4194304)
      throw Error('invalid image')
    return result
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
