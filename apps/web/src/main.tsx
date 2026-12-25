import { createRoot } from 'react-dom/client';

import { App } from './App.js';
import { I18nProvider } from './i18n/index.js';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/global.css';

const root = document.getElementById('root');
if (root === null) {
  throw new Error('Root element #root is missing');
}

createRoot(root).render(
  <I18nProvider>
    <App />
  </I18nProvider>,
);
