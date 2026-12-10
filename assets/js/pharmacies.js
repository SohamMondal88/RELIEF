document.addEventListener('DOMContentLoaded', function() {
    const DS = window.DirectoryStates;
    const DL = window.DirectoryList;
    const SORT = window.DirectorySort;
    if (!DS || !DL || !SORT) return;

    // Sample listings for demonstration. They are not real pharmacies (see the notice on the page).
    // A real source can be registered with window.ReliefDirectorySources.pharmacies (directory-states.js).
    const SAMPLE_PHARMACIES = [
        {
            id: 1,
            name: "City Pharmacy",
            type: "Chain Pharmacy",
            location: "123 Main St, Downtown",
            services: ["Home Delivery", "Vaccines"],
            phone: "+1 555 123 4567",
            hours: {
                monFri: "8:00 AM - 10:00 PM",
                sat: "9:00 AM - 8:00 PM",
                sun: "10:00 AM - 6:00 PM"
            },
            lat: 40.7128,
            lng: -74.0060,
            image: "../assets/images/pharmacy1.jpg"
        },
        {
            id: 2,
            name: "24-Hour Drug Mart",
            type: "24-Hour",
            location: "456 Oak Ave, Westside",
            services: ["24-Hour", "Home Delivery", "Compounding"],
            phone: "+1 555 234 5678",
            hours: {
                monFri: "Open 24 hours",
                sat: "Open 24 hours",
                sun: "Open 24 hours"
            },
            lat: 40.7328,
            lng: -74.0260,
            image: "../assets/images/pharmacy2.jpg"
        },
        {
            id: 3,
            name: "Greenleaf Pharmacy",
            type: "Independent",
            location: "789 Pine Rd, Northside",
            services: ["Compounding", "Vaccines"],
            phone: "+1 555 345 6789",
            hours: {
                monFri: "9:00 AM - 7:00 PM",
                sat: "9:00 AM - 5:00 PM",
                sun: "Closed"
            },
            lat: 40.7528,
            lng: -74.0160,
            image: "../assets/images/pharmacy3.jpg"
        },
        {
            id: 4,
            name: "General Hospital Pharmacy",
            type: "Hospital Pharmacy",
            location: "321 Elm Blvd, Eastside",
            services: ["Specialty Medications"],
            phone: "+1 555 456 7890",
            hours: {
                monFri: "8:00 AM - 8:00 PM",
                sat: "9:00 AM - 5:00 PM",
                sun: "10:00 AM - 4:00 PM"
            },
            lat: 40.7028,
            lng: -73.9960,
            image: "../assets/images/pharmacy4.jpg"
        },
        {
            id: 5,
            name: "QuickCare Pharmacy",
            type: "Chain Pharmacy",
            location: "654 Maple St, Downtown",
            services: ["Home Delivery", "Vaccines"],
            phone: "+1 555 567 8901",
            hours: {
                monFri: "7:00 AM - 11:00 PM",
                sat: "8:00 AM - 10:00 PM",
                sun: "9:00 AM - 8:00 PM"
            },
            lat: 40.7128,
            lng: -74.0160,
            image: "../assets/images/pharmacy5.jpg"
        },
        {
            id: 6,
            name: "Southside Drugs",
            type: "Independent",
            location: "987 Cedar Ln, Southside",
            services: ["Compounding"],
            phone: "+1 555 678 9012",
            hours: {
                monFri: "8:30 AM - 6:30 PM",
                sat: "9:00 AM - 4:00 PM",
                sun: "Closed"
            },
            lat: 40.6928,
            lng: -74.0360,
            image: "../assets/images/pharmacy6.jpg"
        }
    ];

    let pharmacies = [];

    // DOM elements
    const statusEl = document.getElementById('directory-status');
    const demoNote = document.getElementById('demo-note');
    if (demoNote) demoNote.textContent = DS.demoNotice('pharmacies');
    const pharmaciesList = document.querySelector('.pharmacies-list');
    const searchInput = document.querySelector('.search-box input');
    const pharmacyTypeFilter = document.getElementById('pharmacy-type');
    const locationFilter = document.getElementById('location');
    const servicesFilter = document.getElementById('services');
    const filterButton = document.querySelector('.btn-filter');
    const sortSelect = document.querySelector('.sort-options select');

    // Initialize map
    let map;
    let markers = [];
    const markerById = {};
    let mapAccess = null;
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
            userMarker = L.marker(location).addTo(map).bindPopup('Your Location');
        }
    }

    document.addEventListener('relief:location-changed', function() {
        if (pharmacies.length) filterPharmacies();
        if (!map) return;
        const location = getUserLocation();
        setUserMarker(location);
        map.setView(location || DEFAULT_CENTER, location ? 13 : 7);
    });

    function initMap() {
        const mapElement = document.getElementById('map');
        if (!mapElement) return;
        // The list is the primary view. The map is labelled as a region that repeats the list.
        if (!pharmaciesList.id) pharmaciesList.id = 'pharmacies-results';
        mapAccess = DL.mapAccess(mapElement, {
            label: 'Map of pharmacies. Every pharmacy on the map is also in the list of results.',
            listElement: pharmaciesList,
            listId: pharmaciesList.id,
            noteId: 'pharmacies-map-note'
        });
        // The map library comes from a CDN. Without it the list still works.
        if (typeof L === 'undefined') {
            mapAccess.unavailable('The map could not be loaded. The pharmacy list still has every name, address and phone number, and Directions opens the route in your maps app.');
            return;
        }
        try {
            // Use the saved location if there is one, otherwise a West Bengal overview
            const userLocation = getUserLocation();
            const center = userLocation || DEFAULT_CENTER;

            map = L.map('map').setView(center, userLocation ? 13 : 7);

            const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            }).addTo(map);
            DL.watchTiles(tiles, mapAccess);

            // Add marker for user's location if available
            setUserMarker(userLocation);
        } catch (error) {
            map = null;
            mapAccess.unavailable('The map could not be shown. The pharmacy list still has every name, address and phone number.');
        }
    }

    function updateMapMarkers(pharmaciesToShow) {
        if (!map) return;
        // Clear existing markers
        markers.forEach(marker => map.removeLayer(marker));
        markers = [];
        Object.keys(markerById).forEach(id => { delete markerById[id]; });

        // Add new markers, only for results that have a valid position (the others stay in the list)
        pharmaciesToShow.forEach(pharmacy => {
            const model = DL.describeItem(pharmacy);
            if (!model.onMap) return;
            const marker = L.marker([model.lat, model.lng], DL.markerOptions(pharmacy.name))
                .addTo(map)
                .bindPopup(DL.popupHtml(model));

            markers.push(marker);
            markerById[pharmacy.id] = marker;
        });

        // Adjust map view to show all markers if there are any
        if (markers.length > 0) {
            const markerGroup = new L.featureGroup(markers);
            map.fitBounds(markerGroup.getBounds().pad(0.2));
        }
    }

    // Filter pharmacies based on search and filters
    // The option values on the page, and the pharmacy type each one means.
    const TYPE_BY_FILTER = { '24-hour': '24-hour', chain: 'chain pharmacy', independent: 'independent', hospital: 'hospital pharmacy' };

    function selectedText(select) {
        const option = select && select.options ? select.options[select.selectedIndex] : null;
        return option ? option.textContent : (select ? select.value : '');
    }

    function currentFilterLabels() {
        return SORT.activeFilterLabels([
            { label: 'Search', value: searchInput.value.trim() },
            { label: 'Type', value: pharmacyTypeFilter.value, text: selectedText(pharmacyTypeFilter) },
            { label: 'Location', value: locationFilter.value, text: selectedText(locationFilter) },
            { label: 'Service', value: servicesFilter.value, text: selectedText(servicesFilter) }
        ]);
    }

    function resetFilters() {
        searchInput.value = '';
        [pharmacyTypeFilter, locationFilter, servicesFilter].forEach(select => { select.value = ''; });
        filterPharmacies();
        searchInput.focus();
    }

    // Filter pharmacies based on search and filters
    function filterPharmacies() {
        const searchTerm = searchInput.value.trim().toLowerCase();
        const pharmacyType = pharmacyTypeFilter.value;
        const location = locationFilter.value;
        const services = servicesFilter.value;

        const filteredPharmacies = pharmacies.filter(pharmacy => {
            const matchesSearch = !searchTerm ||
                pharmacy.name.toLowerCase().includes(searchTerm) ||
                pharmacy.location.toLowerCase().includes(searchTerm);

            const matchesPharmacyType = !pharmacyType || String(pharmacy.type).toLowerCase() === (TYPE_BY_FILTER[pharmacyType] || pharmacyType.toLowerCase());
            const matchesLocation = !location || pharmacy.location.toLowerCase().includes(location.toLowerCase());
            const matchesServices = !services || pharmacy.services.some(s =>
                s.toLowerCase().includes(services.toLowerCase().replace('-', ' ')));

            return matchesSearch && matchesPharmacyType && matchesLocation && matchesServices;
        });

        displayPharmacies(filteredPharmacies);
    }

    // Sorting is deterministic and uses only what a record says: its name, a valid position, or its services.
    // There is no rating sort: the listings carry no ratings.
    const SORT_CHOICES = [
        { value: 'name', label: 'Name (A to Z)' },
        { value: 'distance', label: 'Distance' },
        { value: 'delivery', label: 'Home delivery listed first' }
    ];
    const SORT_FLAGS = { delivery: p => Array.isArray(p.services) && p.services.includes('Home Delivery') };

    function sortPharmacies(list, sortBy) {
        const origin = getUserLocation();
        return SORT.sort(list, { by: sortBy, origin: origin ? { lat: origin[0], lng: origin[1] } : null, flags: SORT_FLAGS });
    }

    // Display pharmacies in the UI
    function displayPharmacies(pharmaciesToDisplay) {
        pharmaciesList.innerHTML = '';

        if (pharmaciesToDisplay.length === 0) {
            const labels = currentFilterLabels();
            DS.show(pharmaciesList, 'no-match', { kind: 'pharmacies', hasFilters: labels.length > 0, activeFilters: labels }, { onClearFilters: resetFilters });
            if (statusEl) statusEl.textContent = DS.statusText('no-match', { kind: 'pharmacies' });
            updateMapMarkers([]);
            return;
        }
        if (statusEl) statusEl.textContent = pharmaciesToDisplay.length + (pharmaciesToDisplay.length === 1 ? ' pharmacy found.' : ' pharmacies found.');

        const sortResult = sortPharmacies(pharmaciesToDisplay, sortSelect.value);
        const sortedPharmacies = sortResult.items;
        const sortNote = SORT.describe(sortResult, { delivery: 'pharmacies that list home delivery' }, 'pharmacies');
        const activeLabels = currentFilterLabels();
        if (statusEl && activeLabels.length) statusEl.textContent += ' Filters: ' + activeLabels.join('; ') + '.';
        if (statusEl && sortNote) statusEl.textContent += ' ' + sortNote;

        const count = sortedPharmacies.length + (sortedPharmacies.length === 1 ? ' pharmacy' : ' pharmacies');
        DL.renderList(pharmaciesList, sortedPharmacies, {
            label: count + ' (sample listings)',
            itemClass: 'pharmacy-card',
            renderItem: pharmacy => {
                const model = DL.describeItem(pharmacy, { address: ['location'] });
                const hours = pharmacy.hours || {};
                return `
                <div class="pharmacy-image" style="background-image: url('${DS.escapeHtml(pharmacy.image)}')" role="presentation"></div>
                <div class="pharmacy-info">
                    <h4 class="pharmacy-name">${DS.escapeHtml(pharmacy.name)}</h4>
                    <p class="pharmacy-type">${DS.escapeHtml(pharmacy.type)}</p>
                    <p class="pharmacy-location"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> <span class="sr-only">Address: </span>${DS.escapeHtml(pharmacy.location)}</p>
                    ${pharmacy.distanceKm != null ? `<p class="pharmacy-distance">${DS.escapeHtml(SORT.formatDistance(pharmacy.distanceKm))} (from your saved location)</p>` : ''}
                    <p class="pharmacy-phone"><span class="sr-only">Phone: </span>${DS.escapeHtml(pharmacy.phone)}</p>
                    <div class="pharmacy-services">
                        ${(pharmacy.services || []).map(service =>
                            `<span class="service-tag">${DS.escapeHtml(service)}</span>`
                        ).join('')}
                    </div>
                    <div class="pharmacy-hours">
                        <div class="hours-item">
                            <span>Mon-Fri:</span>
                            <span>${DS.escapeHtml(hours.monFri)}</span>
                        </div>
                        <div class="hours-item">
                            <span>Sat:</span>
                            <span>${DS.escapeHtml(hours.sat)}</span>
                        </div>
                        <div class="hours-item">
                            <span>Sun:</span>
                            <span>${DS.escapeHtml(hours.sun)}</span>
                        </div>
                    </div>
                    ${DL.noMapNote(model)}
                    <div class="pharmacy-actions">
                        <button type="button" class="btn-delivery" data-id="${DS.escapeHtml(pharmacy.id)}" aria-label="Request delivery from ${DS.escapeHtml(pharmacy.name)}">
                            <i class="fas fa-truck" aria-hidden="true"></i> Request Delivery
                        </button>
                        ${DL.actionsHtml(model, { mapActive: Boolean(map) })}
                    </div>
                </div>
            `;
            }
        });
        updateMapMarkers(sortedPharmacies);
    }

    // One listener for every button in the list (the list is rebuilt on each search).
    pharmaciesList.addEventListener('click', function(e) {
        const target = e.target;
        const closest = (selector) => (target && typeof target.closest === 'function' ? target.closest(selector) : null);
        const deliveryButton = closest('.btn-delivery');
        if (deliveryButton) {
            requestDelivery(deliveryButton.getAttribute('data-id'));
            return;
        }
        const showButton = closest('.btn-show-on-map');
        if (showButton) {
            const id = showButton.getAttribute('data-id');
            const pharmacy = pharmacies.find(p => String(p.id) === id);
            DL.showOnMap(map, markerById[id], pharmacy ? pharmacy.name : 'this pharmacy', announce);
            return;
        }
        const directionsButton = closest('.btn-directions');
        if (directionsButton) {
            const url = DL.directionsUrl(parseFloat(directionsButton.getAttribute('data-lat')), parseFloat(directionsButton.getAttribute('data-lng')));
            if (url) window.open(url, '_blank', 'noopener');
        }
    });

    function announce(message) {
        if (statusEl) statusEl.textContent = message;
    }

    // Request delivery function
    function requestDelivery(pharmacyId) {
        const pharmacy = pharmacies.find(p => String(p.id) === String(pharmacyId));
        if (!pharmacy) return;

        // Check if pharmacy offers delivery
        if (!pharmacy.services.includes("Home Delivery")) {
            alert("This pharmacy doesn't offer home delivery service.");
            return;
        }

        // In a real app, this would open a delivery request form
        alert(`Requesting delivery from ${pharmacy.name}\nPhone: ${pharmacy.phone}\nLocation: ${pharmacy.location}`);
    }

    // Event listeners
    searchInput.addEventListener('input', filterPharmacies);
    filterButton.addEventListener('click', filterPharmacies);
    sortSelect.addEventListener('change', () => {
        filterPharmacies();
    });

    // The map does not depend on the list, so it starts first and the markers follow the list.
    initMap();
    const loader = DS.createLoader({
        container: pharmaciesList,
        statusEl,
        kind: 'pharmacies',
        source: DS.sourceFor('pharmacies', () => SAMPLE_PHARMACIES, window),
        isRecord: p => Boolean(p && typeof p.name === 'string' && p.name.trim() && typeof p.location === 'string' && Array.isArray(p.services)),
        onReady: items => {
            pharmacies = items;
            SORT.syncSelect(sortSelect, pharmacies, SORT_CHOICES, SORT_FLAGS);
            sortSelect.setAttribute('aria-describedby', 'directory-status');
            filterPharmacies();
        },
        onError: () => updateMapMarkers([]),
        onEmpty: () => updateMapMarkers([])
    });
    loader.run();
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
