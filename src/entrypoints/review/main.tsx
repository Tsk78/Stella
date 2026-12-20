import { render } from 'preact';
import '../../ui/base.css';
import './review.css';
import { Review } from './Review';

render(<Review />, document.getElementById('app')!);
