# electron-claude-dictation

Add dictation to your Electron app in a few lines. It uses the same speech to text as Claude Code's `/voice`, so there's no API key to set up and no model to download.

> **Heads up: this is for experiments and local projects only.** It borrows your Claude Code login and talks to an undocumented API. A Claude Code update can break it, and Anthropic's [usage policy](https://code.claude.com/docs/en/legal-and-compliance) doesn't allow this in apps you ship to other people.

## Why

Say you're building an Electron app on the Claude Agent SDK and you'd like to talk to it instead of typing. The usual options aren't great:

- The browser's `SpeechRecognition` doesn't work in Electron.
- A local model like Whisper is a big download and heavy on the machine.
- A cloud service means yet another API key.

But you already have Claude Code signed in on your computer, and its dictation is sitting right there, typing the words as you talk. This package lets your app borrow it.

## Install

```sh
npm install electron-claude-dictation
```

You'll need Electron 35 or newer, and Claude Code signed in with a claude.ai account. The package is ESM-only.

## Usage

Turn it on in the main process:

```js
import { app, ipcMain, session } from 'electron'
import { ClaudeDictation, preload } from 'electron-claude-dictation'

new ClaudeDictation().serve(ipcMain)
app.whenReady().then(() => {
  session.defaultSession.registerPreloadScript({ type: 'frame', filePath: preload })
})
```

Your pages then have `window.claudeDictation`. Send it what the mic hears, and it tells you the text as you speak:

```js
const id = crypto.randomUUID()
const stop = claudeDictation.onSaid(said => {
  if (said.id !== id) return
  note.value = said.text           // all of it so far, each time
  if (said.ended) stop()           // the last time, with `said.error` if one ended it
})
claudeDictation.begin(id)
claudeDictation.hear(id, samples)  // an Int16Array of 16 kHz mono samples, as many times as the mic gives them
claudeDictation.end(id)            // Claude writes the last words, then it ends
```

## Options

```js
new ClaudeDictation({
  keyterms: () => ['Maya'],    // words to spell right, like names
  audio: { language: 'de' },   // the default is 'en'
})
```

## Good to know

- **Staying signed in.** Claude Code's login expires every few hours. Install [`@anthropic-ai/claude-agent-sdk`](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) as well and the package renews it for you.
- **Only your app's pages can dictate.** That means pages on `file:`, a scheme your app serves (like `app:`), or localhost. Other sites can't use your login.

## License

MIT
