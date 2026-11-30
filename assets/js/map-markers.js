(function (root) {
    'use strict';

    function replaceMarkers(map, existing, records, makeMarker) {
        existing.forEach(marker => map.removeLayer(marker));
        const seen = new Set();
        const markers = [];

        for (const record of records) {
            const { lat, lng } = record;
            if (!Number.isFinite(lat) || !Number.isFinite(lng)
                || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
            const id = String(record.id);
            if (seen.has(id)) continue;
            seen.add(id);
            markers.push(makeMarker(record));
        }

        return markers;
    }

    function popupContent(document, name, lines) {
        const content = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = name;
        content.appendChild(title);
        for (const line of lines) {
            if (!line) continue;
            const detail = document.createElement('div');
            detail.textContent = line;
            content.appendChild(detail);
        }
        return content;
    }

    const api = { replaceMarkers, popupContent };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.ReliefMapMarkers = api;
})(typeof window !== 'undefined' ? window : globalThis);
