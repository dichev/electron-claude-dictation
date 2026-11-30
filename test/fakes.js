import { afterEach, beforeEach, vi } from 'vitest'

// A text field with what the human typed, which records each input event
export const field = value => {
  const textarea = document.body.appendChild(document.createElement('textarea'))
  textarea.value = value
  textarea.inputs = []
  textarea.addEventListener('input', () => textarea.inputs.push(textarea.value))
  return textarea
}
export const space = type => new KeyboardEvent(type, { code: 'Space', bubbles: true, cancelable: true })

// A mic of our own: `speak` hands the page a piece of what it hears
export const mic = {}
beforeEach(() => {
  Object.assign(mic, { on: false, speak: samples => mic.node.port.onmessage?.({ data: Int16Array.from(samples) }) })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => {
    mic.on = true
    return { getTracks: () => [{ stop: () => { mic.on = false } }] }
  } } })
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    audioWorklet = { addModule: async () => {} }
    createMediaStreamSource = () => ({ connect: () => {} })
    close() { this.state = 'closed' }
  })
  vi.stubGlobal('AudioWorkletNode', class { port = {}; constructor() { mic.node = this } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// The main process's end, where `says` tells what Claude writes
export function mainProcess() {
  const listeners = new Set()
  const calls = []
  const transport = {
    begin: id => calls.push(['begin', id]),
    hear: (id, audio) => calls.push(['hear', [...audio]]),
    end: id => calls.push(['end', id]),
    onSaid: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const id = () => calls[0][1]
  const says = said => listeners.forEach(listener => listener({ id: id(), ...said }))
  vi.stubGlobal('claudeDictation', transport) // as the preload gives it
  return { calls, says, listeners, id }
}
