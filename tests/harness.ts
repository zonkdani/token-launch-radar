// Shared stdlib-only DOM harness for the dashboard tests: executes the entire
// unmodified app.js (including event handlers and panel renders) in a vm
// context, with a fake timer so autoplay steps can be advanced by hand.
// Same shape as the harness b8.test.ts inlines; shared so each B12+ test file
// does not re-copy it. Real-browser checks supplement this harness.
import vm from 'node:vm';

export class Element {
  tag: string;
  attrs: Record<string, string> = {};
  children: Element[] = [];
  parent: Element | null = null;
  listeners: Record<string, Function> = {};
  text = '';
  html = '';
  value = '';
  checked = false;
  open = false;
  constructor(tag: string) { this.tag = tag; }
  set className(v: string) { this.attrs.class = v; }
  get className() { return this.attrs.class ?? ''; }
  set textContent(v: string) { this.text = v; this.children.forEach(c => c.parent = null); this.children = []; }
  get textContent(): string { return this.text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(v: string) { this.html = v; }
  setAttribute(k: string, v: unknown) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); if (k === 'checked') this.checked = true; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  appendChild(c: Element) { if (c.parent) c.parent.children = c.parent.children.filter(x => x !== c); c.parent = this; this.children.push(c); return c; }
  addEventListener(k: string, fn: Function) { this.listeners[k] = fn; }
  get isConnected(): boolean { return this.parent !== null; }
  showModal() { this.open = true; }
  close() { this.open = false; this.listeners.close?.(); }
  click() { this.listeners.click?.({ stopPropagation() {} }); }
  scrollIntoView() { this.attrs['data-scrolled'] = 'yes'; }
  all(predicate: (e: Element) => boolean): Element[] { return [...(predicate(this) ? [this] : []), ...this.children.flatMap(c => c.all(predicate))]; }
  serialize(): string { return JSON.stringify([this.tag, this.attrs, this.text, this.html, this.children.map(c => c.serialize())]); }
}

export interface Timer { fn: Function; ms: number; cancelled: boolean }

export function dashboard(source: string, data: string) {
  const root = new Element('body');
  for (const id of ['board', 'rerun', 'top50', 'repro-status', 'hash-snap', 'hash-feat', 'hash-coef', 'hash-rank']) {
    const e = new Element('div'); e.setAttribute('id', id); root.appendChild(e);
  }
  const byId = (id: string) => root.all(e => e.attrs.id === id)[0]!;
  const blobs: Blob[] = [];
  const timers: Timer[] = [];
  const context = vm.createContext({
    TextEncoder, URLSearchParams, Blob,
    URL: { createObjectURL(blob: Blob) { blobs.push(blob); return 'blob:local'; }, revokeObjectURL() {} },
    document: { createElement: (tag: string) => new Element(tag), createTextNode(text: string) { const e = new Element('#text'); e.textContent = text; return e; }, getElementById: byId },
    window: { location: { hash: '', pathname: '/dashboard/index.html', search: '' }, history: { replaceState() {} }, addEventListener() {} },
    setTimeout(fn: Function, ms: number) { timers.push({ fn, ms, cancelled: false }); return timers.length; },
    clearTimeout(id: number) { if (timers[id - 1]) timers[id - 1]!.cancelled = true; },
  });
  vm.runInContext(data, context);
  vm.runInContext(source, context);
  const table = () => root.all(e => e.tag === 'table')[0]!;
  // Advance the fake timers in order, including ones scheduled by earlier
  // callbacks (autoplay chains), up to `limit` firings.
  const runTimers = (limit = 100) => {
    let fired = 0;
    while (fired < limit) {
      const next = timers.find(t => !t.cancelled && !(t as any).fired);
      if (!next) break;
      (next as any).fired = true;
      fired++;
      next.fn();
    }
    return fired;
  };
  const pendingTimers = () => timers.filter(t => !t.cancelled && !(t as any).fired).length;
  return { root, byId, table, blobs, context, timers, runTimers, pendingTimers };
}
