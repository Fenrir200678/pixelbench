import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildGraph, profiles } from '../server/profiles.mjs'
import { inspectControlNet, pixelPerfect, preprocessGraph, registry } from '../server/profiles/controlnet.mjs'

// A 1×1 PNG is enough for the preview graph, which only reads the header.
const png = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
    '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
).toString('base64')
const sdxlFile = 'controlnet-union-sdxl-1.0.safetensors'
const cannyFile = 'diffusers_xl_canny_full.safetensors'
const funFile = 'Z-Image-Turbo-Fun-Controlnet-Union.safetensors'
const allPreprocessors = registry.preprocessors.map(({ id }) => id)

function profileFor(id, files) {
  const definition = profiles.find((p) => p.definition.id === id).definition
  const profile = {
    ...definition,
    models: [],
    choices: {},
    controlnetCatalog: { files, preprocessors: allPreprocessors }
  }
  for (const [key, parameter] of Object.entries(profile.parameters)) {
    if (typeof parameter.default === 'string') profile.choices[key] = [parameter.default]
  }
  return profile
}

const unit = (overrides = {}) => ({
  image: 'control-payload',
  preprocessor: 'canny',
  model: cannyFile,
  type: 'canny',
  weight: 0.8,
  start: 0,
  end: 0.6,
  resolution: 512,
  a: 100,
  b: 200,
  ...overrides
})
const create = { tool: 'create', prompt: 'a house', seed: 3, size: [1024, 1024] }

test('SDXL applies chained ControlNets to the sampler conditioning', () => {
  const profile = profileFor('sdxl-t2i', [sdxlFile, cannyFile])
  const { graph, files, controlnets } = buildGraph(
    profile,
    { ...create, controlnets: [unit(), unit({ model: sdxlFile, type: 'depth', preprocessor: 'none', weight: 1 })] },
    'job'
  )
  assert.deepEqual(graph.sample.inputs.positive, ['controlnet2Apply', 0])
  assert.deepEqual(graph.sample.inputs.negative, ['controlnet2Apply', 1])
  assert.deepEqual(graph.controlnet1Apply.inputs.positive, ['positive', 0])
  assert.deepEqual(graph.controlnet2Apply.inputs.positive, ['controlnet1Apply', 0])
  assert.equal(graph.controlnet1Apply.inputs.strength, 0.8)
  assert.equal(graph.controlnet1Apply.inputs.end_percent, 0.6)
  assert.equal(graph.controlnet1Preprocess.class_type, 'CannyEdgePreprocessor')
  assert.equal(graph.controlnet1Preprocess.inputs.low_threshold, 100)
  assert.equal(graph.controlnet1Preprocess.inputs.resolution, 512)
  assert.deepEqual(graph.controlnet1Apply.inputs.image, ['controlnet1Preprocess', 0])
  // The plain canny model takes no type, the union model gets its depth type. No preprocessor means the image itself.
  assert.equal(graph.controlnet1Type, undefined)
  assert.equal(graph.controlnet2Type.inputs.type, 'depth')
  assert.deepEqual(graph.controlnet2Apply.inputs.control_net, ['controlnet2Type', 0])
  assert.deepEqual(graph.controlnet2Apply.inputs.image, ['controlnet2Image', 0])
  assert.equal(graph.controlnet1Image.inputs.image, 'job/controlnet1.png')
  assert.deepEqual(
    files.filter(({ name }) => name.startsWith('controlnet')).map(({ name, size }) => [name, size]),
    [
      ['controlnet1.png', [1024, 1024]],
      ['controlnet2.png', [1024, 1024]]
    ]
  )
  assert.deepEqual(controlnets, [
    { model: cannyFile, weight: 0.8 },
    { model: sdxlFile, weight: 1 }
  ])
})

test('SDXL inpaint applies the ControlNet before the inpaint conditioning', () => {
  const profile = profileFor('sdxl-inpaint', [cannyFile])
  const data = { ...create, tool: 'inpaint', image: 'image', mask: 'mask', controlnets: [unit()] }
  const { graph } = buildGraph(profile, data, 'job')
  assert.deepEqual(graph.conditioning.inputs.positive, ['controlnet1Apply', 0])
  assert.deepEqual(graph.conditioning.inputs.negative, ['controlnet1Apply', 1])
  assert.deepEqual(graph.sample.inputs.positive, ['conditioning', 0])
})

for (const [id, modelRef] of [
  ['zimage-turbo-t2i', ['shift', 0]],
  ['qwen21-t2i', ['cache', 0]],
  ['qwen21-turbo', ['cache', 0]]
]) {
  test(id + ' chains the Fun ControlNet patch after the model', () => {
    const profile = profileFor(id, [funFile])
    const tool = profile.tools.includes('create') ? 'create' : 'edit'
    const data = {
      ...create,
      tool,
      image: tool === 'edit' ? 'image' : undefined,
      controlnets: [unit({ model: funFile })]
    }
    const { graph } = buildGraph(profile, data, 'job')
    const consumer = graph.guide ?? graph.sample
    assert.deepEqual(consumer.inputs.model, ['controlnet1Apply', 0])
    assert.equal(graph.controlnet1Apply.class_type, 'ZImageFunControlnet')
    assert.deepEqual(graph.controlnet1Apply.inputs.model, modelRef)
    assert.deepEqual(graph.controlnet1Apply.inputs.model_patch, ['controlnet1Loader', 0])
    assert.equal(graph.controlnet1Loader.class_type, 'ModelPatchLoader')
    assert.equal(graph.controlnet1Apply.inputs.start_percent, 0)
  })
}

test('hires option keeps units to their pass and scales the control image', () => {
  const profile = { ...profileFor('sdxl-t2i', [cannyFile]), upscalerCatalog: ['4x.pth'] }
  const units = [unit({ hires: 'low' }), unit({ hires: 'high', pixelPerfect: true }), unit()]
  const render = buildGraph(profile, { ...create, controlnets: units }, 'job').graph
  assert.ok(render.controlnet1Apply && !render.controlnet2Apply && render.controlnet3Apply)
  const hires = { upscaler: '4x.pth', strength: 0.3, steps: 0, size: [1536, 1536], tiled: false }
  // The hires job sends the render as its image. Only the PNG header is read for its size.
  const source = Buffer.from(png, 'base64')
  source.writeUInt32BE(1024, 16)
  source.writeUInt32BE(1024, 20)
  const data = {
    ...create,
    tool: 'upscale',
    size: [1536, 1536],
    image: source.toString('base64'),
    hires,
    controlnets: units
  }
  const { graph, files } = buildGraph(profile, data, 'job')
  assert.ok(!graph.controlnet1Apply && graph.controlnet2Apply && graph.controlnet3Apply)
  assert.equal(graph.controlnet2Scale.inputs.width, 1536)
  assert.deepEqual(graph.controlnet2Preprocess.inputs.image, ['controlnet2Scale', 0])
  assert.equal(graph.controlnet2Preprocess.inputs.resolution, 1536)
  assert.equal(files.find(({ name }) => name === 'controlnet2.png').size, undefined)
})

test('ControlNet units are validated', () => {
  const profile = profileFor('sdxl-t2i', [cannyFile])
  const run =
    (units, target = profile) =>
    () =>
      buildGraph(target, { ...create, controlnets: units }, 'job')
  assert.throws(run([unit(), unit(), unit(), unit()]), /Too many/)
  assert.throws(run([unit({ model: 'missing.safetensors' })]), /unavailable/)
  assert.throws(run([unit({ image: undefined })]), /control image/)
  assert.throws(run([unit({ preprocessor: 'nope' })]), /preprocessor/)
  assert.throws(run([unit({ weight: 3 })]), /weight/)
  assert.throws(run([unit({ start: 0.7, end: 0.5 })]), /timestep/)
  assert.throws(run([unit({ a: 999 })]), /low_threshold/)
  assert.throws(run([unit({ resolution: 10 })]), /resolution/)
  assert.throws(run([unit({ resolution: undefined })]), /resolution/)
  assert.throws(run([unit({ hires: 'later' })]), /hires/)
  const plain = profileFor('flux2-klein-9b-t2i', [])
  assert.throws(run([unit()], plain), /does not support/)
  const unavailable = { ...profile, controlnetCatalog: { files: [cannyFile], preprocessors: ['none'] } }
  assert.throws(run([unit()], unavailable), /preprocessor unavailable/)
})

test('inspection offers fallbacks only while the preferred preprocessor is missing', () => {
  const core = inspectControlNet(
    { Canny: {}, ImageInvert: {}, ControlNetLoader: {}, ControlNetApplyAdvanced: {} },
    [],
    []
  )
  assert.deepEqual(
    core.preprocessors.map(({ id }) => id),
    ['none', 'invert', 'canny_core']
  )
  assert.equal(core.apply, true)
  assert.equal(core.patch, false)
  const aux = inspectControlNet(
    { Canny: {}, CannyEdgePreprocessor: {} },
    [cannyFile],
    [funFile, 'Z-Image-Fun-Controlnet-Union-2.1.safetensors']
  )
  assert.deepEqual(
    aux.preprocessors.map(({ id }) => id),
    ['none', 'canny']
  )
  assert.deepEqual(aux.models[0], { file: cannyFile, family: 'sdxl', union: false })
  assert.deepEqual(aux.patches[0], { file: funFile, family: 'zimage-turbo', union: true })
  assert.deepEqual(aux.patches[1], {
    file: 'Z-Image-Fun-Controlnet-Union-2.1.safetensors',
    family: 'zimage',
    union: true
  })
})

test('the preprocessor preview builds a small graph', () => {
  const { graph, files } = preprocessGraph(
    { image: png, preprocessor: 'canny', pixelPerfect: true, a: 50, b: 150, size: [832, 1216] },
    'job',
    allPreprocessors
  )
  assert.equal(graph.preprocess.class_type, 'CannyEdgePreprocessor')
  assert.equal(graph.preprocess.inputs.resolution, pixelPerfect([832, 1216]))
  assert.deepEqual(graph.preview.inputs.images, ['preprocess', 0])
  assert.equal(files[0].name, 'image.png')
  assert.throws(() => preprocessGraph({ image: png, preprocessor: 'none' }, 'job', allPreprocessors), /nothing/)
  for (const size of [[], [512], [512, 512, 512]]) {
    assert.throws(
      () => preprocessGraph({ image: png, preprocessor: 'canny', pixelPerfect: true, size }, 'job', allPreprocessors),
      /Invalid preview size/
    )
  }
})
