import './styles/tokens.css'; // first, so the custom properties exist for the rest
import './styles/fonts.css';
import './styles/placeholder.css';
import { createRoot } from 'react-dom/client';
import { PlaceholderPage } from './ui/PlaceholderPage';

const root = document.getElementById('root');
if (!root) throw new Error('Kiro Familiars: the #root element is missing.');
createRoot(root).render(<PlaceholderPage />);
