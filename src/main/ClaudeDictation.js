import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { claudeAiToken } from './claudeLogin.js'

// Claude Code's own dictation: where it sends what the mic hears, and how it describes the audio
const VOICE_STREAM = 'wss://api.anthropic.com/api/ws/speech_to_text/voice_stream'
const AUDIO = { encoding: 'linear16', sample_rate: 16_000, channels: 1, endpointing_ms: 300, utterance_end_ms: 1000, language: 'en', use_conversation_engine: true }

const LEFT_AFTER = 10_000 // a dictation whose mic sends no more, like a closed, reloaded or crashed page's, ends by itself
const MIC_WITHIN = 60_000 // or that never sends: the human may be a while allowing the mic, the first time on macOS
const ENDS_WITHIN = 5_000 // how long Claude may take to write the last words
const OPENS_WITHIN = 10_000 // how long Claude may take to answer, while what the mic hears is held for it
const END = JSON.stringify({ type: 'CloseStream' })
const LOCAL = ['localhost', '127.0.0.1', '[::1]'] // the hosts a page reaches this computer by
// The app's own pages, not a site a window was taken to nor its blob: or about: pages
function ownPage(url, protocols) {
  const page = URL.parse(url)
  if (!page) return false
  const { protocol, hostname } = page
  if (/^https?:$/.test(protocol)) return LOCAL.includes(hostname)
  return protocol === 'file:' || protocols.isProtocolHandled(protocol.slice(0, -1))
}
const CHANNEL = 'claude-dictation' // the preload's IPC channel

export const preload = fileURLToPath(new URL('../preload/preload.cjs', import.meta.url))

// Words Claude then spells right, like names: parted by commas, and only those a header carries as they are
const keytermsHeader = terms => terms.map(term => term.replace(/,/g, '').trim()).filter(term => /^[ -~]+$/.test(term)).join(',')

// What is said into a mic, turned into text while it is said, by Claude Code's own dictation (/voice), called the way Claude
// Code calls it, with its login: undocumented, check it on a Claude Code update
export class ClaudeDictation {
  #keyterms
  #url
  // by id, until each is ended: Claude's connection once it opens (nothing if it can't), and what ends one left behind
  #dictations = new Map()

  // _url: the tests' own Claude; _quiet: no warning, for whoever knows to ask
  constructor({ keyterms = () => [], audio, _url = VOICE_STREAM, _quiet = false } = {}) {
    if (!_quiet) console.warn("[electron-claude-dictation] For local use only: it borrows your Claude Code login, so don't ship it to others")
    this.#keyterms = keyterms
    this.#url = `${_url}?${new URLSearchParams({ ...AUDIO, ...audio })}`
  }

  serve(ipcMain) {
    ipcMain.on(CHANNEL, (event, act, id, audio) => {
      if (act === 'hear') return this.#hear(id, audio) // only a dictation begun by an own page is there to hear
      if (act === 'end') return this.#end(id)
      const { sender, senderFrame: frame } = event
      if (act !== 'begin' || !frame) return // gone already
      const tell = said => sender.isDestroyed() || event.reply(CHANNEL, said)
      if (!ownPage(frame.url, sender.session.protocol)) return tell({ id, text: '', error: "Only the app's own pages can dictate", ended: true })
      this.#begin(id, tell)
    })
  }

  // A piece of what the mic hears: the bytes of 16 kHz mono samples, 16-bit
  #hear(id, audio) {
    const dictation = this.#dictations.get(id)
    if (!dictation || !ArrayBuffer.isView(audio)) return // ended already, or not audio: text would reach Claude as a command
    dictation.opened.then(socket => socket?.send(audio))
    clearTimeout(dictation.left)
    dictation.left = setTimeout(() => this.#end(id), LEFT_AFTER)
  }

  // Claude writes what's left of it, then closes the connection
  #end(id) {
    const dictation = this.#dictations.get(id)
    if (!dictation) return
    this.#dictations.delete(id)
    dictation.opened.then(socket => {
      if (!socket) return
      socket.send(END)
      setTimeout(() => socket.terminate(), ENDS_WITHIN)
    })
  }

  // It hears, and can be ended, at once: what comes before Claude listens waits for it. `tell` gets all it has so far each
  // time, and the last time `ended`, with the `error` that ended it if one did, a missing login too
  #begin(id, tell) {
    if (this.#dictations.has(id)) return // going on: begun again, its connection would stay open, with nothing to end it
    const phrases = [''] // Claude writes the last one again as it grows, until a pause ends it
    let error
    const said = () => ({ id, text: phrases.filter(Boolean).join(' ') })
    const dictation = { left: setTimeout(() => this.#end(id), MIC_WITHIN) }
    const ended = () => {
      clearTimeout(dictation.left)
      this.#dictations.delete(id)
      tell({ ...said(), error, ended: true })
    }

    dictation.opened = this.#connect(socket => {
      socket.on('message', data => {
        try {
          const { type, data: phrase, description, message } = JSON.parse(data)
          if (type === 'TranscriptText') phrases[phrases.length - 1] = phrase
          else if (type === 'TranscriptEndpoint') phrases.push('')
          else if (type === 'TranscriptError' || type === 'error') {
            error = description ?? message
            socket.close()
          } else return
          tell(said())
        } catch (err) { // thrown in a socket's handler, it would quit the process
          error = err.message
          socket.close()
        }
      })
      socket.on('error', ({ message }) => { error = message })
      socket.once('close', ended)
    }).catch(err => {
      error = err.message
      ended()
    })
    this.#dictations.set(id, dictation)
  }

  // Resolves to Claude's connection once it opens, after `listen` is given it
  async #connect(listen) {
    const [token, keyterms] = await Promise.all([claudeAiToken(), this.#keyterms()])
    const terms = keytermsHeader(keyterms)
    const headers = { Authorization: `Bearer ${token}`, ...terms && { 'x-config-keyterms': terms } }
    const socket = new WebSocket(this.#url, { headers, handshakeTimeout: OPENS_WITHIN })
    socket.once('open', () => listen(socket)) // at once, as Claude's first words may come with it
    await once(socket, 'open').catch(err => { throw err.message ? err : new Error(`Can't reach Claude: ${err.code}`) }) // as an AggregateError has none
    return socket
  }
}
