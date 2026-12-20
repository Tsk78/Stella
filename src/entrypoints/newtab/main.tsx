import { render } from 'preact';
import '../../ui/base.css';
import '../../ui/search.css';
import './newtab.css';
import { NewTab } from './NewTab';
import { startFileSync } from '../../lib/fileSync';

// The new tab is a night sky in either theme.
document.documentElement.dataset.theme = 'dark';
render(<NewTab />, document.getElementById('app')!);
startFileSync();
