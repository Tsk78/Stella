import { render } from 'preact';
import '../../ui/base.css';
import { applyTheme } from '../../ui/theme';
import './options.css';
import { Options } from './Options';
import { startFileSync } from '../../lib/fileSync';

applyTheme();
render(<Options />, document.getElementById('app')!);
startFileSync();
