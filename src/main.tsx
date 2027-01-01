import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initPWAInstallListener} from './hooks/usePWAInstall';

initPWAInstallListener();

createRoot(document.getElementById('root')!).render(<App />);
