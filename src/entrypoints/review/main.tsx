import { render } from 'preact';
import '../../ui/base.css';
import { applyTheme } from '../../ui/theme';
import './review.css';
import { Review } from './Review';

applyTheme();
render(<Review />, document.getElementById('app')!);
