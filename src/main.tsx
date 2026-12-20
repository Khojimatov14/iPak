import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import App from './App'
import { StorageGate } from './components/storage-gate'
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><StorageGate><App /></StorageGate></React.StrictMode>)
