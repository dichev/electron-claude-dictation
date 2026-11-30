const SAMPLE_RATE = 16_000 // what Claude hears

// Claude takes the mic's raw samples, which a page reaches only in a worklet (MediaRecorder gives compressed audio): it turns
// them into 16-bit ones, and hands them over 2048 at a time, an eighth of a second. Inlined, for any bundler to load it
const WORKLET = `
registerProcessor('pieces', class extends AudioWorkletProcessor {
  piece = new Int16Array(2048)
  filled = 0
  process([[samples]]) {
    if (!samples) return true
    for (const sample of samples) this.piece[this.filled++] = Math.max(-1, Math.min(1, sample)) * 0x7fff
    if (this.filled === this.piece.length) {
      this.port.postMessage(this.piece, [this.piece.buffer])
      this.piece = new Int16Array(2048)
      this.filled = 0
    }
    return true
  }
})`
let worklet

// How loud a piece of the mic's samples is, from 0 to 1, as Claude Code's CLI has it
export const loudness = samples => Math.sqrt(Math.min(Math.hypot(...samples) / Math.sqrt(samples.length) / 2000, 1))

// Opens the mic and hands `onPiece` what it hears as it comes, as 16 kHz mono samples (an Int16Array). Resolves to what lets
// go of it
export async function openMic(onPiece) {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
  let context, pieces
  const hangUp = () => {
    mic.getTracks().forEach(track => track.stop()) // or the mic stays on
    if (pieces) pieces.port.onmessage = null // and drops the pieces already on their way
    if (context && context.state !== 'closed') context.close()
  }
  try {
    context = new AudioContext({ sampleRate: SAMPLE_RATE }) // which the mic's audio is resampled to
    worklet ??= URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    await context.audioWorklet.addModule(worklet)
    pieces = new AudioWorkletNode(context, 'pieces')
    pieces.port.onmessage = ({ data }) => onPiece(data)
    context.createMediaStreamSource(mic).connect(pieces)
  } catch (err) {
    hangUp()
    throw err
  }
  return hangUp
}
