import { useRef, useState, useEffect } from 'react'
import type { VehicleSuggestion } from './VehicleVision'
import { Camera as CameraIcon } from 'lucide-react'

function frame(video: HTMLVideoElement, plate: boolean) {
  const canvas = document.createElement('canvas')
  const w = video.videoWidth,
    h = video.videoHeight
  const width = plate ? w * 0.9 : Math.min(w, h)
  const height = plate ? Math.min(width / 4, h) : width
  canvas.width = plate ? 960 : 640
  canvas.height = plate ? 240 : 640
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  if (plate) ctx.filter = 'grayscale(1) contrast(150%)'
  ctx.drawImage(
    video,
    (w - width) / 2,
    (h - height) / 2,
    width,
    height,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  return ctx
}
async function readPlate(canvas: HTMLCanvasElement) {
  const { createWorker, PSM } = await import('tesseract.js')
  const base = location.origin + '/ocr/'
  const worker = await createWorker('eng', 1, {
    workerBlobURL: false,
    workerPath: base + 'worker.js',
    corePath: base + 'core.js',
    langPath: base.slice(0, -1),
    errorHandler: () => {},
  })
  try {
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
      tessedit_pageseg_mode: PSM.SINGLE_LINE,
    })
    const { data } = await worker.recognize(canvas)
    return data.text.replace(/[^A-Z0-9]/g, '')
  } finally {
    await worker.terminate()
  }
}

export function Camera({
  plate,
  onRead,
  autoOpen = false,
  onVehicle,
}: {
  plate: boolean
  onRead: (value: string) => void
  autoOpen?: boolean
  onVehicle?: (suggestion: VehicleSuggestion | undefined) => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [open, toggle] = useState(autoOpen)
  const [busy, setBusy] = useState(false)
  const [visionNote, setVisionNote] = useState('')
  const [error, fail] = useState('')
  const callback = useRef(onRead)
  callback.current = onRead
  const generation = useRef(0)
  const vehicleAttempted = useRef(false)
  useEffect(() => {
    if (!open) return
    const current = ++generation.current
    let stream: MediaStream | undefined
    let timer: number | undefined
    async function start() {
      try {
        const camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
          audio: false,
        })
        if (current !== generation.current) {
          camera.getTracks().forEach((t) => t.stop())
          return
        }
        stream = camera
        const v = video.current!
        v.srcObject = camera
        await v.play()
        if (plate) return
        const { default: decode } = await import('jsqr')
        if (current !== generation.current) return
        timer = window.setInterval(() => {
          if (!v.videoWidth || document.hidden) return
          const image = frame(v, false).getImageData(0, 0, 640, 640)
          const qr = decode(image.data, 640, 640)
          if (!qr) return
          if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(qr.data)) {
            fail('Use the printed Parkify ticket QR.')
            return
          }
          clearInterval(timer)
          toggle(false)
          fail('')
          callback.current(qr.data)
        }, 240)
      } catch {
        if (current === generation.current) {
          toggle(false)
          fail('Camera unavailable. Allow camera access or use manual entry below.')
        }
      }
    }
    void start()
    return () => {
      generation.current++
      clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [open, plate])
  async function inferVehicle(v: HTMLVideoElement) {
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')!.drawImage(v, 0, 0)
    const { classifyVehicle } = await import('./VehicleVision')
    return classifyVehicle(canvas)
  }
  async function detectVehicle() {
    const v = video.current
    if (!v?.videoWidth || busy) return
    const current = generation.current
    setBusy(true)
    setVisionNote('Classifying vehicle…')
    try {
      const result = await inferVehicle(v)
      if (current !== generation.current) return
      vehicleAttempted.current = true
      onVehicle?.(result)
      setVisionNote(
        result
          ? 'Vehicle detected. Check the suggested type, then align the plate.'
          : 'Type uncertain. Select it manually, then align the plate.',
      )
    } catch {
      if (current === generation.current)
        setVisionNote('Vehicle recognition unavailable. Select the type manually.')
    } finally {
      setBusy(false)
    }
  }
  async function capture() {
    const v = video.current
    if (!v?.videoWidth) return
    const current = generation.current
    setBusy(true)
    try {
      const plateImage = frame(v, true).canvas
      // If the operator skips the full-vehicle step, also try classification from this frame.
      const detect = vehicleAttempted.current
        ? Promise.resolve()
        : inferVehicle(v)
            .then((result) => {
              if (current === generation.current) {
                vehicleAttempted.current = true
                onVehicle?.(result)
              }
            })
            .catch(() => {
              if (current === generation.current) onVehicle?.(undefined)
            })
      const [number] = await Promise.all([readPlate(plateImage), detect])
      if (generation.current !== current) return
      if (number.length < 7 || number.length > 12) {
        fail('Plate unclear. Centre the plate or type it below.')
        return
      }
      fail('')
      toggle(false)
      callback.current(number)
    } catch {
      if (generation.current === current)
        fail('Could not read the plate. Enter the number manually.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="reader">
      {open && (
        <>
          <div className={plate ? 'view plate' : 'view'}>
            <video ref={video} muted playsInline />
          </div>
          <p>
            {plate
              ? 'Fill the guide with the number plate. Images stay on this device.'
              : 'Centre the printed ticket QR. It scans automatically.'}
          </p>
          {plate && (
            <>
              <p>
                First show the complete vehicle in the preview and detect its type. Then centre its
                registration in the guide.
              </p>
              <div className="cameraControls">
                <button type="button" disabled={busy} onClick={() => void detectVehicle()}>
                  Detect vehicle type
                </button>
                <button type="button" disabled={busy} onClick={() => void capture()}>
                  {busy ? 'Processing…' : 'Capture plate'}
                </button>
              </div>
              {visionNote && <p role="status">{visionNote}</p>}
            </>
          )}
        </>
      )}
      <button
        type="button"
        className="outline"
        onClick={() => {
          fail('')
          toggle(!open)
        }}
      >
        <CameraIcon size={18} />
        {open ? 'Close camera' : plate ? 'Read number plate' : 'Scan ticket QR'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
