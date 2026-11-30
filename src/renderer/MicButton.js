import { MicDictation } from './dictation/MicDictation.js'

const ICONS = {
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
}
const icon = name => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`

const STYLE = `
  :host { display: inline-block; --accent: #c96442; --error: #c0392b; }
  button { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; transition: box-shadow .1s; }
  button:hover:not(:disabled) { background: color-mix(in srgb, currentColor 10%, transparent); }
  button:disabled { cursor: default; opacity: .6; }
  :host([state=recording]) button { background: var(--accent); color: #fff; box-shadow: 0 0 0 calc(var(--level, 0) * 8px) color-mix(in srgb, var(--accent) 30%, transparent); }
  :host([state=finishing]) svg { animation: spin 1s linear infinite; }
  :host([error]) button { color: var(--error); }
  @keyframes spin { to { rotate: 360deg; } }
`
let sheet // of it, as a strict Content-Security-Policy blocks a <style>

// so it can be imported while rendering on the server, where it defines nothing
const Element = globalThis.HTMLElement ?? class {}

export class MicButton extends Element {
  static observedAttributes = ['disabled', 'for']
  #dictation = null
  #button
  #field
  #detach = null

  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    if (!sheet) (sheet = new CSSStyleSheet()).replaceSync(STYLE)
    root.adoptedStyleSheets = [sheet]
    root.innerHTML = '<button type="button" part="button"></button>'
    this.#button = this.shadowRoot.querySelector('button')
    this.#button.addEventListener('click', () => {
      if (!globalThis.matchMedia?.('(pointer: coarse)').matches) this.#field.focus() // a touch screen's keyboard would cover it
      this.#dictation.toggle()
    })
  }

  connectedCallback() {
    this.#dictation ??= new MicDictation(this.#render)
    this.#update()
  }

  attributeChangedCallback() {
    if (this.#dictation && this.isConnected) this.#update() // else not on the page yet
  }

  disconnectedCallback() {
    this.#detach?.()
    this.#detach = null
  }

  #update() {
    const id = this.getAttribute('for')
    const field = this.getRootNode().getElementById(id)
    if (!field) throw new Error(`<mic-button for="${id}">: no field with that id`)
    const disabled = this.hasAttribute('disabled')
    if (field !== this.#field || disabled) {
      this.#detach?.()
      this.#detach = null
    }
    this.#field = field
    if (!disabled) this.#detach ??= this.#dictation.attach(field)
    this.#render(this.#dictation)
  }

  #render = ({ state, error, level }) => {
    const button = this.#button
    this.setAttribute('state', state)
    if (error) this.setAttribute('error', error) // for the page to show as it likes
    else this.removeAttribute('error')
    this.style.setProperty('--level', level) // for the page's styles too
    button.disabled = this.hasAttribute('disabled') || state === 'starting' || state === 'finishing'
    button.setAttribute('aria-label', error ? `Dictate: ${error}` : state === 'recording' ? 'Stop dictating' : 'Dictate')
    const shown = { recording: 'stop', finishing: 'loader' }[state] ?? 'mic'
    if (button.dataset.icon !== shown) button.innerHTML = icon(button.dataset.icon = shown) // not on each level: a click whose icon was replaced is lost
  }
}

// once, as a dev server's hot reload runs the module again
if (globalThis.customElements && !customElements.get('mic-button')) customElements.define('mic-button', MicButton)
