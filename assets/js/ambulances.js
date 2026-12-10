document.addEventListener('DOMContentLoaded', function() {
    const DS = window.DirectoryStates;
    const SORT = window.DirectorySort;

    // Sample listings for demonstration. They are not real ambulance services (see the notice on the page).
    // A real source can be registered with window.ReliefDirectorySources.ambulances (directory-states.js).
    const SAMPLE_AMBULANCES = [
        {
            id: 1,
            name: "City Emergency Medical Services",
            type: "Emergency",
            location: "123 Main St, Downtown",
            phone: "+1 555 911 0000",
            responseTime: "5-10 minutes",
            lat: 40.7128,
            lng: -74.0060
        },
        {
            id: 2,
            name: "Metro Ambulance Service",
            type: "Emergency & Non-Emergency",
            location: "456 Oak Ave, Westside",
            phone: "+1 555 922 1111",
            responseTime: "10-15 minutes",
            lat: 40.7328,
            lng: -74.0260
        },
        {
            id: 3,
            name: "Regional Medical Transport",
            type: "Non-Emergency",
            location: "789 Pine Rd, Northside",
            phone: "+1 555 933 2222",
            responseTime: "30-45 minutes",
            lat: 40.7528,
            lng: -74.0160
        },
        {
            id: 4,
            name: "Community Ambulance Network",
            type: "Emergency",
            location: "321 Elm Blvd, Eastside",
            phone: "+1 555 944 3333",
            responseTime: "15-20 minutes",
            lat: 40.7028,
            lng: -73.9960
        }
    ];

    let ambulanceServices = [];

    // DOM elements
    const statusEl = document.getElementById('directory-status');
    const demoNote = document.getElementById('demo-note');
    if (demoNote && DS) demoNote.textContent = DS.demoNotice('ambulances');
    const ambulanceList = document.querySelector('.ambulance-list');
    const sortSelect = document.getElementById('ambulance-sort');
    const SORT_CHOICES = [
        { value: 'name', label: 'Name (A to Z)' },
        { value: 'distance', label: 'Distance' }
    ];
    const call911Button = document.querySelector('.btn-call-911');
    const requestButton = document.querySelector('.btn-request');

    // Initialize map
    let map;
    let markers = [];
    let userMarker = null;
    const DEFAULT_CENTER = [22.9868, 87.8550]; // West Bengal, used when no location is saved

    // Returns [lat, lng] from the saved location, or null.
    function getUserLocation() {
        const saved = window.ReliefLocation ? window.ReliefLocation.loadLocation() : null;
        return saved ? [saved.lat, saved.lng] : null;
    }

    function setUserMarker(location) {
        if (!map) return;
        if (userMarker) {
            map.removeLayer(userMarker);
            userMarker = null;
        }
        if (location) {
            const userIcon = L.icon({
                iconUrl: '../assets/images/user-marker.png',
                iconSize: [32, 32],
                iconAnchor: [16, 32],
                popupAnchor: [0, -32]
            });
            userMarker = L.marker(location, { icon: userIcon }).addTo(map).bindPopup('Your Location');
        }
    }

    document.addEventListener('relief:location-changed', function() {
        if (ambulanceServices.length && ambulanceList.children.length) displayAmbulanceServices();
        if (!map) return;
        const location = getUserLocation();
        setUserMarker(location);
        if (location) map.setView(location, 13);
    });

    // Without the shared list helper the page still shows names, addresses and phone links.
    const DL = window.DirectoryList;
    let mapAccess = null;
    const markerById = {};

    // The map library comes from a CDN. When it did not load (offline, blocked, slow) the rest of the page
    // still works, so say that the map is missing instead of leaving an empty box.
    function showMapUnavailable(mapElement) {
        const message = 'The map could not be loaded, so it is not shown. The ambulance list still has every name, address and phone number, and Directions opens the route in your maps app.';
        if (mapAccess) {
            mapAccess.unavailable(message);
            return;
        }
        mapElement.hidden = true;
        const note = document.createElement('p');
        note.className = 'map-unavailable';
        note.setAttribute('role', 'status');
        note.textContent = message;
        mapElement.parentNode.insertBefore(note, mapElement);
    }

    function initMap() {
        const mapElement = document.getElementById('map');
        if (!mapElement) return;
        if (DL) {
            if (!ambulanceList.id) ambulanceList.id = 'ambulance-results';
            mapAccess = DL.mapAccess(mapElement, {
                label: 'Map of ambulance services. Every service on the map is also in the list.',
                listElement: ambulanceList,
                listId: ambulanceList.id,
                noteId: 'ambulances-map-note'
            });
        }
        if (typeof L === 'undefined') {
            showMapUnavailable(mapElement);
            return;
        }

        // Use the saved location if there is one, otherwise a West Bengal overview
        const userLocation = getUserLocation();
        const center = userLocation || DEFAULT_CENTER;

        map = L.map('map').setView(center, userLocation ? 13 : 7);

        const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);
        if (mapAccess) DL.watchTiles(tiles, mapAccess);

        // Add marker for user's location if available
        setUserMarker(userLocation);

        // The ambulance markers are added once the list has loaded.
        updateMapMarkers(ambulanceServices);
    }

    function updateMapMarkers(ambulancesToShow) {
        if (!map) return;
        // Clear existing markers
        markers.forEach(marker => map.removeLayer(marker));
        markers = [];
        Object.keys(markerById).forEach(id => { delete markerById[id]; });

        // Add new markers with ambulance icons, only for services with a valid position
        ambulancesToShow.forEach(ambulance => {
            const model = describe(ambulance);
            if (!model.onMap) return;
            const ambulanceIcon = L.icon({
                iconUrl: '../assets/images/ambulance-marker.png',
                iconSize: [32, 32],
                iconAnchor: [16, 32],
                popupAnchor: [0, -32]
            });

            const options = DL ? DL.markerOptions(ambulance.name) : {};
            options.icon = ambulanceIcon;
            const marker = L.marker([model.lat, model.lng], options)
                .addTo(map)
                .bindPopup(DL ? DL.popupHtml(model) : esc(ambulance.name));

            markers.push(marker);
            markerById[ambulance.id] = marker;
        });

        // Adjust map view to show all markers if there are any
        if (markers.length > 0) {
            const markerGroup = L.featureGroup(markers);
            map.fitBounds(markerGroup.getBounds().pad(0.2));
        }
    }

    function esc(value) {
        return DS ? DS.escapeHtml(value) : String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function describe(ambulance) {
        return DL ? DL.describeItem(ambulance, { address: ['location'] }) : {
            id: String(ambulance.id), name: ambulance.name, address: ambulance.location, phone: ambulance.phone,
            telHref: ambulance.phone ? 'tel:' + String(ambulance.phone).replace(/[^\d+]/g, '') : null, onMap: false
        };
    }

    function announce(message) {
        if (statusEl) statusEl.textContent = message;
    }

    // One list item per service: name, address, phone, response time and actions with their own names.
    function itemHtml(ambulance) {
        const model = describe(ambulance);
        const actions = DL
            ? DL.actionsHtml(model, { mapActive: Boolean(map) })
            : (model.telHref ? '<a class="btn-call" href="' + esc(model.telHref) + '" aria-label="Call ' + esc(model.name) + '">Call</a>' : '');
        return `
                <div class="ambulance-info">
                    <h4>${esc(ambulance.name)}</h4>
                    <p><i class="fas fa-map-marker-alt" aria-hidden="true"></i> <span class="sr-only">Address: </span>${esc(ambulance.location)}</p>
                    <p><i class="fas fa-phone" aria-hidden="true"></i> <span class="sr-only">Phone: </span>${esc(ambulance.phone)}</p>
                    ${ambulance.distanceKm != null && SORT ? `<p><i class="fas fa-route" aria-hidden="true"></i> ${esc(SORT.formatDistance(ambulance.distanceKm))} (from your saved location)</p>` : ''}
                    <p><i class="fas fa-clock" aria-hidden="true"></i> Response time (sample figure, not confirmed): ${esc(ambulance.responseTime)}</p>
                    ${DL ? DL.noMapNote(model) : ''}
                </div>
                <div class="ambulance-actions">${actions}</div>
            `;
    }

    // Display ambulance services
    function displayAmbulanceServices() {
        // Sorted by name, or by distance when a service has a valid position and the visitor's location is saved.
        let shown = ambulanceServices;
        let sortNote = '';
        if (SORT) {
            const origin = getUserLocation();
            const result = SORT.sort(ambulanceServices, { by: sortSelect ? sortSelect.value : 'name', origin: origin ? { lat: origin[0], lng: origin[1] } : null });
            shown = result.items;
            sortNote = SORT.describe(result, {}, 'ambulance services');
        }
        if (statusEl) statusEl.textContent = shown.length + (shown.length === 1 ? ' ambulance service listed.' : ' ambulance services listed.') + (sortNote ? ' ' + sortNote : '');
        if (DL) {
            DL.renderList(ambulanceList, shown, {
                label: shown.length + ' ambulance services (sample listings)',
                itemClass: 'ambulance-item',
                renderItem: itemHtml
            });
        } else {
            ambulanceList.innerHTML = '<ul class="results-list">' + shown.map(a => '<li class="ambulance-item">' + itemHtml(a) + '</li>').join('') + '</ul>';
        }
    }

    // One listener for the buttons in the list (the list is rebuilt when it loads).
    ambulanceList.addEventListener('click', function(e) {
        const target = e.target;
        const closest = (selector) => (target && typeof target.closest === 'function' ? target.closest(selector) : null);
        const showButton = closest('.btn-show-on-map');
        if (showButton && DL) {
            const id = showButton.getAttribute('data-id');
            const service = ambulanceServices.find(a => String(a.id) === id);
            DL.showOnMap(map, markerById[id], service ? service.name : 'this service', announce);
            return;
        }
        const directionsButton = closest('.btn-directions');
        if (directionsButton && DL) {
            const url = DL.directionsUrl(parseFloat(directionsButton.getAttribute('data-lat')), parseFloat(directionsButton.getAttribute('data-lng')));
            if (url) window.open(url, '_blank', 'noopener');
        }
    });

    // Emergency call button
    call911Button.addEventListener('click', function() {
        window.open('tel:911');
    });

    // Request non-emergency transport
    requestButton.addEventListener('click', function() {
        // In a real app, this would open a request form
        alert('Opening non-emergency medical transport request form');
    });

    if (sortSelect) {
        sortSelect.addEventListener('change', () => { displayAmbulanceServices(); });
        sortSelect.setAttribute('aria-describedby', 'directory-status');
    }

    function showAmbulances(items) {
        ambulanceServices = items;
        if (SORT && sortSelect) SORT.syncSelect(sortSelect, items, SORT_CHOICES);
        displayAmbulanceServices();
        updateMapMarkers(items);
    }

    // The emergency buttons above work without the list, the map or any data. The list itself
    // goes through the shared states; without that script the sample list is shown directly.
    try { initMap(); } catch (error) { map = null; }
    if (DS) {
        DS.createLoader({
            container: ambulanceList,
            statusEl,
            kind: 'ambulances',
            source: DS.sourceFor('ambulances', () => SAMPLE_AMBULANCES, window),
            isRecord: a => Boolean(a && typeof a.name === 'string' && a.name.trim()),
            onReady: showAmbulances,
            onError: () => { ambulanceServices = []; updateMapMarkers([]); },
            onEmpty: () => { ambulanceServices = []; updateMapMarkers([]); }
        }).run();
    } else {
        showAmbulances(SAMPLE_AMBULANCES);
    }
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
