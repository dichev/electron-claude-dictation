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

There are two small steps. First, turn it on in the main process:

```js
import { app, ipcMain, session } from 'electron'
import { ClaudeDictation, preload } from 'electron-claude-dictation'

new ClaudeDictation().serve(ipcMain)
app.whenReady().then(() => {
  session.defaultSession.registerPreloadScript({ type: 'frame', filePath: preload })
})
```

Then put a mic button next to any text field on your page:

```jsx
import 'electron-claude-dictation/button'

<textarea id="note"></textarea>
<mic-button for="note"></mic-button>
```

That's it. Click the button, or hold Space in the field, and your words show up there as you speak. It works the same in React, where the field's `onChange` fires just like when you type.

Want to see it running? Clone the repo and run `npm run example`.

## Options

```jsx
new ClaudeDictation({
  keyterms: () => ['Maya'],    // words to spell right, like names
  audio: { language: 'de' },   // the default is 'en'
})

<mic-button
  for="note"                   // the id of the field to write into
  disabled                     // turns dictating off
/>
```

You can style the button with plain CSS:

```css
mic-button { --accent: tomato; }         /* its color while recording */
mic-button[state=recording] { }          /* state is idle, starting, recording or finishing */
mic-button[error] { }                    /* the last dictation failed, and the attribute says why */
```

While recording, the button also sets `--level`: how loud you speak, from 0 to 1, as Claude Code measures it. Want Claude Code's dictating cursor too? Put it after the field's text, with that `--level`:

```jsx
import 'electron-claude-dictation/cursor-fx.css'

<span class="claude-cursor-fx" style="--level: 0.5"></span>
```

[`example/listeningFx.js`](example/listeningFx.js) shows one way to place it.

## Good to know

- **Staying signed in.** Claude Code's login expires every few hours. Install [`@anthropic-ai/claude-agent-sdk`](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk) as well and the package renews it for you.
- **Only your app's pages can dictate.** That means pages on `file:`, a scheme your app serves (like `app:`), or localhost. Other sites can't use your login.
- **Using a Content-Security-Policy?** Add `blob:` to its `script-src`. The mic is read by a small worklet that loads from a `blob:` URL.

## License

MIT
