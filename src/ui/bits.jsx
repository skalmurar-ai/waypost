import { useEffect, useRef, useState } from 'preact/hooks';
import { findBookingRef } from '../core/safety.js';
import * as store from '../store.js';

export function useStore() {
  const [, tick] = useState(0);
  useEffect(() => store.subscribe(() => tick((n) => n + 1)), []);
  return store.state;
}
export function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const f = () => setOn(navigator.onLine);
    addEventListener('online', f); addEventListener('offline', f);
    return () => { removeEventListener('online', f); removeEventListener('offline', f); };
  }, []);
  return on;
}
export const STOP_COLORS = ['#0A6E8C', '#B8400E', '#6D3FB5', '#2B7535', '#AD2468', '#7D6200', '#1D4ED8', '#7A4A2B'];
export const stopColor = (trip, id) => {
  // Colour belongs to the city, not its position, so it survives reordering.
  const ids = Object.keys(trip.stops || {}).sort((a, b) => (trip.stops[a].added || 0) - (trip.stops[b].added || 0) || (a < b ? -1 : 1));
  return STOP_COLORS[Math.max(0, ids.indexOf(id)) % STOP_COLORS.length];
};
const PATHS = {
  sight: 'M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z',
  museum: 'M3.5 9.5 12 4.5l8.500 5zM6 10v7M10 10v7M14 10v7M18 10v7M3.500 19.500h17',
  nature: 'M12 21v-6M12 3 6.500 10h3L5 15.500h14L14.500 10h3z',
  beach: 'M4 11a8 8 0 0 1 16 0zM12 11v9M4 20.500c2-1.500 4-1.500 6 0s4 1.500 6 0 3-1.200 4-.500',
  family: 'M12 3.500a5.500 5.500 0 0 1 5.500 5.500c0 3.500-3 6-5.500 6s-5.500-2.500-5.500-6A5.500 5.500 0 0 1 12 3.500zM12 15v6',
  shopping: 'M5 8.500h14l-1 12H6zM9 8.500V7a3 3 0 0 1 6 0v1.500',
  mosque: 'M5 20.500v-6h14v6M6.500 14.500c0-4 3-5 5.500-7.500 2.500 2.500 5.500 3.500 5.500 7.500M12 7V3.500M10.500 20.500v-3a1.500 1.500 0 0 1 3 0v3',
  food: 'M7 3.500v7M4.500 3.500v4a2.500 2.500 0 0 0 5 0v-4M7 10.500v10M16.500 20.500v-7H14c0-5 1-8.500 2.500-10z',
  cafe: 'M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8.500 3.500v2.500M12.500 3.500v2.500',
  other: 'M12 21c4-4.500 6.500-7.700 6.500-11a6.500 6.500 0 0 0-13 0c0 3.300 2.500 6.500 6.500 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  bed: 'M3.500 19.500V5.500M3.500 16h17v3.500M20.500 16v-3a3 3 0 0 0-3-3H10v6M6.800 12.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3z',
  car: 'M4 16.500v-4l2-5.500h12l2 5.500v4zM4 12.500h16M6 16.500V19M18 16.500V19M7.500 14.500h.5M16 14.500h.5',
  plane: 'M10.500 13.500 3.500 11V9.500l7 .5V5.500c0-1 .7-2 1.500-2s1.500 1 1.500 2V10l7-.5V11l-7 2.500v4l2 1.500v1.500l-3.500-1-3.500 1V19l2-1.500z',
  wallet: 'M4 7.500h15.500v12H4zM4 7.500l11.500-3v3M15 13.500h.5',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  close: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  back: 'M15 5l-7 7 7 7', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', unlock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 6.800-1.200',
  more: 'M5 12h.01M12 12h.01M19 12h.01', go: 'M4.500 11.500 19.500 4.500l-7 15-2-6z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', plan: 'M5 6h14v14H5zM5 10h14M9 3.500V7M15 3.500V7',
  map: 'M4 6.500l5.500-2 5 2 5.500-2v13l-5.500 2-5-2-5.500 2zM9.500 4.500v13M14.500 6.500v13',
};
export const iconPath = (n) => PATHS[n] || PATHS.other;
export const Icon = ({ n, size = 20 }) => (
  <svg class="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={n === 'grip' || n === 'more' ? 3 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={iconPath(n)} /></svg>
);

export function Dialog({ title, onClose, children, wide, footer }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} class={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header class="dlg-head"><h2>{title}</h2><button type="button" class="icon-btn" aria-label="Close" onClick={onClose}><Icon n="close" /></button></header>
      <div class="dlg-body">{children}</div>
      {footer && <footer class="dlg-foot">{footer}</footer>}
    </dialog>
  );
}
export const Field = ({ label, hint, children, class: c = '' }) => (
  <label class={`field ${c}`}><span class="lbl">{label}</span>{children}{hint && <span class="hint">{hint}</span>}</label>
);
export const NOTES_HINT = 'Leave out booking references and ticket numbers. The app will not save them.';

/** A form that reads its fields by name and refuses booking references in free text. */
export function Form({ onSave, children, onCancel, saveLabel = 'Save', danger, skip = [] }) {
  const [err, setErr] = useState('');
  const submit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    for (const k of Object.keys(v)) v[k] = typeof v[k] === 'string' ? v[k].trim() : v[k];
    for (const [k, x] of Object.entries(v)) {
      if (skip.includes(k) || /date|time|phone|^no$/i.test(k)) continue;
      const hit = findBookingRef(x);
      if (hit) return setErr(`“${hit}” looks like a booking reference or ticket number. Take it out to save.`);
    }
    try { setErr(''); onSave(v); } catch (x) { setErr(x.message); }
  };
  return (
    <form onSubmit={submit}>
      {children}
      {err && <p class="msg bad" role="alert">{err}</p>}
      <div class="actions">
        <button class="btn primary">{saveLabel}</button>
        {onCancel && <button type="button" class="btn" onClick={onCancel}>Cancel</button>}
        <span class="grow" />{danger}
      </div>
    </form>
  );
}
let pushToast = () => {};
export const toast = (text, undo) => pushToast({ text, undo, k: Date.now() });
export const clearToast = () => pushToast(null);
export function Toasts() {
  const [t, setT] = useState(null);
  pushToast = setT;
  useEffect(() => { if (!t) return; const x = setTimeout(() => setT(null), t.undo ? 8000 : 5000); return () => clearTimeout(x); }, [t]);
  return <div class="toast-wrap" role="status">{t && <div class="toast"><span>{t.text}</span>{t.undo && <button onClick={() => { t.undo(); setT(null); }}>Undo</button>}</div>}</div>;
}
export const ExtLink = ({ href, children, class: c }) => <a class={c} href={href} target="_blank" rel="noopener">{children}</a>;
