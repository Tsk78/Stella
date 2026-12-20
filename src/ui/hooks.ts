import { useCallback, useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { send, type Overview } from '../lib/messages';

/** Live overview. Refreshes when the background says something changed. */
export function useOverview(): [Overview | null, () => void] {
  const [data, setData] = useState<Overview | null>(null);
  const load = useCallback(() => {
    send({ type: 'overview' }).then(setData).catch((e) => console.warn('[stella]', e));
  }, []);
  useEffect(() => {
    load();
    const onMsg = (m: unknown) => {
      if (m && typeof m === 'object' && (m as { type?: string }).type === 'changed') load();
    };
    browser.runtime.onMessage.addListener(onMsg);
    const t = setInterval(load, 30_000);
    return () => {
      browser.runtime.onMessage.removeListener(onMsg);
      clearInterval(t);
    };
  }, [load]);
  return [data, load];
}
