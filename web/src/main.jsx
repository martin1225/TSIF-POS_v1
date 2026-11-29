import { render } from 'preact';
import { App } from './app.jsx';
import './style.css';
import { registerPwa } from './pwa.js';

registerPwa();

render(<App />, document.getElementById('app'));
