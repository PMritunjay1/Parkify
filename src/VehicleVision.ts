import type { Kind } from '../shared/parking'
export type VehicleSuggestion = { kind: Kind; confidence: number; label: string }
export function toVehicleKind(label: string): Kind | undefined {
  if (/jinrikisha|rickshaw|tricycle|three.wheeler/i.test(label)) return 'Auto'
  if (/motor scooter|moped|motorcycle|motorbike/i.test(label)) return 'Motorcycle'
  if (
    /minivan|minibus|jeep|pickup|truck|bus|recreational vehicle|limousine|sport utility/i.test(
      label,
    )
  )
    return 'Large'
  if (/sports car|racer|cab,|taxi|convertible|beach wagon|passenger car|car wheel/i.test(label))
    return 'Compact'
}
let model: Promise<import('@tensorflow/tfjs').LayersModel> | undefined
export async function classifyVehicle(
  canvas: HTMLCanvasElement,
): Promise<VehicleSuggestion | undefined> {
  const tf = await import('@tensorflow/tfjs')
  const { IMAGENET_CLASSES } = await import('@tensorflow-models/mobilenet/dist/imagenet_classes')
  await tf.ready()
  model ??= tf.loadLayersModel('/vehicle-model/model.json').catch((error) => {
    model = undefined
    throw error
  })
  const network = await model
  const scores = tf.tidy(() => {
    const input = tf.browser
      .fromPixels(canvas)
      .resizeBilinear([224, 224])
      .toFloat()
      .div(127.5)
      .sub(1)
      .expandDims(0)
    return (network.predict(input) as import('@tensorflow/tfjs').Tensor).reshape([-1])
  })
  try {
    const values = await scores.data()
    const ranked = Array.from(values, (probability, index) => ({
      probability,
      label: IMAGENET_CLASSES[index] ?? '',
    })).sort((a, b) => b.probability - a.probability)
    const top = ranked[0]
    const kind = toVehicleKind(top.label)
    // ImageNet's broad vehicle labels are suggestions. Require driver/staff confirmation.
    return kind && top.probability >= 0.25
      ? { kind, confidence: top.probability, label: top.label }
      : undefined
  } finally {
    scores.dispose()
  }
}
