/**
 * `<mic-button for="note">`: dictates into the field with id `for` on a click or Space held in it, unless `disabled`.
 * Its `state`, `error` and `--level` are for the page to style and show (see the README)
 */
export declare class MicButton extends HTMLElement {}

declare global {
  interface HTMLElementTagNameMap {
    'mic-button': MicButton
  }
}
