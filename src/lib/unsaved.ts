/** Checks a page for typed-but-unsaved input before Stella unloads or closes it. */
import { browser } from 'wxt/browser';

/**
 * True for tabs where the user typed into a field. A page we cannot script (a browser page,
 * the Web Store) counts as "no unsaved input" since it cannot hold any we could lose.
 */
export async function hasUnsavedInput(tabId: number): Promise<boolean> {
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
    return !!(res && res[0]?.result);
  } catch {
    return false;
  }
}
