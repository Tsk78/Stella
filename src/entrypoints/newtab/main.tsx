import { render } from 'preact';
import '../../ui/base.css';
import '../../ui/search.css';
import './newtab.css';
import { NewTab } from './NewTab';
import { startFileSync } from '../../lib/fileSync';

render(<NewTab />, document.getElementById('app')!);
startFileSync();
