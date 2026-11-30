// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createElement, useState, act } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/renderer/MicButton.js'
import { field, mic, mainProcess, space } from './fakes.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => document.body.replaceChildren()) // one field with id "note" at a time

// A <mic-button> for a field with `text` in it
function micButton(text = '') {
  const claude = mainProcess()
  const textarea = field(text)
  textarea.id = 'note'
  const button = document.createElement('mic-button')
  button.setAttribute('for', 'note')
  document.body.append(button)
  const inner = button.shadowRoot.querySelector('button')
  const click = () => inner.click()
  const recording = () => {
    click()
    return vi.waitFor(() => expect(button.getAttribute('state')).toBe('recording'))
  }
  return { claude, textarea, button, inner, click, recording }
}

describe('<mic-button>', () => {
  it('dictates into its field on a click, and shows its state', async () => {
    const { claude, textarea, button, click, recording } = micButton('Dear Maya, ')
    expect(button.getAttribute('state')).toBe('idle')
    await recording()
    mic.speak([500, -500])
    expect(button.style.getPropertyValue('--level')).toBe('0.5') // Claude Code's level, for the page's styles
    click()
    expect(button.getAttribute('state')).toBe('finishing')
    claude.says({ text: 'how are you?', ended: true })
    expect(textarea.value).toBe('Dear Maya, how are you?')
    expect(button.getAttribute('state')).toBe('idle')
  })

  it('tells the error in its error attribute, for the page to show it', async () => {
    const { claude, button, inner, click } = micButton()
    click()
    claude.says({ text: '', error: 'Dictating needs a claude.ai sign-in', ended: true })
    expect(button.getAttribute('error')).toBe('Dictating needs a claude.ai sign-in')
    expect(inner.title).toBe('') // no tooltip over the page's own
  })

  it('does nothing while disabled, and ends a dictation going on', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { claude, textarea, button, inner, recording } = micButton('Hello ')
    await recording()
    button.setAttribute('disabled', '')
    expect(mic.on).toBe(false)
    expect(inner.disabled).toBe(true)
    textarea.dispatchEvent(space('keydown')) // Space held
    vi.advanceTimersByTime(300)
    expect(claude.calls.filter(([call]) => call === 'begin')).toHaveLength(1)

    button.removeAttribute('disabled')
    expect(inner.disabled).toBe(false)
  })

  it('dictates into the field its for attribute names now', async () => {
    const { claude, button, recording } = micButton()
    const other = field('Hi')
    other.id = 'other'
    button.setAttribute('for', 'other')
    await recording()
    claude.says({ text: 'there', ended: true })
    expect(other.value).toBe('Hi there')
  })

  it('leaves the field unfocused on a touch screen, whose keyboard would cover it', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { textarea, click } = micButton()
    click()
    expect(document.activeElement).not.toBe(textarea)
  })

  it('lets go of the mic when it leaves the page', async () => {
    const { claude, button, recording } = micButton()
    await recording()
    button.remove()
    expect(mic.on).toBe(false)
    expect(claude.listeners.size).toBe(0)
  })

  it("writes into a React field through its onChange, and lets go of the mic when it's unmounted", async () => {
    const claude = mainProcess()
    let text
    function Composer() {
      const [value, setValue] = useState('Dear Maya,')
      text = value
      return createElement('div', null,
        createElement('textarea', { id: 'note', value, onChange: e => setValue(e.target.value) }),
        createElement('mic-button', { for: 'note' }))
    }
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(() => root.render(createElement(Composer)))
    const button = document.querySelector('mic-button')
    const click = () => act(async () => button.shadowRoot.querySelector('button').click())

    await click()
    await vi.waitFor(() => expect(button.getAttribute('state')).toBe('recording'))
    await act(() => claude.says({ text: 'how are you?', ended: true }))
    expect(text).toBe('Dear Maya, how are you?')

    await click()
    await vi.waitFor(() => expect(mic.on).toBe(true))
    act(() => root.unmount())
    expect(mic.on).toBe(false)
    expect(claude.listeners.size).toBe(0)
  })
})
