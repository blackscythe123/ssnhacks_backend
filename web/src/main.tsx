import '@mantine/core/styles.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MantineProvider } from '@mantine/core'
import { App } from './App'
import { SessionProvider } from './session'
import { cssVariables, theme } from './theme'

if (location.hostname.endsWith('.')) {
  // "site.in." is a different site from "site.in" to a browser, and the API refuses it.
  const url = new URL(location.href)
  url.hostname = url.hostname.replace(/\.+$/, '')
  location.replace(url)
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <MantineProvider theme={theme} cssVariablesResolver={cssVariables} defaultColorScheme="auto">
        <SessionProvider><App /></SessionProvider>
      </MantineProvider>
    </StrictMode>,
  )
}
