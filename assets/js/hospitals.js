document.addEventListener('DOMContentLoaded', function() {
    const U = window.FacilityUtils;
    const DATA_URL = '../assets/data/facilities.json';
    const R = typeof ReliefResilience !== 'undefined' ? ReliefResilience : null;
    const DS = window.DirectoryStates;
    const DL = window.DirectoryList;
    const SORT = window.DirectorySort;
    const SF = window.SavedFacilities;
    const DEFAULT_CENTER = [22.9868, 87.8550]; // West Bengal, used when no location is saved

    const hospitalsList = document.querySelector('.hospitals-list');
    const searchInput = document.querySelector('.search-box input');
    const searchForm = document.querySelector('.search-box');
    const facilityTypeFilter = document.getElementById('facility-type');
    const districtFilter = document.getElementById('location');
    const servicesFilter = document.getElementById('services');
    const verifiedOnly = document.getElementById('verified-only');
    const accessibilityFilter = document.getElementById('accessibility');
    const accessibilityGroup = document.getElementById('accessibility-group');
    const hoursFilter = document.getElementById('hours-filter');
    const hoursGroup = document.getElementById('hours-group');
    const activeFiltersEl = document.getElementById('active-filters');
    const filtersPanel = document.getElementById('filters-panel');
    const filtersCount = document.getElementById('filters-count');
    const filterButton = document.querySelector('.btn-filter');
    const sortSelect = document.querySelector('.sort-options select');
    const statusEl = document.getElementById('directory-status');
    const locateButton = document.getElementById('use-my-location');

    if (!hospitalsList || !U || !DS || !DL || !SORT || !SF) return;

    let facilities = [];
    let reviewPolicy = U.getReviewPolicy(null);
    let map = null;
    let markers = [];
    const markerById = {};
    let mapAccess = null;
    let userMarker = null;

    // Saved facilities (saved-facilities.js): kept in this browser only, so they work offline.
    // Nothing syncs them to an account, and the page says so.
    const savedList = document.getElementById('saved-facilities-list');
    const savedNote = document.getElementById('saved-sync-note');
    const savedStatus = document.getElementById('saved-status');
    let directoryLoaded = false;

    function browserStorage() {
        try { return window.localStorage; } catch (error) { return null; }
    }
    const store = SF ? SF.create({ storage: browserStorage() }) : null;

    function online() {
        return typeof navigator === 'undefined' || navigator.onLine !== false;
    }

    function savedMessage(text) {
        if (savedStatus) savedStatus.textContent = text;
    }

    function renderSyncNote() {
        if (!savedNote || !SF) return;
        savedNote.textContent = SF.syncInfo({ online: online(), storageAvailable: store ? store.available() : false }).message;
    }

    function renderSavedFacilities() {
        if (!savedList) return;
        renderSyncNote();
        const raw = store ? store.list() : [];
        // Only compare with the directory once it has loaded, so a failed load never flags everything as gone.
        const items = directoryLoaded && SF ? SF.reconcile(raw, facilities) : raw;
        savedList.textContent = '';

        if (items.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'saved-empty';
            empty.textContent = 'No saved facilities yet. Use Save on a facility below.';
            savedList.appendChild(empty);
            return;
        }

        const ul = document.createElement('ul');
        ul.className = 'saved-items';
        ul.setAttribute('aria-label', items.length + (items.length === 1 ? ' saved facility' : ' saved facilities'));
        items.forEach(item => {
            const row = document.createElement('li');
            row.className = 'saved-item';
            row.setAttribute('data-id', String(item.id));

            const name = document.createElement('strong');
            name.textContent = item.name;
            row.appendChild(name);
            if (item.location) {
                const location = document.createElement('div');
                location.textContent = item.location;
                row.appendChild(location);
            }
            const meta = document.createElement('div');
            meta.className = 'saved-meta';
            meta.textContent = 'Saved copy, added ' + new Date(item.savedAt).toLocaleDateString();
            row.appendChild(meta);

            if (item.status === 'unavailable') {
                const gone = document.createElement('div');
                gone.className = 'saved-warning';
                gone.textContent = 'No longer in the directory. This is the copy you saved, and its details may be out of date. Call before you travel, or remove it.';
                row.appendChild(gone);
            } else if (item.status === 'changed') {
                const changed = document.createElement('div');
                changed.className = 'saved-warning';
                changed.textContent = 'The directory now lists different details for this facility. Check the entry below. This is the copy you saved.';
                row.appendChild(changed);
            }

            const phoneHref = DL.telHref(item.phone);
            if (phoneHref) {
                const call = document.createElement('a');
                call.href = phoneHref;
                call.textContent = 'Call ' + item.phone;
                call.setAttribute('aria-label', 'Call ' + item.name + ' on ' + item.phone);
                row.appendChild(call);
            }

            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'btn-save is-saved';
            remove.textContent = 'Remove';
            remove.setAttribute('aria-label', 'Remove ' + item.name + ' from saved facilities');
            remove.addEventListener('click', () => toggleSaved(String(item.id), item.name));
            row.appendChild(remove);

            ul.appendChild(row);
        });
        savedList.appendChild(ul);
    }

    function toggleSaved(id, savedName) {
        if (!store) return;
        const facility = facilities.find(f => f.id === id);
        let result;
        if (store.isSaved(id)) {
            result = store.remove(id);
            savedMessage(result.ok
                ? (savedName || (facility && facility.name) || 'The facility') + ' was removed from your saved facilities.'
                : SF.FAILURE_MESSAGES[result.reason] || SF.FAILURE_MESSAGES.storage);
        } else {
            if (!facility) return; // a record that is not (or no longer) in the directory cannot be saved
            result = store.save(facility);
            if (!result.ok) savedMessage(SF.FAILURE_MESSAGES[result.reason] || SF.FAILURE_MESSAGES.storage);
            else if (result.duplicate) savedMessage(facility.name + ' is already saved.');
            else savedMessage(facility.name + ' was saved on this device only.' + (online() ? '' : ' You are offline, it is still saved.'));
        }
        refreshSavedViews();
    }

    function updateSaveButtons() {
        const savedIds = new Set((store ? store.list() : []).map(item => String(item.id)));
        document.querySelectorAll('.hospitals-list .btn-save').forEach(button => {
            const saved = savedIds.has(button.getAttribute('data-id'));
            button.classList.toggle('is-saved', saved);
            button.textContent = saved ? 'Saved' : 'Save';
            button.setAttribute('aria-pressed', saved ? 'true' : 'false');
        });
    }

    // The saved list and every Save button show the same state, so both are redrawn together.
    function refreshSavedViews() {
        renderSavedFacilities();
        updateSaveButtons();
    }

    // The saved location comes from the shared location helper (manual entry or GPS).
    // Older visits stored a bare { lat, lng } under the same key, which still parses.
    function readSavedLocation() {
        try {
            if (window.ReliefLocation) {
                const saved = window.ReliefLocation.loadLocation();
                return saved ? { lat: saved.lat, lng: saved.lng } : null;
            }
            return U.parseUserLocation(localStorage.getItem('userLocation'));
        } catch (e) {
            return null;
        }
    }

    function setStatus(message) {
        if (statusEl) statusEl.textContent = message;
    }

    function setUserMarker(location) {
        if (!map) return;
        if (userMarker) {
            map.removeLayer(userMarker);
            userMarker = null;
        }
        if (location) {
            userMarker = L.marker([location.lat, location.lng]).addTo(map).bindPopup('Your Location');
        }
    }

    function initMap() {
        const mapEl = document.getElementById('map');
        if (!mapEl) return;
        // The list is the primary view. The map is labelled as a region that repeats the list.
        if (!hospitalsList.id) hospitalsList.id = 'hospitals-results';
        mapAccess = DL.mapAccess(mapEl, {
            label: 'Map of facilities. Every facility on the map is also in the list of results.',
            listElement: hospitalsList,
            listId: hospitalsList.id,
            noteId: 'hospitals-map-note'
        });
        if (typeof L === 'undefined') {
            // The map library did not load (offline, blocked). The list still works.
            mapAccess.unavailable('The map could not be loaded. The facility list still has every name, address and phone number, and Directions opens the route in your maps app.');
            return;
        }
        try {
            const saved = readSavedLocation();
            const center = saved ? [saved.lat, saved.lng] : DEFAULT_CENTER;
            map = L.map('map').setView(center, saved ? 11 : 7);
            const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            }).addTo(map);
            DL.watchTiles(tiles, mapAccess);
            setUserMarker(saved);
        } catch (error) {
            map = null;
            if (R) R.logError('hospitals map init', error);
            mapAccess.unavailable('The map could not be shown. The facility list still has every name, address and phone number.');
        }
    }

    function updateMapMarkers(list) {
        if (!map) return;
        markers.forEach(marker => map.removeLayer(marker));
        markers = [];
        Object.keys(markerById).forEach(id => { delete markerById[id]; });
        list.forEach(f => {
            const model = DL.describeItem(f);
            if (!model.onMap) return; // still in the list, flagged "Not shown on the map"
            const marker = L.marker([model.lat, model.lng], DL.markerOptions(f.name))
                .addTo(map)
                .bindPopup(DL.popupHtml(model));
            markers.push(marker);
            markerById[f.id] = marker;
        });
        if (markers.length > 0) {
            map.fitBounds(L.featureGroup(markers).getBounds().pad(0.2));
        } else {
            const saved = readSavedLocation();
            map.setView(saved ? [saved.lat, saved.lng] : DEFAULT_CENTER, saved ? 11 : 7);
        }
    }

    function fillSelect(select, firstLabel, values, labelFor) {
        if (!select) return;
        select.innerHTML = '';
        const first = document.createElement('option');
        first.value = '';
        first.textContent = firstLabel;
        select.appendChild(first);
        values.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v;
            opt.textContent = labelFor ? labelFor(v) : v;
            select.appendChild(opt);
        });
    }

    function populateFilters() {
        const options = U.getFilterOptions(facilities);
        fillSelect(facilityTypeFilter, 'All Facilities', options.types, t => U.FACILITY_TYPES[t] || t);
        fillSelect(districtFilter, 'All Areas', options.districts);
        fillSelect(servicesFilter, 'All Services', options.services);
        // These two only appear when some record has the data behind them.
        fillSelect(accessibilityFilter, 'Any accessibility feature', options.accessibility);
        if (accessibilityGroup) accessibilityGroup.hidden = options.accessibility.length === 0;
        fillSelect(hoursFilter, 'Any hours', options.hours, v => U.HOURS_LABELS[v] || v);
        if (hoursGroup) hoursGroup.hidden = options.hours.length === 0;
        // Distance needs a facility with a valid position, the hours sort needs one with hours.
        SORT.syncSelect(sortSelect, facilities, SORT_CHOICES);
        if (sortSelect) sortSelect.setAttribute('aria-describedby', 'directory-status');
    }

    const SORT_CHOICES = [
        { value: 'name', label: 'Name (A to Z)' },
        { value: 'distance', label: 'Distance' },
        { value: 'hours', label: 'Opening hours listed first' }
    ];

    function currentCriteria() {
        return {
            search: searchInput ? searchInput.value : '',
            type: facilityTypeFilter ? facilityTypeFilter.value : '',
            district: districtFilter ? districtFilter.value : '',
            service: servicesFilter ? servicesFilter.value : '',
            accessibility: accessibilityFilter ? accessibilityFilter.value : '',
            hours: hoursFilter ? hoursFilter.value : '',
            verifiedOnly: verifiedOnly ? verifiedOnly.checked : false,
            policy: reviewPolicy
        };
    }

    const FILTER_CONTROLS = {
        search: () => searchInput,
        type: () => facilityTypeFilter,
        district: () => districtFilter,
        service: () => servicesFilter,
        accessibility: () => accessibilityFilter,
        hours: () => hoursFilter,
        verifiedOnly: () => verifiedOnly
    };

    function clearFilter(key) {
        const control = FILTER_CONTROLS[key] && FILTER_CONTROLS[key]();
        if (!control) return;
        if (key === 'verifiedOnly') control.checked = false;
        else control.value = '';
    }

    function resetFilters() {
        Object.keys(FILTER_CONTROLS).forEach(clearFilter);
        applyFilters();
        if (searchInput && typeof searchInput.focus === 'function') searchInput.focus();
    }

    // The filters in use, each removable on its own, plus one button to clear them all.
    function renderActiveFilters(active) {
        if (filtersCount) filtersCount.textContent = active.length ? '(' + active.length + ' active)' : '';
        if (!activeFiltersEl) return;
        activeFiltersEl.innerHTML = '';
        activeFiltersEl.hidden = active.length === 0;
        if (active.length === 0) return;
        const title = document.createElement('span');
        title.className = 'active-filters-title';
        title.textContent = 'Active filters:';
        activeFiltersEl.appendChild(title);
        active.forEach(item => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'filter-chip';
            chip.setAttribute('data-filter', item.key);
            chip.setAttribute('aria-label', 'Remove filter: ' + item.label);
            chip.textContent = item.label + ' \u00d7';
            chip.addEventListener('click', () => { clearFilter(item.key); applyFilters(); });
            activeFiltersEl.appendChild(chip);
        });
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.className = 'btn-filter filter-reset';
        reset.textContent = 'Reset all filters';
        reset.addEventListener('click', resetFilters);
        activeFiltersEl.appendChild(reset);
    }

    function cardHtml(f) {
        const notAvailable = '<span class="not-available">Not available</span>';
        const model = DL.describeItem(f);
        const services = f.services.length
            ? f.services.map(s => '<span class="service-tag">' + U.escapeHtml(s) + '</span>').join('')
            : notAvailable;
        const features = f.accessibility && f.accessibility.length
            ? '<p class="hospital-detail"><strong>Accessibility:</strong> ' + f.accessibility.map(a => U.escapeHtml(a)).join(', ') + '</p>'
            : '';
        // Only a checked, readable listing can say open or closed. Anything else shows the text and nothing more.
        const openState = U.openStatus(f, { policy: reviewPolicy });
        const openBadge = openState.status === 'unknown'
            ? ''
            : ' <span class="open-badge open-' + openState.status + '">' + (openState.status === 'open' ? 'Open now' : 'Closed now') + ' (listed hours, India time)</span>';
        const distance = f.distanceKm != null
            ? '<p class="hospital-distance">' + U.escapeHtml(U.formatDistance(f.distanceKm)) + '</p>'
            : '';
        // The label comes from the review state and the check date, never from a bare flag.
        const label = U.reviewLabel(f, { policy: reviewPolicy });
        const badgeClass = 'badge-' + (label.state === 'pending' ? 'unverified' : label.state);
        const badgeText = label.badge;
        const detail = label.detail;
        return '' +
            '<div class="hospital-info">' +
                '<h4 class="hospital-name">' + U.escapeHtml(f.name) + '</h4>' +
                '<p class="hospital-type">' + U.escapeHtml(U.FACILITY_TYPES[f.type] || f.type || 'Not available') + '</p>' +
                '<p><span class="verify-badge ' + badgeClass + '">' + badgeText + '</span> ' +
                    '<span class="verify-detail">' + U.escapeHtml(detail) + '</span></p>' +
                '<p class="hospital-location"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> ' +
                    (f.district ? U.escapeHtml(f.district) : notAvailable) + '</p>' +
                distance +
                '<p class="hospital-detail"><strong>Address:</strong> ' + (f.address ? U.escapeHtml(f.address) : notAvailable) + '</p>' +
                '<p class="hospital-detail"><strong>Phone:</strong> ' + (f.phone ? U.escapeHtml(f.phone) : notAvailable) + '</p>' +
                '<p class="hospital-detail"><strong>Hours:</strong> ' + (f.hours ? U.escapeHtml(f.hours) : notAvailable) + openBadge + '</p>' +
                features +
                '<div class="hospital-services">' + services + '</div>' +
                DL.noMapNote(model) +
                '<div class="hospital-actions">' +
                    DL.actionsHtml(model, { mapActive: Boolean(map) }) +
                    '<button type="button" class="btn-save" data-id="' + U.escapeHtml(String(f.id)) + '" aria-pressed="false" aria-label="Save ' + U.escapeHtml(f.name) + ' on this device">Save</button>' +
                    '<button type="button" class="btn-correct" data-id="' + U.escapeHtml(String(f.id)) + '" aria-label="Suggest a correction for ' + U.escapeHtml(f.name) + '">Suggest a correction</button>' +
                '</div>' +
            '</div>';
    }

    function render(list, note, active) {
        hospitalsList.innerHTML = '';
        if (list.length === 0) {
            // Records exist, the search or filters leave none: not an error and not an empty directory.
            const labels = (active || []).map(item => item.label);
            DS.show(hospitalsList, 'no-match', { kind: 'hospitals', hasFilters: labels.length > 0, activeFilters: labels }, { onClearFilters: resetFilters });
            setStatus(DS.statusText('no-match', { kind: 'hospitals' }) + (note ? ' ' + note : ''));
            updateMapMarkers([]);
            return;
        }
        const count0 = list.length + (list.length === 1 ? ' facility' : ' facilities');
        DL.renderList(hospitalsList, list, { label: count0 + ' found', itemClass: 'hospital-card', renderItem: cardHtml });
        const count = list.length + (list.length === 1 ? ' facility found.' : ' facilities found.');
        setStatus(note ? count + ' ' + note : count);
        updateSaveButtons();
        updateMapMarkers(list);
    }

    function applyFilters() {
        if (facilities.length === 0) return; // nothing loaded yet (or the list is empty): keep the state shown
        const criteria = currentCriteria();
        const active = U.describeActiveFilters(criteria);
        const summary = U.filterWithSummary(facilities, criteria);
        const sortBy = sortSelect ? sortSelect.value : 'name';
        const location = readSavedLocation();
        // Sorting is deterministic and only uses fields the record has: name, a valid position, or supplied hours.
        const sortResult = SORT.sort(summary.items, { by: sortBy, origin: location });
        const sorted = sortResult.items;
        const notes = [];
        const sortNote = SORT.describe(sortResult, { hours: 'facilities that list opening hours' }, 'facilities');
        if (sortNote) notes.push(sortNote);
        if (summary.unknownHours > 0) {
            notes.push(summary.unknownHours + (summary.unknownHours === 1 ? ' facility was' : ' facilities were') +
                ' left out because its opening hours are unknown or not checked. That does not mean it is closed.');
        }
        renderActiveFilters(active);
        render(sorted, notes.join(' '), active);
    }

    function locateUser() {
        if (!navigator.geolocation) {
            setStatus('Location is not supported by this browser. Sorting by name instead.');
            return;
        }
        setStatus('Finding your location...');
        navigator.geolocation.getCurrentPosition(function(pos) {
            const coords = pos && pos.coords;
            if (!coords || !U.isValidCoord(coords.latitude, coords.longitude)) {
                setStatus('Your device gave an unusable position, so it was ignored. Showing facilities sorted by name.');
                return;
            }
            if (window.ReliefLocation) {
                window.ReliefLocation.saveLocation({
                    lat: coords.latitude,
                    lng: coords.longitude,
                    source: 'gps'
                });
            } else {
                try {
                    localStorage.setItem('userLocation', JSON.stringify({
                        lat: coords.latitude,
                        lng: coords.longitude
                    }));
                } catch (e) { /* storage unavailable; the location is used only for this visit */ }
            }
            setUserMarker(readSavedLocation());
            if (sortSelect) sortSelect.value = 'distance';
            applyFilters();
        }, function(err) {
            const reasons = {
                1: 'Location permission was denied.',
                2: 'Your position is unavailable.',
                3: 'Finding your location took too long.'
            };
            setStatus((reasons[err && err.code] || 'Could not get your location.') + ' Showing facilities sorted by name.');
        }, { timeout: 10000, maximumAge: 300000 });
    }

    // Plain fetch that reports HTTP failures with a status, so they can be told apart.
    function fetchFacilities() {
        const timeoutMs = 10000;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let timedOut = false;
        const timer = controller ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;
        return fetch(DATA_URL, controller ? { signal: controller.signal } : undefined)
            .then(res => {
                if (!res.ok) {
                    const err = new Error('HTTP ' + res.status);
                    err.status = res.status;
                    err.requestId = R ? R.extractRequestId(res) : null;
                    throw err;
                }
                return res.json().catch(() => {
                    const err = new Error('Bad facility data');
                    err.code = 'backend-unavailable';
                    err.reason = 'bad-answer';
                    throw err;
                });
            })
            .catch(err => {
                if (timedOut) { const e = new Error('timeout'); e.reason = 'timeout'; throw e; }
                if (!err.status && !err.reason && navigator.onLine === false) err.reason = 'offline';
                throw err;
            })
            .finally(() => { if (timer) clearTimeout(timer); });
    }

    // Reads and checks the facility file. Throws for anything that is not a usable list, so the
    // loader can tell "could not load" (error) from "loaded, nothing in it" (empty).
    function readFacilities() {
        // Reading a static file is safe to repeat, so transient failures are retried quietly first.
        const load = R
            ? R.retry(fetchFacilities, {
                method: 'GET',
                onRetry: (info) => setStatus('Still trying to load facilities (attempt ' + (info.attempt + 1) + ')...')
            })
            : fetchFacilities();
        return load.then(data => {
            // Records that break the data contract are left out instead of breaking the page.
            const checked = window.FacilitySchema ? window.FacilitySchema.validateDataset(data) : null;
            if (checked && !checked.ok) throw Object.assign(new Error('Facility data is not usable: ' + checked.problems.join('; ')), { code: 'backend-unavailable', reason: 'bad-answer' });
            if (checked && checked.quarantined.length > 0) {
                console.warn('Skipped ' + checked.quarantined.length + ' facility record(s) that break the data contract:',
                    checked.quarantined.map(q => (q.id || '#' + q.index) + ' (' + q.errors.join(', ') + ')'));
            }
            // Every record broken is a data problem, not an empty directory.
            if (checked && checked.accepted.length === 0 && checked.quarantined.length > 0) {
                throw Object.assign(new Error('No facility record is usable'), { code: 'backend-unavailable', reason: 'bad-answer' });
            }
            reviewPolicy = U.getReviewPolicy(data);
            return U.normalizeFacilities(checked ? checked.accepted : data);
        });
    }

    const loader = DS.createLoader({
        container: hospitalsList,
        statusEl,
        kind: 'hospitals',
        resilience: R,
        source: readFacilities,
        isRecord: f => Boolean(f && f.name),
        onReady: items => {
            facilities = items;
            directoryLoaded = true;
            populateFilters();
            applyFilters();
            refreshSavedViews();
            // The correction form (facility-corrections-ui.js) fills its list from this.
            document.dispatchEvent(new CustomEvent('relief:facilities-loaded', { detail: { facilities: facilities } }));
        },
        onError: error => {
            if (R) R.logError('hospitals load', error, { url: R.safeUrl(DATA_URL) });
        }
    });

    function loadFacilities() {
        return loader.run();
    }

    hospitalsList.addEventListener('click', function(e) {
        const saveBtn = e.target.closest('.btn-save');
        if (saveBtn) {
            toggleSaved(saveBtn.getAttribute('data-id'));
            return;
        }
        const showBtn = e.target.closest('.btn-show-on-map');
        if (showBtn) {
            const id = showBtn.getAttribute('data-id');
            const facility = facilities.find(f => f.id === id);
            DL.showOnMap(map, markerById[id], facility ? facility.name : 'this facility', setStatus);
            return;
        }
        const btn = e.target.closest('.btn-directions');
        if (!btn) return;
        const lat = parseFloat(btn.getAttribute('data-lat'));
        const lng = parseFloat(btn.getAttribute('data-lng'));
        if (U.isValidCoord(lat, lng)) {
            window.open('https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng, '_blank', 'noopener');
        }
    });

    // The location panel fires this when the user types a place, uses GPS or clears it
    document.addEventListener('relief:location-changed', function() {
        setUserMarker(readSavedLocation());
        if (facilities.length) applyFilters();
    });

    if (searchForm) searchForm.addEventListener('submit', e => { e.preventDefault(); applyFilters(); });
    if (searchInput) searchInput.addEventListener('input', applyFilters);
    if (filterButton) filterButton.addEventListener('click', applyFilters);
    [facilityTypeFilter, districtFilter, servicesFilter, accessibilityFilter, hoursFilter, verifiedOnly, sortSelect].forEach(el => {
        if (el) el.addEventListener('change', applyFilters);
    });
    if (locateButton) locateButton.addEventListener('click', locateUser);

    // On a small screen the filters start folded so the results are not pushed far down.
    if (filtersPanel && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches) {
        filtersPanel.removeAttribute('open');
    }

    // Older builds stored the facility's coordinates and could hold duplicates. Tidy once, then show the list.
    if (store) store.tidy();
    refreshSavedViews();
    // The same list in another tab, or going online or offline, updates this one.
    window.addEventListener('storage', event => { if (!event || event.key === null || event.key === SF.KEY) refreshSavedViews(); });
    window.addEventListener('online', renderSyncNote);
    window.addEventListener('offline', renderSyncNote);
    initMap();
    loadFacilities();
});

document.addEventListener('DOMContentLoaded', function() {
    // Secondary safety check: ensure hamburger exists and is not already initialized
    const hamburger = document.querySelector('.hamburger');
    if (!hamburger || hamburger.dataset.navInitialized === 'true') {
        return;
    }
    const navLinks = document.querySelector('.nav-links');
    if (navLinks) {
        hamburger.addEventListener('click', function() {
            this.setAttribute('aria-expanded', this.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
            navLinks.classList.toggle('active');
        });
    }
});
