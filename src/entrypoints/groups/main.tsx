import { render } from 'preact';
import '../../ui/base.css';
import { applyTheme } from '../../ui/theme';
import './groups.css';
import { Groups } from './Groups';

applyTheme();
render(<Groups />, document.getElementById('app')!);
