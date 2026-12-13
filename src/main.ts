import { mount } from 'svelte';
import '@fontsource-variable/noto-sans-thai';
import App from './app/App.svelte';
import './app/global.css';

mount(App, { target: document.getElementById('app')! });
