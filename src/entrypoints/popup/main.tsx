import { render } from 'preact';
import '../../ui/base.css';
import { applyTheme } from '../../ui/theme';
import '../../ui/search.css';
import './popup.css';
import { Popup } from './Popup';

applyTheme();
render(<Popup />, document.getElementById('app')!);
