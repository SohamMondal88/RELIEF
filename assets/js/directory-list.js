/**
 * An accessible list for every map result (Issue #80).
 *
 * The map on the hospital, pharmacy and ambulance pages is an extra. Every result is also
 * in a semantic list (<ul>/<li>) with a name, an address or area, a phone link and actions
 * that work with a keyboard and a screen reader, whether or not the map library or its
 * tiles load. This file holds the parts the pages share:
 *
 *   pure     validPoint, directionsUrl, telHref, describeItem, actionsHtml, markerOptions
 *   DOM      renderList, mapAccess (map region label, skip link, note, tile failure),
 *            showOnMap (moves the map to one result)
 *
 * The doctors page has no map: its list is the only presentation, so it only uses renderList.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DirectoryList = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Same rule as FacilityUtils.isValidCoord and ReliefLocation: finite numbers in range.
  // 0,0 (the "null island" a missing value turns into) is not a real place for these directories.
  function validPoint(lat, lng) {
    return typeof lat === 'number' && typeof lng === 'number' &&
      isFinite(lat) && isFinite(lng) &&
      lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
      !(lat === 0 && lng === 0);
  }

  function directionsUrl(lat, lng) {
    return validPoint(lat, lng)
      ? 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng
      : null;
  }

  // A tel: link needs a plausible number; anything else is shown as text only.
  function telHref(phone) {
    if (phone == null) return null;
    var cleaned = String(phone).replace(/[^\d+]/g, '');
    var digits = cleaned.replace(/\D/g, '');
    if (digits.length < 3 || digits.length > 15) return null;
    return 'tel:' + cleaned;
  }

  /**
   * What the list needs to know about one result, whatever directory it came from.
   * `fields` says which properties hold the name / address text for this directory.
   */
  function describeItem(item, fields) {
    var f = fields || {};
    var lat = item && item.lat;
    var lng = item && item.lng;
    var onMap = validPoint(lat, lng);
    var address = '';
    (f.address || ['address', 'location', 'district']).some(function (key) {
      if (item && typeof item[key] === 'string' && item[key].trim()) { address = item[key].trim(); return true; }
      return false;
    });
    var name = item && typeof item[f.name || 'name'] === 'string' ? item[f.name || 'name'].trim() : '';
    var phone = item && item.phone ? String(item.phone) : '';
    return {
      id: item && item.id != null ? String(item.id) : name,
      name: name,
      address: address,
      phone: phone,
      telHref: telHref(phone),
      onMap: onMap,
      lat: onMap ? lat : null,
      lng: onMap ? lng : null,
      directionsUrl: onMap ? directionsUrl(lat, lng) : null
    };
  }

  /**
   * The action buttons for one result. Every control has an accessible name that includes the
   * result's name, so a screen reader's list of links and buttons is not "Call, Call, Call".
   *  mapActive: the map is on the page, so "Show on map" makes sense
   */
  function actionsHtml(model, opts) {
    var o = opts || {};
    var name = esc(model.name);
    var out = '';
    if (model.telHref) {
      out += '<a class="btn-call" href="' + esc(model.telHref) + '" aria-label="Call ' + name + '"><i class="fas fa-phone" aria-hidden="true"></i> Call</a>';
    }
    if (model.onMap) {
      out += '<button type="button" class="btn-directions" data-lat="' + model.lat + '" data-lng="' + model.lng + '" aria-label="Directions to ' + name + ' (opens your maps app in a new tab)"><i class="fas fa-directions" aria-hidden="true"></i> Directions</button>';
      if (o.mapActive) {
        out += '<button type="button" class="btn-show-on-map" data-id="' + esc(model.id) + '" aria-label="Show ' + name + ' on the map"><i class="fas fa-map-pin" aria-hidden="true"></i> Show on map</button>';
      }
    }
    return out;
  }

  // Shown on a result that has no usable position, so nobody looks for it on the map.
  function noMapNote(model) {
    return model.onMap ? '' : '<p class="not-on-map">Not shown on the map: no location is recorded. The details above are still correct to the best of our records.</p>';
  }

  // Leaflet marker options: keyboard focus, and a name for assistive technology.
  function markerOptions(name) {
    return { title: String(name || ''), alt: String(name || '') + ' on the map', keyboard: true, riseOnHover: true };
  }

  // Popup text is HTML, so everything in it is escaped.
  function popupHtml(model) {
    var html = '<b>' + esc(model.name) + '</b>';
    if (model.address) html += '<br>' + esc(model.address);
    if (model.phone) html += '<br>Phone: ' + esc(model.phone);
    return html;
  }

  /**
   * Replaces the content of `container` with <ul class="results-list" aria-label=label> and one
   * <li> per item. renderItem(item, index) returns the item's inner HTML (already escaped).
   * Returns { list, items }.
   */
  function renderList(container, items, opts) {
    var o = opts || {};
    container.innerHTML = '';
    var ul = document.createElement('ul');
    ul.className = 'results-list';
    if (o.label) ul.setAttribute('aria-label', o.label);
    var lis = items.map(function (item, index) {
      var li = document.createElement('li');
      li.className = o.itemClass || 'result-item';
      if (item && item.id != null) li.setAttribute('data-id', String(item.id));
      li.innerHTML = o.renderItem(item, index);
      ul.appendChild(li);
      return li;
    });
    container.appendChild(ul);
    return { list: ul, items: lis };
  }

  /**
   * Makes the map region understandable and optional.
   *  - the map container becomes a labelled region
   *  - a visible note says the list has the same results
   *  - a "Skip the map" link jumps back to the list (the map is a lot of tab stops)
   *  - unavailable(): the map library is missing, the map box is hidden and the note says so
   *  - tileProblem(): tiles failed to load, the note says the list has everything
   * opts: { label, listElement (focus target for the skip link), noteId }
   */
  function mapAccess(mapEl, opts) {
    var o = opts || {};
    var parent = mapEl.parentNode;
    var noteId = o.noteId || 'map-note';
    var state = { tilesFailed: false, unavailable: false };

    mapEl.setAttribute('role', 'region');
    mapEl.setAttribute('aria-label', o.label || 'Map of results');
    mapEl.setAttribute('aria-describedby', noteId);

    var note = document.createElement('p');
    note.className = 'map-note';
    note.id = noteId;
    note.setAttribute('role', 'status');
    note.textContent = 'This map shows the same results as the list. Everything on the map is also in the list, and the list works without the map.';

    var skip = document.createElement('a');
    skip.className = 'skip-map';
    skip.href = '#' + (o.listId || 'results-list');
    skip.textContent = 'Skip the map and go to the list of results';
    skip.addEventListener('click', function (event) {
      var target = o.listElement;
      if (target && typeof target.focus === 'function') {
        if (event && event.preventDefault) event.preventDefault();
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus();
      }
    });

    if (parent) {
      parent.insertBefore(skip, mapEl);
      parent.insertBefore(note, mapEl);
    }

    return {
      note: note,
      skipLink: skip,
      state: state,
      unavailable: function (message) {
        state.unavailable = true;
        mapEl.hidden = true;
        skip.hidden = true;
        note.className = 'map-unavailable';
        note.textContent = message || 'The map could not be loaded, so it is not shown. The list of results still has every name, address and phone number, and Directions opens the route in your maps app.';
      },
      tileProblem: function () {
        if (state.tilesFailed || state.unavailable) return;
        state.tilesFailed = true;
        note.className = 'map-note map-note-warning';
        note.textContent = 'Some map tiles could not be loaded, so the map may be blank or incomplete (you may be offline). The list of results has every name, address and phone number and works without the map.';
      }
    };
  }

  // Leaflet fires "tileerror" for every tile it cannot fetch. One is enough to warn.
  function watchTiles(tileLayer, access) {
    if (tileLayer && typeof tileLayer.on === 'function') {
      tileLayer.on('tileerror', function () { access.tileProblem(); });
    }
  }

  /**
   * "Show on map" for one result. Needs the Leaflet map and the marker for that result.
   * Returns true when the map was moved. Focus stays on the button, and `announce` (a
   * function taking text) tells screen reader users what happened.
   */
  function showOnMap(map, marker, name, announce) {
    if (!map || !marker) {
      if (announce) announce('The map is not available, so ' + name + ' cannot be shown on it. Use Directions instead.');
      return false;
    }
    try {
      var at = marker.getLatLng();
      map.setView(at, Math.max(typeof map.getZoom === 'function' ? map.getZoom() : 0, 14));
      if (typeof marker.openPopup === 'function') marker.openPopup();
    } catch (e) {
      if (announce) announce('The map could not be moved. Use Directions instead.');
      return false;
    }
    if (announce) announce('Showing ' + name + ' on the map.');
    return true;
  }

  return {
    esc: esc,
    validPoint: validPoint,
    directionsUrl: directionsUrl,
    telHref: telHref,
    describeItem: describeItem,
    actionsHtml: actionsHtml,
    noMapNote: noMapNote,
    markerOptions: markerOptions,
    popupHtml: popupHtml,
    renderList: renderList,
    mapAccess: mapAccess,
    watchTiles: watchTiles,
    showOnMap: showOnMap
  };
});
