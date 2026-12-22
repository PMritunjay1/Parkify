import { useRef, useState, useEffect } from 'react'
import { Camera as CameraIcon, CircleCheck } from 'lucide-react'
import { registration } from '../shared/plate.js'
import { findPlate, stackedPlate, readStacked } from './stackedPlate.js'
function frame(video, plate, scale = 0.9) {
  const canvas = document.createElement('canvas')
  const w = video.videoWidth,
    h = video.videoHeight
  const width = plate ? w * scale : Math.min(w, h)
  const height = plate ? Math.min(width / 4, h) : width
  canvas.width = plate ? 960 : 640
  canvas.height = plate ? 240 : 640
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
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
async function plateReader() {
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
    return {
      recognize: (image, stacked) =>
        worker.recognize(image, stacked ? { tessedit_pageseg_mode: PSM.SINGLE_BLOCK } : {}),
      terminate: () => worker.terminate(),
    }
  } catch (error) {
    await worker.terminate()
    throw error
  }
}

function vehicleFrame(video) {
  const width = Math.min(800, video.videoWidth)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round((width * video.videoHeight) / video.videoWidth)
  canvas.getContext('2d').drawImage(video, 0, 0, width, canvas.height)
  return canvas
}

export function CapturedPlate({ capture }) {
  return (
    <div className="capturedPlate">
      <img src={capture.image} alt="Captured registration plate" />
      <div>
        <span>
          <CircleCheck size={17} aria-hidden="true" /> Image captured
        </span>
        <strong>{capture.number}</strong>
      </div>
    </div>
  )
}

export function Camera({ plate, onRead, autoOpen = false, onStart, onClose }) {
  const video = useRef(null)
  const [open, toggle] = useState(autoOpen)
  const [note, status] = useState('')
  const [capture, setCapture] = useState(null)
  const [error, fail] = useState('')
  const callback = useRef(onRead)
  callback.current = onRead

  useEffect(() => {
    if (!open) return
    let cancelled = false,
      stream,
      timer,
      reader,
      lastPlate,
      lastTime,
      timeout
    const scales = [0.9, 0.5, 0.28]
    let crop = 0
    let attempt = 0
    const stop = () => {
      cancelled = true
      clearTimeout(timer)
      clearTimeout(timeout)
      stream?.getTracks().forEach((track) => track.stop())
      void reader?.terminate()
      reader = null
    }
    const unavailable = (text) => {
      if (cancelled) return
      stop()
      toggle(false)
      fail(text)
    }
    function finish(value, vehicle, snapshot) {
      if (cancelled) return
      stop()
      toggle(false)
      fail('')
      callback.current(value, vehicle, snapshot)
    }
    async function start() {
      status('Starting camera…')
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
        audio: false,
      })
      if (cancelled) {
        camera.getTracks().forEach((track) => track.stop())
        return
      }
      stream = camera
      stream.getVideoTracks()[0].onended = () =>
        unavailable('Camera disconnected. Reopen it or enter the details below.')
      const v = video.current
      v.srcObject = stream
      await v.play()
      if (cancelled) return
      let decode
      if (plate) {
        status('Preparing automatic plate detection…')
        timeout = setTimeout(
          () => unavailable('Scanner took too long to load. Try again or type the registration.'),
          30000,
        )
        const worker = await plateReader()
        if (cancelled) {
          await worker.terminate()
          return
        }
        reader = worker
        clearTimeout(timeout)
        status('Reading the plate… Keep it inside the guide.')
      } else {
        decode = (await import('jsqr')).default
        status('Centre the printed ticket QR. It scans automatically.')
      }
      const started = performance.now()
      async function scan() {
        if (cancelled) return
        if (!document.hidden && v.readyState >= 2 && v.videoWidth && v.currentTime !== lastTime) {
          lastTime = v.currentTime
          if (plate) {
            // OCR and classification must describe the same vehicle, even if it moves.
            const full = vehicleFrame(v)
            // Alternate stacked and single-line reads. Retry without the side band
            // on the next stacked pass, keeping the successful crop for confirmation.
            const box = attempt % 2 === 0 && findPlate(full)
            const image = box
              ? stackedPlate(full, box, attempt % 4 === 2)
              : frame(v, true, scales[crop]).canvas
            timeout = setTimeout(
              () => unavailable('Plate reader stopped responding. Retry or use manual entry.'),
              12000,
            )
            const { data } = await reader.recognize(image, !!box)
            clearTimeout(timeout)
            if (cancelled) return
            const text = data.text.trim().replace(/[^A-Z0-9]/g, '')
            const number = box ? readStacked(data.text) : registration(text).number
            if (number && number === lastPlate && !document.hidden) {
              // Stop capture before inference. Only the plate crop stays in the review form.
              const snapshot = { number, image: image.toDataURL('image/jpeg', 0.86) }
              setCapture(snapshot)
              status('Identifying vehicle type…')
              stream.getTracks().forEach((track) => track.stop())
              void reader.terminate()
              reader = null
              const vision = import('./VehicleVision.js')
                .then((m) => m.classifyVehicle(full))
                .catch(() => undefined)
              const result = await Promise.race([
                vision,
                new Promise((resolve) => {
                  timeout = setTimeout(resolve, 6000)
                }),
              ])
              finish(number, result, snapshot)
              return
            }
            // Try a tighter crop when a full vehicle is in view. Confirm on the same crop.
            if (!number) {
              if (!box) crop = (crop + 1) % scales.length
              attempt++
            }
            lastPlate = number
            if (number) {
              status(`Plate detected · ${number}. Hold still to confirm.`)
            } else if (performance.now() - started > 4000) {
              status('Plate unclear. Centre both rows, reduce glare or type the number below.')
            } else if (text.length >= 4 && text.length <= 12) {
              status('Text detected. Keep the entire plate in view.')
            } else {
              status('Reading the plate… Keep it inside the guide.')
            }
          } else {
            const image = frame(v, false).getImageData(0, 0, 640, 640)
            const qr = decode(image.data, 640, 640)
            if (qr && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(qr.data)) {
              finish(qr.data)
              return
            }
            if (qr) fail('Use the printed Parkify ticket QR.')
          }
        } else if (document.hidden) lastPlate = undefined
        if (!cancelled) timer = setTimeout(() => scan().catch(scannerFailed), plate ? 350 : 240)
      }
      void scan().catch(scannerFailed)
    }
    const scannerFailed = () => unavailable('Scanner unavailable. Retry or use manual entry below.')
    void start().catch(() =>
      unavailable('Camera unavailable. Allow camera access or use manual entry below.'),
    )
    return stop
  }, [open, plate])
  return (
    <div className="reader">
      {open && (
        <>
          {capture ? (
            <CapturedPlate capture={capture} />
          ) : (
            <div className={plate ? 'view plate' : 'view'}>
              <video ref={video} muted playsInline />
            </div>
          )}
          <p role="status">{note}</p>
        </>
      )}
      <button
        className={open ? 'quiet' : 'outline'}
        type="button"
        onClick={() => {
          fail('')
          setCapture(null)
          if (!open) onStart?.()
          else onClose?.()
          toggle(!open)
        }}
      >
        <CameraIcon size={18} />
        {open
          ? capture
            ? 'Cancel scan'
            : 'Close camera'
          : plate
            ? 'Scan vehicle'
            : 'Scan ticket QR'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
