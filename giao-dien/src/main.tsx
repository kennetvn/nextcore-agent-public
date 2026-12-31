import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import './styles/fonts.css';
import './styles/moonsilver.css';
import './styles/app.css';
import './styles/hop-thu.css';
import './styles/ket-noi.css';
import './styles/vo.css';

const goc = document.getElementById('root');
if (!goc) throw new Error('thiếu #root');
createRoot(goc).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
