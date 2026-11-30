// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { MicDictation } from '../src/renderer/dictation/MicDictation.js'
import { field, space, mic, mainProcess } from './fakes.js'

// A dictation attached to a field with `text` in it
function dictating(text = '', onChange) {
  const claude = mainProcess()
  const textarea = field(text)
  const dictation = new MicDictation(onChange)
  dictation.attach(textarea)
  const recording = () => {
    dictation.start()
    return vi.waitFor(() => expect(dictation.state).toBe('recording'))
  }
  return { claude, textarea, dictation, recording }
}

describe('MicDictation', () => {
  it('writes what is said after the field\'s text, until Claude writes the last words', async () => {
    const states = []
    const { claude, textarea, dictation } = dictating('Dear Maya, ', ({ state }) => states.push(state))
    await dictation.start()
    mic.speak([1, 2])
    mic.speak([3, 4])
    expect(claude.calls.slice(1)).toEqual([['hear', [1, 2]], ['hear', [3, 4]]])
    expect(dictation.level).toBeGreaterThan(0)

    claude.says({ text: 'how are' })
    dictation.stop()
    expect(mic.on).toBe(false)
    expect(dictation.state).toBe('finishing')
    expect(claude.calls.at(-1)).toEqual(['end', claude.id()])
    claude.says({ text: 'how are you?', ended: true })
    expect(textarea.inputs).toEqual(['Dear Maya, how are', 'Dear Maya, how are you?'])
    expect(dictation.state).toBe('idle')
    expect(claude.listeners.size).toBe(0)
    expect(new Set(states)).toEqual(new Set(['starting', 'recording', 'finishing', 'idle']))
  })

  it('keeps the human from typing over it meanwhile', async () => {
    const { dictation, textarea, recording } = dictating()
    const typed = () => textarea.dispatchEvent(new InputEvent('beforeinput', { cancelable: true })) ? 'typed' : 'blocked'
    expect(typed()).toBe('typed')
    await recording()
    expect(typed()).toBe('blocked')
    dictation.cancel()
    expect(typed()).toBe('typed')
  })

  it('ends when the app replaces the text, as when it sends the draft', async () => {
    const { claude, dictation, textarea, recording } = dictating('Dear Maya, ')
    await recording()
    claude.says({ text: 'how are you?' })
    textarea.value = '' // sent
    mic.speak([1, 2])
    expect(mic.on).toBe(false)
    expect(dictation.state).toBe('idle')
    expect(claude.calls.at(-1)).toEqual(['end', claude.id()]) // Claude's side closed too
    claude.says({ text: 'how are you? Bye', ended: true })
    expect(textarea.value).toBe('')
  })

  it('ignores mic pieces on their way as the mic was let go', async () => {
    const { claude, dictation, recording } = dictating()
    await recording()
    dictation.stop()
    mic.speak([5000, -5000])
    expect(dictation.level).toBe(0)
    expect(claude.calls.filter(([call]) => call === 'hear')).toEqual([])
    claude.says({ text: '', ended: true })
    const detach = dictation.attach(field(''))
    await recording()
    detach()
    expect(() => mic.speak([1, 2])).not.toThrow()
  })

  it('writes nothing more once cancelled', async () => {
    const { claude, dictation, textarea, recording } = dictating()
    await recording()
    dictation.cancel()
    claude.says({ text: 'Hello' })
    expect(textarea.inputs).toEqual([])
    expect(mic.on).toBe(false)
    expect(dictation.state).toBe('idle')
  })

  it('does not dictate into a field the app made read-only', () => {
    const { claude, dictation, textarea } = dictating()
    textarea.readOnly = true
    dictation.toggle()
    expect(claude.calls).toEqual([])
  })

  it('tells why Claude would not listen, and lets go of the mic once it opens', async () => {
    const { claude, dictation } = dictating()
    const starting = dictation.start()
    claude.says({ text: '', error: 'Dictating needs a claude.ai sign-in', ended: true })
    expect(dictation.state).toBe('idle')
    await starting
    expect(dictation.error).toBe('Dictating needs a claude.ai sign-in')
    expect(dictation.state).toBe('idle')
    expect(mic.on).toBe(false)
    expect(claude.calls.map(([call]) => call)).toEqual(['begin']) // nothing to end
  })

  it('tells the error that ended it', async () => {
    const { claude, dictation, recording } = dictating()
    await recording()
    claude.says({ text: '', error: 'No audio', ended: true })
    expect(dictation.error).toBe('No audio')
    expect(dictation.state).toBe('idle')
    expect(mic.on).toBe(false)
  })
})

describe('push to talk', () => {
  beforeEach(() => vi.useFakeTimers())

  it('takes back the typed space with an input event, then dictates', () => {
    const { claude, dictation, textarea } = dictating('Hello')
    textarea.dispatchEvent(space('keydown'))
    textarea.value = 'Hello ' // as the browser types it, after the keydown
    vi.advanceTimersByTime(300)
    expect(textarea.inputs).toEqual(['Hello'])
    expect(claude.calls.map(([call]) => call)).toEqual(['begin'])
    dictation.cancel()
  })

  it('stops when the field loses focus while Space is held, as its release then goes elsewhere', async () => {
    const { claude, dictation, textarea } = dictating()
    textarea.dispatchEvent(space('keydown'))
    vi.advanceTimersByTime(300)
    await vi.waitFor(() => expect(dictation.state).toBe('recording'))
    textarea.dispatchEvent(new FocusEvent('blur'))
    expect(dictation.state).toBe('finishing')
    expect(claude.calls.at(-1)).toEqual(['end', claude.id()])
  })

  it('leaves a dictation the button began meanwhile to the button', async () => {
    const { dictation, textarea } = dictating('Hello')
    textarea.dispatchEvent(space('keydown'))
    textarea.value = 'Hello '
    dictation.start() // clicked
    vi.advanceTimersByTime(300)
    textarea.dispatchEvent(space('keyup'))
    await vi.waitFor(() => expect(dictation.state).toBe('recording'))
    expect(textarea.inputs).toEqual([])
    dictation.cancel()
  })

  it('does not dictate into a field the app disabled', () => {
    const { claude, textarea } = dictating('Hello ')
    textarea.disabled = true
    textarea.dispatchEvent(space('keydown'))
    vi.advanceTimersByTime(300)
    expect(claude.calls).toEqual([])
  })
})
