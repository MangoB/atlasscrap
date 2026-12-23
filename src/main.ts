import { mount } from 'svelte';
import '@fontsource-variable/noto-sans-thai';
import '@fontsource/mali/600.css';
import '@fontsource/mali/700.css';
import App from './app/App.svelte';
import './app/global.css';
import { startPwa } from './app/pwa.svelte';

startPwa();
mount(App, { target: document.getElementById('app')! });
