import { render } from 'preact';
import '../../ui/base.css';
import '../../ui/search.css';
import './popup.css';
import { Popup } from './Popup';

render(<Popup />, document.getElementById('app')!);
