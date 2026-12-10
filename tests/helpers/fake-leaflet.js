/**
 * A recording stand-in for the Leaflet global, for page script tests. Nothing is drawn.
 *   const { L, log } = fakeLeaflet();
 *   log.markers   -> [{ latlng, options, popup, opened }]
 *   log.tileHandlers.tileerror -> [fn]   (call them to simulate failing tiles)
 */
'use strict';

function fakeLeaflet() {
  const log = { markers: [], setViews: [], fitBounds: 0, tileHandlers: {}, removed: 0, maps: 0 };
  const map = {
    setView(at, zoom) { log.setViews.push({ at, zoom }); return map; },
    getZoom() { return 10; },
    fitBounds() { log.fitBounds++; },
    removeLayer() { log.removed++; }
  };
  const L = {
    map() { log.maps++; return map; },
    tileLayer() {
      const layer = {
        addTo() { return layer; },
        on(event, fn) { (log.tileHandlers[event] = log.tileHandlers[event] || []).push(fn); return layer; }
      };
      return layer;
    },
    icon(o) { return o; },
    marker(latlng, options) {
      const m = { latlng, options: options || {}, popup: null, opened: 0 };
      m.addTo = () => { log.markers.push(m); return m; };
      m.bindPopup = (html) => { m.popup = html; return m; };
      m.getLatLng = () => ({ lat: latlng[0], lng: latlng[1] });
      m.openPopup = () => { m.opened++; };
      return m;
    },
    featureGroup: function () { return { getBounds: () => ({ pad: () => ({}) }) }; }
  };
  return { L, log, map };
}

module.exports = { fakeLeaflet };
