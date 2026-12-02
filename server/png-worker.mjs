import { parentPort } from 'node:worker_threads'
import { PNG } from 'pngjs'

// Transfers unpooled buffers zero-copy; copies slices from Node's shared pool so detaching does not corrupt it.
function transferable(buffer) {
  if (buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength) {
    return new Uint8Array(buffer.buffer, 0, buffer.byteLength)
  }
  return new Uint8Array(buffer)
}

// Runs PNG codec calls off the main thread so large images do not block the bridge event loop.
parentPort.on('message', ({ id, op, bytes, width, height }) => {
  try {
    const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (op === 'decode') {
      const png = PNG.sync.read(view)
      const data = transferable(png.data)
      parentPort.postMessage({ id, width: png.width, height: png.height, data }, [data.buffer])
    } else {
      const png = PNG.sync.write({ width, height, data: view }, { colorType: 6, inputColorType: 6, deflateLevel: 3 })
      const data = transferable(png)
      parentPort.postMessage({ id, data }, [data.buffer])
    }
  } catch (error) {
    parentPort.postMessage({ id, error: error.message })
  }
})
