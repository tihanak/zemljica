import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { DEMO } from './lib/api';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { applyBrand, applyLang } from './brand';
import { currentLang } from './i18n/locale';
import { App } from './App';

applyBrand();
applyLang(currentLang());
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* pregled radi unutar tuđe stranice (artefakt), pa adrese ne diramo */}
    {DEMO ? <MemoryRouter><App /></MemoryRouter> : <BrowserRouter><App /></BrowserRouter>}
  </React.StrictMode>,
);
