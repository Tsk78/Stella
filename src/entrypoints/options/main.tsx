import { render } from 'preact';
import '../../ui/base.css';
import './options.css';
import { Options } from './Options';
import { startFileSync } from '../../lib/fileSync';

render(<Options />, document.getElementById('app')!);
startFileSync();
