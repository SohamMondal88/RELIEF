document.addEventListener('DOMContentLoaded', function() {
    const DS = window.DirectoryStates;
    const DL = window.DirectoryList;
    const SORT = window.DirectorySort;
    if (!DS || !DL || !SORT) return;

    // Sample listings for demonstration. They are not real doctors (see the notice on the page).
    // A real source can be registered with window.ReliefDirectorySources.doctors (directory-states.js).
    const SAMPLE_DOCTORS = [
        {
            id: 1,
            name: "Dr. Sarah Johnson",
            specialty: "Cardiologist",
            location: "Downtown Medical Center",
            image: "../assets/images/doctor1.jpg",
            bio: "Board-certified cardiologist with 10 years of experience specializing in heart health and preventive care."
        },
        {
            id: 2,
            name: "Dr. Michael Chen",
            specialty: "General Practitioner",
            location: "Westside Clinic",
            image: "../assets/images/doctor2.jpg",
            bio: "Primary care physician focused on family medicine and holistic patient care."
        },
        {
            id: 3,
            name: "Dr. Emily Rodriguez",
            specialty: "Pediatrician",
            location: "Children's Hospital",
            image: "../assets/images/doctor3.jpg",
            bio: "Pediatric specialist with expertise in child development and preventive care."
        },
        {
            id: 4,
            name: "Dr. James Wilson",
            specialty: "Neurologist",
            location: "Neuro Center",
            image: "../assets/images/doctor4.jpg",
            bio: "Neurology expert with focus on migraine treatment and cognitive disorders."
        },
        {
            id: 5,
            name: "Dr. Lisa Park",
            specialty: "Dermatologist",
            location: "Skin Health Clinic",
            image: "../assets/images/doctor5.jpg",
            bio: "Dermatology specialist with expertise in skin cancer prevention and cosmetic procedures."
        },
        {
            id: 6,
            name: "Dr. Robert Taylor",
            specialty: "Psychiatrist",
            location: "Mental Wellness Center",
            image: "../assets/images/doctor6.jpg",
            bio: "Psychiatrist specializing in anxiety, depression, and cognitive behavioral therapy."
        }
    ];

    let doctors = [];

    // DOM elements
    const statusEl = document.getElementById('directory-status');
    const demoNote = document.getElementById('demo-note');
    if (demoNote) demoNote.textContent = DS.demoNotice('doctors');
    const doctorsList = document.querySelector('.doctors-list');
    const searchInput = document.querySelector('.search-box input');
    const specialtyFilter = document.getElementById('specialty');
    const locationFilter = document.getElementById('location');
    const filterButton = document.querySelector('.btn-filter');
    const sortSelect = document.querySelector('.sort-options select');

    // The sample records carry no rating and no availability, so the page offers no sort or filter on them.
    // Sorting is by name, or by distance when a record has a valid position and the visitor's location is saved.
    const SORT_CHOICES = [
        { value: 'name', label: 'Name (A to Z)' },
        { value: 'distance', label: 'Distance' }
    ];

    function getUserLocation() {
        const saved = window.ReliefLocation ? window.ReliefLocation.loadLocation() : null;
        return saved ? { lat: saved.lat, lng: saved.lng } : null;
    }

    function selectedText(select) {
        const option = select && select.options ? select.options[select.selectedIndex] : null;
        return option ? option.textContent : (select ? select.value : '');
    }

    function currentFilterLabels() {
        return SORT.activeFilterLabels([
            { label: 'Search', value: searchInput.value.trim() },
            { label: 'Specialty', value: specialtyFilter.value, text: selectedText(specialtyFilter) },
            { label: 'Location', value: locationFilter.value, text: selectedText(locationFilter) }
        ]);
    }

    // The specialty choices are the specialties in the data, so every choice can match something.
    function fillSpecialties() {
        const specialties = Array.from(new Set(doctors.map(d => d.specialty))).sort((a, b) => a.localeCompare(b));
        specialtyFilter.innerHTML = '';
        const any = document.createElement('option');
        any.value = '';
        any.textContent = 'All Specialties';
        specialtyFilter.appendChild(any);
        specialties.forEach(name => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            specialtyFilter.appendChild(option);
        });
    }

    function resetFilters() {
        searchInput.value = '';
        specialtyFilter.value = '';
        locationFilter.value = '';
        filterDoctors();
        searchInput.focus();
    }

    // Filter doctors based on search and filters
    function filterDoctors() {
        const searchTerm = searchInput.value.trim().toLowerCase();
        const specialty = specialtyFilter.value;
        const location = locationFilter.value.toLowerCase();

        const filteredDoctors = doctors.filter(doctor => {
            const matchesSearch = !searchTerm ||
                doctor.name.toLowerCase().includes(searchTerm) ||
                doctor.specialty.toLowerCase().includes(searchTerm) ||
                String(doctor.bio || '').toLowerCase().includes(searchTerm);
            const matchesSpecialty = !specialty || doctor.specialty === specialty;
            const matchesLocation = !location || String(doctor.location || '').toLowerCase().includes(location);
            return matchesSearch && matchesSpecialty && matchesLocation;
        });

        displayDoctors(filteredDoctors);
    }

    // Display doctors in the UI
    function displayDoctors(doctorsToDisplay) {
        doctorsList.innerHTML = '';

        if (doctorsToDisplay.length === 0) {
            const labels = currentFilterLabels();
            DS.show(doctorsList, 'no-match', { kind: 'doctors', hasFilters: labels.length > 0, activeFilters: labels }, { onClearFilters: resetFilters });
            if (statusEl) statusEl.textContent = DS.statusText('no-match', { kind: 'doctors' });
            return;
        }
        const sortResult = SORT.sort(doctorsToDisplay, { by: sortSelect.value, origin: getUserLocation() });
        const sortedDoctors = sortResult.items;
        if (statusEl) {
            const labels = currentFilterLabels();
            statusEl.textContent = doctorsToDisplay.length + (doctorsToDisplay.length === 1 ? ' doctor found.' : ' doctors found.') +
                (labels.length ? ' Filters: ' + labels.join('; ') + '.' : '') +
                (SORT.describe(sortResult, {}, 'doctors') ? ' ' + SORT.describe(sortResult, {}, 'doctors') : '');
        }

        // This page has no map: the list is the only presentation, so it carries every name,
        // place and action itself (see DirectoryList for the map pages).
        const count = sortedDoctors.length + (sortedDoctors.length === 1 ? ' doctor' : ' doctors');
        DL.renderList(doctorsList, sortedDoctors, {
            label: count + ' (sample listings)',
            itemClass: 'doctor-card',
            renderItem: doctor => `
                <div class="doctor-image" style="background-image: url('${DS.escapeHtml(doctor.image)}')" role="presentation"></div>
                <div class="doctor-info">
                    <h4 class="doctor-name">${DS.escapeHtml(doctor.name)}</h4>
                    <p class="doctor-specialty">${DS.escapeHtml(doctor.specialty)}</p>
                    <p class="doctor-location"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> <span class="sr-only">Location: </span>${DS.escapeHtml(doctor.location)}</p>
                    ${doctor.distanceKm != null ? `<p class="doctor-distance">${DS.escapeHtml(SORT.formatDistance(doctor.distanceKm))} (from your saved location)</p>` : ''}
                    <p class="doctor-bio">${DS.escapeHtml(doctor.bio)}</p>
                    <div class="doctor-availability">
                        <span class="availability-badge">Availability not listed. Ask the clinic.</span>
                        <button type="button" class="btn-book" data-id="${DS.escapeHtml(doctor.id)}" aria-label="Book appointment with ${DS.escapeHtml(doctor.name)}">Book Appointment</button>
                    </div>
                </div>
            `
        });
    }

    // One listener for every Book button (the list is rebuilt on each search).
    doctorsList.addEventListener('click', function(e) {
        const button = e.target && typeof e.target.closest === 'function' ? e.target.closest('.btn-book') : null;
        if (button) bookAppointment(button.getAttribute('data-id'));
    });

    // Book appointment function
    function bookAppointment(doctorId) {
        const doctor = doctors.find(d => d.id == doctorId);
        if (!doctor) return;

        // In a real app, this would redirect to a booking page or show a modal
        alert(`Booking appointment with ${doctor.name}\nSpecialty: ${doctor.specialty}\nLocation: ${doctor.location}`);

        // For demo purposes, we'll store the selected doctor in localStorage
        localStorage.setItem('selectedDoctor', JSON.stringify(doctor));

        // Redirect to appointments page
        window.location.href = '../pages/appointments.html';
    }

    // Event listeners
    searchInput.addEventListener('input', filterDoctors);
    filterButton.addEventListener('click', filterDoctors);
    sortSelect.addEventListener('change', filterDoctors);
    locationFilter.addEventListener('change', filterDoctors);
    specialtyFilter.addEventListener('change', filterDoctors);
    document.addEventListener('relief:location-changed', function() {
        if (doctors.length) filterDoctors();
    });

    const loader = DS.createLoader({
        container: doctorsList,
        statusEl,
        kind: 'doctors',
        source: DS.sourceFor('doctors', () => SAMPLE_DOCTORS, window),
        isRecord: d => Boolean(d && typeof d.name === 'string' && d.name.trim() && typeof d.specialty === 'string'),
        onReady: items => {
            doctors = items;
            fillSpecialties();
            SORT.syncSelect(sortSelect, doctors, SORT_CHOICES);
            sortSelect.setAttribute('aria-describedby', 'directory-status');
            filterDoctors();
        }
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
