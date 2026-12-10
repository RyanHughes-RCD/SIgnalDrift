import { render } from 'preact';
import './ui/styles/theme.css';
import { store } from './state/store';
import { App } from './ui/App';
import { initPlatform } from './platform';

const root = document.getElementById('app')!;
try {
  store.init();
  initPlatform();
  render(<App />, root);
} catch (e) {
  // Most likely a data-file mistake: show it plainly so it can be fixed.
  root.innerHTML = '';
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#ff5e7a;white-space:pre-wrap;padding:16px;font-size:12px';
  pre.textContent = `Signal Drift failed to start.\n\n${(e as Error).message}`;
  root.appendChild(pre);
  console.error(e);
}
