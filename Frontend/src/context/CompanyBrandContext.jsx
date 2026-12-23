import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useAuth } from './AuthContext'
import { getCompanyBrand } from '../api/company'

const CompanyBrandContext = createContext({
  name: 'Trueway Taxis',
  logoUrl: '',
  loading: false,
  refresh: async () => {},
})

const DEFAULT_NAME = 'Trueway Taxis'

function applyFavicon(logoUrl) {
  try {
    let link = document.querySelector("link[rel='icon']")
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'icon')
      document.head.appendChild(link)
    }
    if (logoUrl) {
      link.removeAttribute('type')
      link.href = logoUrl
    } else {
      link.type = 'image/svg+xml'
      link.href = '/favicon.svg'
    }
  } catch {
    // ignore favicon errors
  }
}

export function CompanyBrandProvider({ children }) {
  const auth = useAuth()
  const isAuthenticated = Boolean(auth?.isAuthenticated)
  const bootstrapping = Boolean(auth?.bootstrapping)

  const [name, setName] = useState(DEFAULT_NAME)
  const [logoUrl, setLogoUrl] = useState('')
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    if (bootstrapping) return
    if (!isAuthenticated) {
      setName(DEFAULT_NAME)
      setLogoUrl('')
      document.title = `${DEFAULT_NAME} — CRM`
      applyFavicon('')
      return
    }
    setLoading(true)
    try {
      const json = await getCompanyBrand()
      const nextName = (json && json.data && json.data.name) || DEFAULT_NAME
      const nextLogo = (json && json.data && json.data.logoUrl) || ''
      setName(nextName)
      setLogoUrl(nextLogo)
      document.title = `${nextName} — CRM`
      applyFavicon(nextLogo)
    } catch {
      setName(DEFAULT_NAME)
      setLogoUrl('')
      document.title = `${DEFAULT_NAME} — CRM`
      applyFavicon('')
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated, bootstrapping])

  useEffect(() => {
    refresh()
  }, [refresh])

  const value = useMemo(
    () => ({ name, logoUrl, loading, refresh }),
    [name, logoUrl, loading, refresh]
  )

  return (
    <CompanyBrandContext.Provider value={value}>{children}</CompanyBrandContext.Provider>
  )
}

export function useCompanyBrand() {
  return useContext(CompanyBrandContext)
}
