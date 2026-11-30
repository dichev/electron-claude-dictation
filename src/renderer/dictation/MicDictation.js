import { openMic, loudness } from './mic.js'
import { holdSpace } from './holdSpace.js'

const after = (before, said) => [before.trimEnd(), said].filter(Boolean).join(' ')

// What <mic-button> is built on: the mic's audio goes through the preload to the main process's ClaudeDictation, and what
// Claude writes comes back into the attached field, after its text. `onChange` gets the state, error and level as they change
export class MicDictation {
  // state: 'idle', then 'starting', 'recording', and 'finishing' until the last words are written; level: how loud the mic is, 0 to 1
  #snapshot = { state: 'idle', error: null, level: 0 }
  #onChange
  #transport
  #current = null // the dictation starting or going on
  #field = null
  #written = null // the field's text as the dictation left it: the app replaced it if it differs, as when it sent the draft
  #space = holdSpace({
    onHold: draft => {
      this.#write(draft) // the space the press typed, taken back
      this.start()
    },
    onRelease: () => this.stop(),
    disabled: () => !this.#ready(),
  })

  constructor(onChange = () => {}) {
    this.#onChange = onChange
    this.#transport = globalThis.claudeDictation
    if (!this.#transport) throw new Error("No way to Claude: register ClaudeDictation's preload")
  }

  get state() { return this.#snapshot.state }
  get error() { return this.#snapshot.error }
  get level() { return this.#snapshot.level }

  // Writes into a text field, by its events alone, with push to talk on Space. Returns what detaches it, ending a dictation
  // going on, as when the page or component goes away
  attach(field) {
    this.#field = field
    const attached = new AbortController()
    const on = (type, listener) => field.addEventListener(type, listener, { signal: attached.signal })
    on('keydown', this.#space.keydown)
    on('keyup', this.#space.keyup)
    on('blur', this.#space.blur)
    on('beforeinput', e => { if (this.state !== 'idle') e.preventDefault() }) // what is said replaces all after where it began
    return () => {
      this.#space.cancel()
      attached.abort()
      if (this.#field !== field) return
      this.cancel()
      this.#field = null
    }
  }

  async start() {
    if (!this.#ready()) return
    const before = this.#written = this.#field.value
    const current = { id: crypto.randomUUID(), hangUp: () => {} }
    current.unsubscribe = this.#transport.onSaid(said => this.#said(current, before, said))
    this.#current = current
    this.#set({ state: 'starting', error: null })
    this.#transport.begin(current.id) // while the mic opens, as reaching Claude takes longer
    try {
      current.hangUp = await openMic(audio => {
        if (this.#replaced()) return this.cancel()
        this.#transport.hear(current.id, audio)
        this.#set({ level: loudness(audio) })
      })
    } catch (err) {
      this.#end(current)
      return this.#idle(current, { error: err.message }) // no mic, or not allowed to use it
    }
    if (this.#current !== current) return current.hangUp() // ended while the mic opened
    this.#set({ state: 'recording' })
  }

  stop() {
    if (this.state === 'starting') return this.cancel() // let go before the mic opened
    if (this.state !== 'recording') return
    this.#end(this.#current)
    this.#set({ state: 'finishing', level: 0 })
  }

  // Ends now, keeping what is written so far, as when the draft is sent
  cancel() {
    const current = this.#current
    if (!current) return
    this.#end(current)
    this.#idle(current)
  }

  toggle() {
    return this.state === 'recording' ? this.stop() : this.start()
  }

  #said(current, before, { id, text, error, ended }) {
    if (id !== current.id) return
    if (this.#replaced()) return this.cancel()
    if (error) this.#set({ error })
    else this.#write(after(before, text))
    if (!ended) return
    current.hangUp() // already, unless an error ended it
    this.#idle(current)
  }

  #replaced() {
    return this.#field.value !== this.#written
  }

  // idle, with a field to write into: one the app made read-only or disabled isn't dictated into
  #ready() {
    return this.state === 'idle' && this.#field && !this.#field.readOnly && !this.#field.disabled
  }

  // As typing writes it, for React's onChange to see it too: through the browser's own setter, as React tracks the value by
  // overriding the field's. Check it on a React update
  #write(text) {
    const field = this.#field
    const { prototype } = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    this.#written = field.value
  }

  // Lets go of the mic, and has Claude write the last of what it heard, once it has heard it
  #end({ id, hangUp }) {
    hangUp()
    this.#transport.end(id)
  }

  // Back to idle, unless it was cancelled meanwhile
  #idle(current, changes) {
    current.unsubscribe()
    if (this.#current !== current) return
    this.#current = null
    this.#set({ state: 'idle', level: 0, ...changes })
  }

  #set(changes) {
    this.#snapshot = { ...this.#snapshot, ...changes }
    this.#onChange(this.#snapshot)
  }
}
