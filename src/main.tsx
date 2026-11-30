import { render } from 'preact';
import './index.css';
import { App } from './App';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Abaikan jika service worker gagal didaftarkan
    });
  });
}

render(<App />, document.getElementById('app')!);
