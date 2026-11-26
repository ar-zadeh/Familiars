import './styles/tokens.css'; // first, so the custom properties exist for the rest
import './styles/fonts.css';
import './styles/app.css';
import './styles/panels.css';
import './styles/book.css';
import './styles/games.css';
import './styles/crews.css';
import './styles/questions.css';
import './styles/todo.css';
import './styles/abyssal.css';
import './styles/night.css';
import './styles/debug-view.css';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';

const root = document.getElementById('root');
if (!root) throw new Error('Kiro Familiars: the #root element is missing.');
createRoot(root).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
