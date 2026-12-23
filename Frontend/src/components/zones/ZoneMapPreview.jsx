import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

/**
 * Read-only map preview of a zone polygon.
 */
export default function ZoneMapPreview({
  polygon = [],
  color = '#2563EB',
  height = 280,
  className = '',
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)

  useEffect(() => {
    if (!containerRef.current) return

    const map = L.map(containerRef.current, {
      center: [30.3165, 78.0322],
      zoom: 12,
      zoomControl: true,
      dragging: true,
      scrollWheelZoom: false,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map)

    mapRef.current = map
    setTimeout(() => map.invalidateSize(), 80)

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    map.eachLayer((layer) => {
      if (layer instanceof L.Polygon || layer instanceof L.Polyline) {
        map.removeLayer(layer)
      }
    })

    const pts = (Array.isArray(polygon) ? polygon : [])
      .map((p) => {
        const lat = Number(p?.lat)
        const lng = Number(p?.lng)
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
        return [lat, lng]
      })
      .filter(Boolean)

    if (pts.length >= 3) {
      const poly = L.polygon(pts, {
        color: color || '#2563EB',
        weight: 2,
        fillOpacity: 0.28,
      }).addTo(map)
      map.fitBounds(poly.getBounds(), { padding: [24, 24] })
    }
  }, [polygon, color])

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-xl overflow-hidden border border-border bg-[#F3F4F6] ${className}`}
      style={{ height }}
    />
  )
}
