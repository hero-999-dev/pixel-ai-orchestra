import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import { useEffect, useRef } from 'react';
import { api } from './api.ts';

interface Props {
  sessionId: string;
  onInput: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
  subscribe: (fn: (d: string) => void) => () => void;
}

export function Terminal({ sessionId, onInput, onResize, subscribe }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const term = new XTerm({ fontSize: 12, fontFamily: 'Cascadia Mono, JetBrains Mono, Consolas, monospace', theme: { background: '#0b0e14', foreground: '#d6deeb', cursor: '#7dd3fc' }, cursorBlink: true, scrollback: 5000, convertEol: false });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    const doFit = () => {
      try {
        fit.fit();
        onResize(term.cols, term.rows);
      } catch {
        /* ignore */
      }
    };
    doFit();
    api<{ data: string }>(`/sessions/${sessionId}/scrollback`).then((r) => r.data && term.write(r.data)).catch(() => {});
    const unsub = subscribe((d) => term.write(d));
    const disp = term.onData(onInput);
    const ro = new ResizeObserver(doFit);
    ro.observe(el);
    return () => {
      unsub();
      disp.dispose();
      ro.disconnect();
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
  return <div className="xterm-host" ref={ref} />;
}
