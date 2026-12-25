import './index.css';
import './notfound.css';
import { track } from './analytics';

track('page_not_found');

// GitHub Pages serves 404.html at the requested URL, so the path is right there.
const path = decodeURIComponent(location.pathname) || '/';
for (const id of ['nf-path', 'nf-path-out']) {
  const el = document.getElementById(id);
  if (el) el.textContent = path;
}
