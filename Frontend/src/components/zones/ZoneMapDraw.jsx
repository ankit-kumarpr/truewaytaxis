import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Search, Undo2, Trash2, Check, Pencil } from 'lucide-react'
import { geocodeSearch } from '../../api/zones'
import { safeCssColor } from '../../utils/sanitizeHtml'

const DEFAULT_CENTER = [30.3165, 78.0322]
const DEFAULT_ZOOM = 12
const MIN_POINTS = 3

function makeSearchPinIcon() {
  return L.divIcon({
    className: 'zone-search-pin',
    html: `<div style="
      width:28px;height:28px;margin-left:-14px;margin-top:-28px;
      background:#7C3AED;border:3px solid #fff;border-radius:50% 50% 50% 0;
      transform:rotate(-45deg);box-shadow:0 2px 8px rgba(0,0,0,.35);
      pointer-events:none;
    "></div>`,
    iconSize: [28, 28],
    iconAnchor: [0, 0],
  })
}

function makeCornerIcon(index, color) {
  const fill = safeCssColor(color, '#2563EB')
  const label = String(Number(index) || 0)
  return L.divIcon({
    className: 'zone-corner-pin',
    html: `<div style="
      width:22px;height:22px;border-radius:50%;
      background:${fill};color:#fff;
      border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);
      font:700 10px/22px system-ui,sans-serif;text-align:center;
      pointer-events:none;user-select:none;
    ">${label}</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  })
}

function ringToLatLngs(polygon) {
  if (!Array.isArray(polygon) || !polygon.length) return []
  return polygon
    .map((p) => {
      const lat = Number(p?.lat)
      const lng = Number(p?.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
      return { lat, lng }
    })
    .filter(Boolean)
}

/**
 * Custom click-to-draw polygon (no leaflet-draw).
 * Click map → add corner 1,2,3,4,5… → Finish.
 */
export default function ZoneMapDraw({
  polygon = [],
  color = '#2563EB',
  onChange,
  height = 360,
  disabled = false,
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const searchPinRef = useRef(null)
  const draftLayerRef = useRef(null) // FeatureGroup: corner markers + poly
  const pointsRef = useRef([])
  const drawingRef = useRef(false)
  const onChangeRef = useRef(onChange)
  const colorRef = useRef(color)
  onChangeRef.current = onChange
  colorRef.current = color

  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState([])
  const [searchError, setSearchError] = useState('')
  const [searchHint, setSearchHint] = useState('')
  const [pinLabel, setPinLabel] = useState('')
  const [drawing, setDrawing] = useState(false)
  const [points, setPoints] = useState([])
  const [mapReady, setMapReady] = useState(false)

  const redrawDraft = (pts) => {
    const map = mapRef.current
    const group = draftLayerRef.current
    if (!map || !group) return

    group.clearLayers()
    const stroke = safeCssColor(colorRef.current, '#2563EB')

    pts.forEach((p, i) => {
      L.marker([p.lat, p.lng], {
        icon: makeCornerIcon(i + 1, stroke),
        interactive: false,
        keyboard: false,
      }).addTo(group)
    })

    if (pts.length >= 2) {
      const latlngs = pts.map((p) => [p.lat, p.lng])
      if (pts.length >= MIN_POINTS) {
        L.polygon(latlngs, {
          color: stroke,
          weight: 2,
          fillOpacity: 0.25,
          interactive: false,
        }).addTo(group)
      } else {
        L.polyline(latlngs, {
          color: stroke,
          weight: 2,
          dashArray: '6 6',
          interactive: false,
        }).addTo(group)
      }
    }
  }

  const setPointsBoth = (next) => {
    pointsRef.current = next
    setPoints(next)
    redrawDraft(next)
  }

  const placeSearchPin = (lat, lng, label) => {
    const map = mapRef.current
    if (!map || !Number.isFinite(lat) || !Number.isFinite(lng)) return

    if (searchPinRef.current) {
      map.removeLayer(searchPinRef.current)
      searchPinRef.current = null
    }

    const marker = L.marker([lat, lng], {
      icon: makeSearchPinIcon(),
      interactive: false,
      keyboard: false,
      zIndexOffset: 400,
    })
    if (label) {
      marker.bindPopup(`<strong style="font-size:12px">${label}</strong>`, {
        closeButton: true,
        offset: [0, -8],
      })
    }
    marker.addTo(map)
    searchPinRef.current = marker
    map.flyTo([lat, lng], 16, { duration: 0.85 })
    setTimeout(() => {
      try {
        marker.openPopup()
      } catch {
        /* ignore */
      }
    }, 900)
    setPinLabel(label || '')
  }

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map)

    const draft = new L.FeatureGroup()
    map.addLayer(draft)
    draftLayerRef.current = draft
    mapRef.current = map

    const initial = ringToLatLngs(polygon)
    if (initial.length >= MIN_POINTS) {
      pointsRef.current = initial
      setPoints(initial)
      // draw after state — call redraw with initial
      initial.forEach((p, i) => {
        L.marker([p.lat, p.lng], {
          icon: makeCornerIcon(i + 1, safeCssColor(color, '#2563EB')),
          interactive: false,
          keyboard: false,
        }).addTo(draft)
      })
      L.polygon(
        initial.map((p) => [p.lat, p.lng]),
        { color: safeCssColor(color, '#2563EB'), weight: 2, fillOpacity: 0.25, interactive: false }
      ).addTo(draft)
      map.fitBounds(
        L.latLngBounds(initial.map((p) => [p.lat, p.lng])),
        { padding: [28, 28] }
      )
    }

    const onMapClick = (e) => {
      if (!drawingRef.current || disabled) return
      const next = [
        ...pointsRef.current,
        { lat: e.latlng.lat, lng: e.latlng.lng },
      ]
      pointsRef.current = next
      setPoints(next)
      redrawDraft(next)
    }

    map.on('click', onMapClick)
    setTimeout(() => map.invalidateSize(), 80)
    setMapReady(true)

    return () => {
      map.off('click', onMapClick)
      map.remove()
      mapRef.current = null
      draftLayerRef.current = null
      searchPinRef.current = null
      setMapReady(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sync external polygon when editing another zone (modal remounts via key usually)
  useEffect(() => {
    if (!mapReady) return
    const external = ringToLatLngs(polygon)
    const cur = pointsRef.current
    const same =
      external.length === cur.length &&
      external.every(
        (p, i) =>
          Math.abs(p.lat - cur[i].lat) < 1e-7 && Math.abs(p.lng - cur[i].lng) < 1e-7
      )
    if (same) {
      redrawDraft(cur)
      return
    }
    if (!drawingRef.current) {
      setPointsBoth(external)
      if (external.length >= MIN_POINTS && mapRef.current) {
        mapRef.current.fitBounds(
          L.latLngBounds(external.map((p) => [p.lat, p.lng])),
          { padding: [28, 28] }
        )
      }
    }
  }, [polygon, color, mapReady])

  useEffect(() => {
    colorRef.current = color
    if (mapReady) redrawDraft(pointsRef.current)
  }, [color, mapReady])

  const startDrawing = () => {
    if (disabled) return
    drawingRef.current = true
    setDrawing(true)
    // keep existing points so user can continue, or clear if empty
    if (mapRef.current) {
      mapRef.current.getContainer().style.cursor = 'crosshair'
    }
  }

  const stopDrawingCursor = () => {
    if (mapRef.current) {
      mapRef.current.getContainer().style.cursor = ''
    }
  }

  const undoLast = () => {
    if (!pointsRef.current.length) return
    const next = pointsRef.current.slice(0, -1)
    setPointsBoth(next)
    onChangeRef.current?.([]) // not finished until Finish
  }

  const clearAll = () => {
    setPointsBoth([])
    onChangeRef.current?.([])
    drawingRef.current = true
    setDrawing(true)
    if (mapRef.current) mapRef.current.getContainer().style.cursor = 'crosshair'
  }

  const finishShape = () => {
    const pts = pointsRef.current
    if (pts.length < MIN_POINTS) return
    drawingRef.current = false
    setDrawing(false)
    stopDrawingCursor()
    onChangeRef.current?.(pts.map((p) => ({ lat: p.lat, lng: p.lng })))
  }

  const selectPlace = (item) => {
    if (!item || !Number.isFinite(item.lat) || !Number.isFinite(item.lng)) return
    placeSearchPin(item.lat, item.lng, item.label || item.name || query)
    setResults([])
    setQuery(item.label || item.name || query)
    setSearchError('')
    // Auto-start drawing after pin so user can place corners immediately
    startDrawing()
  }

  const runSearch = async (e) => {
    e?.preventDefault?.()
    const q = query.trim()
    if (q.length < 2) return
    setSearching(true)
    setSearchError('')
    setSearchHint('')
    setResults([])
    try {
      const json = await geocodeSearch(q)
      const list = Array.isArray(json.data) ? json.data : []
      if (json.hint) setSearchHint(json.hint)
      setResults(list)
      if (!list.length) {
        setSearchError(
          'No places found. Add Google Maps API key in API Keys for Google places.'
        )
        return
      }
      selectPlace(list[0])
      if (list.length > 1) setResults(list)
    } catch (err) {
      setSearchError(err.message || 'Search failed')
    } finally {
      setSearching(false)
    }
  }

  const savedOk = Array.isArray(polygon) && polygon.length >= MIN_POINTS && !drawing
  const canFinish = points.length >= MIN_POINTS

  return (
    <div className="space-y-2">
      <form onSubmit={runSearch} className="relative flex gap-2">
        <div className="relative flex-1">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none"
          />
          <input
            className="form-input pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search place e.g. Bangali Kothi Chowk, Dehradun"
            disabled={disabled}
            autoComplete="off"
          />
          {results.length > 1 && (
            <ul className="absolute z-[1000] left-0 right-0 mt-1 max-h-48 overflow-auto rounded-lg border border-border bg-white shadow-lg">
              {results.map((r, i) => (
                <li key={`${r.lat}-${r.lng}-${i}`}>
                  <button
                    type="button"
                    className="w-full text-left px-3 py-2 text-[12px] hover:bg-surface-muted border-b border-border last:border-0"
                    onClick={() => selectPlace(r)}
                  >
                    {r.name ? (
                      <>
                        <span className="font-medium">{r.name}</span>
                        <span className="block text-[11px] text-text-secondary">{r.label}</span>
                      </>
                    ) : (
                      r.label
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="submit" className="btn btn-secondary shrink-0" disabled={disabled || searching}>
          {searching ? '…' : 'Go'}
        </button>
      </form>

      {searchError ? (
        <p className="text-[11px] text-amber-700">{searchError}</p>
      ) : searchHint ? (
        <p className="text-[11px] text-amber-700">{searchHint}</p>
      ) : (
        <p className="text-[11px] text-text-secondary">
          Search → pin. Then click <strong>Draw</strong> and tap map for corners (1, 2, 3, 4…). Then{' '}
          <strong>Finish shape</strong> → Save zone.
        </p>
      )}

      {pinLabel ? (
        <p className="text-[11px] text-primary font-medium truncate">Pin: {pinLabel}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {!drawing ? (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={disabled}
            onClick={startDrawing}
          >
            <Pencil size={13} /> {points.length ? 'Continue / redraw' : 'Draw zone'}
          </button>
        ) : (
          <span className="inline-flex items-center rounded-md bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
            Drawing on — click map ({points.length} points)
          </span>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={disabled || !points.length}
          onClick={undoLast}
        >
          <Undo2 size={13} /> Undo
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={disabled || !points.length}
          onClick={clearAll}
        >
          <Trash2 size={13} /> Clear
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={disabled || !canFinish}
          onClick={finishShape}
        >
          <Check size={13} /> Finish shape
        </button>
      </div>

      <div
        className={`rounded-lg px-3 py-2 text-[12px] border ${
          savedOk
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : drawing
              ? 'bg-amber-50 text-amber-900 border-amber-200'
              : 'bg-surface-muted text-text-secondary border-border'
        }`}
      >
        {savedOk
          ? `Zone shape ready (${polygon.length} points). Click Save zone.`
          : drawing
            ? points.length < MIN_POINTS
              ? `${points.length}/${MIN_POINTS} — click more corners on the map (4th and 5th are allowed)`
              : `${points.length} points — you can add more, or click Finish shape`
            : points.length
              ? `${points.length} points drawn. Click Finish shape to save.`
              : 'Click Draw zone, then click the map to place corners'}
      </div>

      <div
        ref={containerRef}
        className="w-full rounded-xl overflow-hidden border border-border z-0 bg-[#F3F4F6]"
        style={{ height }}
      />
    </div>
  )
}
