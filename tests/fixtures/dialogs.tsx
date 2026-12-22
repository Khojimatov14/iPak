import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import '../../src/lib/i18n'
import '../../src/styles.css'
import { WindowsStorePrompt, WindowsStoreSettings } from '../../src/components/windows-store-consent'
import { AppUpdate } from '../../src/components/app-update'
import { WorkspaceSettings } from '../../src/components/workspace-settings'
import type { WindowsStoreControl } from '../../src/hooks/use-windows-store'
import type { useAppUpdate } from '../../src/hooks/use-app-update'
const params = new URLSearchParams(location.search)
document.documentElement.dataset.theme = params.get('theme') || 'dark'
function Fixture() {
  const [prompt, setPrompt] = useState(params.get('kind') === 'store')
  const [settings, setSettings] = useState(params.get('kind') === 'settings')
  const store: WindowsStoreControl = { windows: true, status: { supported: true, decision: 'declined' }, pending: false, error: false, prompt, review: () => setPrompt(true), dismiss: () => setPrompt(false), choose: async () => setPrompt(false), load: async () => {} }
  const update = { phase: 'ready', version: '0.1.2', percent: 100, installError: false, active: false, previousFailure: null, refresh: async () => {}, install: async () => {}, apply: async () => {}, restart: async () => {}, dismissFailure: async () => {} } as ReturnType<typeof useAppUpdate>
  return <><main style={{height:'100vh'}}>Workspace behind the confirmation</main><WindowsStorePrompt store={store} /><WorkspaceSettings open={settings} onOpenChange={setSettings} preferences={{theme: 'dark',compact:false,reduceMotion:true,language:'en'}} onChange={async()=>{}} onMessage={()=>{}} storeSettings={<WindowsStoreSettings store={store} onReview={()=>setSettings(false)} />} />{params.get('kind') === 'update' && <AppUpdate update={update} packageBusy={false} />}</>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
