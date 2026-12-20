/** Checks a page for typed-but-unsaved input before Stella unloads or closes it. */
import { browser } from 'wxt/browser';

/**
 * True for tabs where the user typed into a field. A page we cannot script (a browser page,
 * the Web Store) counts as "no unsaved input" since it cannot hold any we could lose.
 * Pass ifUnknown = true where losing input is permanent (Safari closes parked tabs): a page
 * Stella has no access to then counts as unsaved and stays open.
 */
export async function hasUnsavedInput(tabId: number, ifUnknown = false): Promise<boolean> {
  try {
    const res = await Promise.race([
      browser.scripting.executeScript({
        target: { tabId },
        func: () => {
          const fields = Array.from(document.querySelectorAll('input, textarea')) as (HTMLInputElement | HTMLTextAreaElement)[];
          const typed = fields.some((f) => {
            if (f instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'checkbox', 'radio', 'search', 'password'].includes(f.type)) return false;
            return f.value !== f.defaultValue && f.value.trim() !== '';
          });
          const editing = Array.from(document.querySelectorAll('[contenteditable="true"], [contenteditable=""]')).some((el) => el === document.activeElement);
          return typed || editing;
        },
      }),
      new Promise<null>((r) => setTimeout(() => r(null), 800)),
    ]);
    if (!res) return ifUnknown;
    return !!res[0]?.result;
  } catch {
    return ifUnknown;
  }
}
