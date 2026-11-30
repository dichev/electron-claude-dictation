import type { IpcMain } from 'electron'

export interface ClaudeDictationOptions {
  /** Words Claude should spell right, like names. Commas are dropped, and terms that aren't printable ASCII skipped */
  keyterms?: () => string[] | Promise<string[]>
  /** Merged over the audio settings Claude Code sends, e.g. `{ language: 'de' }` */
  audio?: Record<string, string | number | boolean>
}

/** Path of the preload script that gives an Electron app's pages `window.claudeDictation`, for `session.registerPreloadScript` or a window's `webPreferences.preload` */
export declare const preload: string

export declare class ClaudeDictation {
  constructor(options?: ClaudeDictationOptions)
  /**
   * The main process's end of `preload`, in an Electron app, for `<mic-button>` on its pages. Pages on file:, a scheme
   * the app serves with protocol.handle (app:), or localhost can dictate, not a site a window was taken to
   */
  serve(ipcMain: IpcMain): void
}
