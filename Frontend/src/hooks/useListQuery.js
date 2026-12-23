import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * URL query-driven list state: ?search=&page=&...filters
 * Search input is debounced before writing to the URL.
 *
 * @param {object} options
 * @param {number} [options.defaultLimit=10]
 * @param {number} [options.debounceMs=400]
 * @param {string[]} [options.filterKeys=[]] — extra query keys synced to URL (e.g. status, department)
 */
export function useListQuery({
  defaultLimit = 10,
  debounceMs = 400,
  filterKeys = [],
} = {}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1)
  const search = (searchParams.get('search') || '').trim()
  const limit = defaultLimit

  const filters = {}
  for (const key of filterKeys) {
    filters[key] = (searchParams.get(key) || '').trim()
  }

  const [searchInput, setSearchInput] = useState(search)
  const skipDebounce = useRef(false)

  useEffect(() => {
    skipDebounce.current = true
    setSearchInput(search)
  }, [search])

  useEffect(() => {
    if (skipDebounce.current) {
      skipDebounce.current = false
      return undefined
    }

    const timer = setTimeout(() => {
      const next = searchInput.trim()
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev)
          const prevSearch = (params.get('search') || '').trim()
          if (next === prevSearch) return prev

          if (next) params.set('search', next)
          else params.delete('search')
          params.set('page', '1')
          return params
        },
        { replace: true }
      )
    }, debounceMs)

    return () => clearTimeout(timer)
  }, [searchInput, debounceMs, setSearchParams])

  const setPage = useCallback(
    (nextPage) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev)
          params.set('page', String(Math.max(1, nextPage)))
          return params
        },
        { replace: true }
      )
    },
    [setSearchParams]
  )

  const applyFilterPatch = useCallback(
    (patch) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev)
          Object.entries(patch).forEach(([key, value]) => {
            const next = String(value || '').trim()
            if (!next || next === 'All') params.delete(key)
            else params.set(key, next)
          })
          params.set('page', '1')
          return params
        },
        { replace: true }
      )
    },
    [setSearchParams]
  )

  const setFilter = useCallback(
    (key, value) => applyFilterPatch({ [key]: value }),
    [applyFilterPatch]
  )

  const clearFilters = useCallback(() => {
    setSearchInput('')
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        params.delete('search')
        for (const key of filterKeys) params.delete(key)
        params.set('page', '1')
        return params
      },
      { replace: true }
    )
  }, [filterKeys, setSearchParams])

  const hasActiveFilters = Boolean(search || filterKeys.some((k) => filters[k]))

  return {
    page,
    search,
    limit,
    filters,
    searchInput,
    setSearchInput,
    setPage,
    setFilter,
    setFilters: applyFilterPatch,
    clearFilters,
    hasActiveFilters,
  }
}
