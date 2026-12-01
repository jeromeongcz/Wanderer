import { createRoot } from 'react-dom/client';
import { Studio } from './studio.tsx';
import './studio.css';

const root=document.getElementById('root');
if(!root) throw new Error('Missing studio root');
createRoot(root).render(<Studio/>);
