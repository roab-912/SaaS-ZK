import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import './styles.css';
import './layout.css';
import { applyTheme } from './lib/theme.js';
applyTheme();
createRoot(document.getElementById('root')).render(<App />);
