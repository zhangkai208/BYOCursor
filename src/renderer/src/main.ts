import { createApp } from 'vue'
import App from './App.vue'
import Quick from './Quick.vue'
import './style.css'

createApp(window.quick ? Quick : App).mount('#app')
