
function reliefPrefersReducedMotion() {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
// Splash Screen

const RELIEF_SESSION_STORAGE_KEY = 'relief_auth_sessions';

function getDeviceType() {
    const userAgent = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) ? 'mobile' : 'desktop';
}

function loadSessions() {
    try {
        if (typeof localStorage === 'undefined') return [];
        return JSON.parse(localStorage.getItem(RELIEF_SESSION_STORAGE_KEY) || '[]');
    } catch (error) {
        console.error('Failed to parse stored sessions:', error && error.name);
        return [];
    }
}

function saveSessions(sessions) {
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem(RELIEF_SESSION_STORAGE_KEY, JSON.stringify(sessions));
    }
}

function absoluteSessionMs() {
    const guard = typeof window !== 'undefined' ? window.ReliefSessionGuard : undefined;
    return guard ? guard.resolveConfig(undefined, window.ReliefSessionConfig).absoluteTimeoutMs : 1000 * 60 * 60 * 24 * 7;
}

function getActiveSession() {
    const now = Date.now();
    // The policy (idle timeout, absolute lifetime, clock changes) lives in session-guard.js.
    const guard = typeof window !== 'undefined' ? window.ReliefSessionGuard : undefined;
    const validSessions = loadSessions().filter(session => (
        guard ? guard.evaluateSession(session, now).valid : session.expiresAt > now
    ));

    if (validSessions.length === 0) {
        return null;
    }

    const mobileSessions = validSessions.filter(session => session.deviceType === 'mobile');
    const prioritized = mobileSessions.length > 0 ? mobileSessions : validSessions;

    prioritized.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    return prioritized[0];
}

function touchActiveSession() {
    const activeSession = getActiveSession();
    if (!activeSession) return null;

    const sessions = loadSessions().map(session => {
        if (session.token === activeSession.token) {
            return { ...session, lastActiveAt: Date.now() };
        }

        return session;
    });

    saveSessions(sessions);
    return activeSession;
}

function clearSessions() {
    if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(RELIEF_SESSION_STORAGE_KEY);
    }
}

function ensureDashboardActions(user) {
    if (typeof document === 'undefined') return;
    const navLists = document.querySelectorAll('.navbar-right .nav-links');

    navLists.forEach(nav => {
        if (!nav.querySelector('.user-menu')) {
            const menuItem = document.createElement('li');
            menuItem.className = 'user-menu';
            menuItem.style.display = 'none';
            menuItem.innerHTML = `
                <a href="../pages/dashboard.html" class="btn-dashboard">Dashboard</a>
                <button type="button" class="btn-logout">Logout</button>
            `;
            nav.appendChild(menuItem);
        }

        const userMenu = nav.querySelector('.user-menu');
        const dashboardLink = userMenu?.querySelector('.btn-dashboard');
        if (dashboardLink) {
            dashboardLink.href = window.location.pathname.includes('/pages/') ? 'dashboard.html' : 'pages/dashboard.html';
        }
    });

    document.querySelectorAll('.btn-logout').forEach(btn => {
        btn.removeEventListener('click', handleLogout);
        btn.addEventListener('click', handleLogout);
    });
}

const ReliefSession = {
    createSession(user) {
        const now = Date.now();
        const session = {
            token: `relief_${Math.random().toString(36).slice(2)}_${now}`,
            user,
            deviceType: getDeviceType(),
            createdAt: now,
            lastActiveAt: now,
            expiresAt: now + absoluteSessionMs()
        };

        const sessions = loadSessions().filter(item => item.expiresAt > now).slice(-9);
        sessions.push(session);
        saveSessions(sessions);

        return session;
    },
    getCurrentSession() {
        return touchActiveSession();
    },
    clearSessions
};

if (typeof window !== 'undefined') {
    window.ReliefSession = ReliefSession;
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function() {
    // Only proceed if splash screen exists
    const splashScreen = document.querySelector('.splash-screen');
    const mainContent = document.querySelector('.main-content');

    if (splashScreen) {
        // Hide splash screen after 3 seconds
        setTimeout(function() {
            splashScreen.style.opacity = '0';

            if (mainContent) {
                mainContent.style.display = 'block';
            }

            // Remove splash screen from DOM after fade out
            setTimeout(function() {
                if (splashScreen.parentNode) {
                    splashScreen.parentNode.removeChild(splashScreen);
                }
            }, reliefPrefersReducedMotion() ? 0 : 500);
        }, reliefPrefersReducedMotion() ? 0 : 3000);
    } else if (mainContent) {
        mainContent.style.display = 'block';
    }

    // Mobile Menu & Navigation Accessibility
    initMobileNavigation();

    // Smooth scrolling for anchor links
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
            const targetId = this.getAttribute('href');
            if (targetId === '#') {
                e.preventDefault();
                return;
            }

            // A skip link has to move keyboard focus, not just the scroll position. Leave it to
            // the browser, which scrolls to the target and starts the next Tab from there
            // (every page marks its <main> with tabindex="-1" so focus lands on it).
            if (this.classList.contains('skip-link')) return;

            e.preventDefault();

            const targetElement = document.querySelector(targetId);
            if (targetElement) {
                window.scrollTo({
                    top: targetElement.offsetTop - 80,
                    behavior: reliefPrefersReducedMotion() ? 'instant' : 'smooth'
                });

                // Close mobile menu if open
                const openMenu = document.querySelector('.nav-links.active');
                const menuButton = document.querySelector('.hamburger');
                if (openMenu) {
                    openMenu.classList.remove('active');
                    if (menuButton) {
                        menuButton.classList.remove('active');
                        menuButton.setAttribute('aria-expanded', 'false');
                    }
                }
            }
        });
    });

    // Animation on scroll
    function animateOnScroll() {
        const elements = document.querySelectorAll('.feature-card, .section-title');

        elements.forEach(element => {
            const elementPosition = element.getBoundingClientRect().top;
            const screenPosition = window.innerHeight / 1.3;

            if (reliefPrefersReducedMotion() || elementPosition < screenPosition) {
                element.style.opacity = '1';
                element.style.transform = 'translateY(0)';
            }
        });
    }

    // Set initial state for animated elements
    const animatedElements = document.querySelectorAll('.feature-card, .section-title');
    if (animatedElements.length > 0) {
        animatedElements.forEach(element => {
            element.style.opacity = reliefPrefersReducedMotion() ? '1' : '0';
            element.style.transform = reliefPrefersReducedMotion() ? 'none' : 'translateY(20px)';
            element.style.transition = reliefPrefersReducedMotion() ? 'none' : 'opacity 0.5s ease, transform 0.5s ease';
        });

        // Run on load and scroll
        window.addEventListener('load', animateOnScroll);
        if (typeof window.matchMedia === 'function') {
            window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', animateOnScroll);
        }
        window.addEventListener('scroll', animateOnScroll);
    }

    checkAuthStatus();
    initializeBackToTopButton();
});
}

function initMobileNavigation(doc = (typeof document !== 'undefined' ? document : null)) {
    if (!doc) return false;
    const hamburger = doc.querySelector ? doc.querySelector('.hamburger') : null;
    const navLinksList = doc.querySelectorAll ? doc.querySelectorAll('.nav-links') : [];

    if (!hamburger || (hamburger.dataset && hamburger.dataset.navInitialized === 'true')) {
        return false;
    }

    if (hamburger.dataset) {
        hamburger.dataset.navInitialized = 'true';
    }

    // Connect aria-controls to a valid target element
    const targetNav = (doc.getElementById && doc.getElementById('main-nav-links')) || (doc.querySelector && doc.querySelector('.nav-links'));
    if (targetNav) {
        if (!targetNav.id) {
            targetNav.id = 'main-nav-links';
        }
        // The menu can be several lists (links, then Emergency/Login/Sign Up). Control all of those that have an id.
        const controlled = [];
        navLinksList.forEach(nav => { if (nav && nav.id && controlled.indexOf(nav.id) === -1) controlled.push(nav.id); });
        hamburger.setAttribute('aria-controls', (controlled.length ? controlled : [targetNav.id]).join(' '));
    }

    // While the menu is closed on a phone it is parked off-screen. Mark it inert so Tab does not walk
    // through links nobody can see. A no-op where there is no window (tests) or no matchMedia.
    const mobileQuery = (typeof window !== 'undefined' && typeof window.matchMedia === 'function')
        ? window.matchMedia('(max-width: 992px)') : null;
    const syncMenuFocusability = function() {
        const open = hamburger.classList.contains('active');
        const hide = !!(mobileQuery && mobileQuery.matches) && !open;
        navLinksList.forEach(nav => {
            if (!nav || typeof nav.setAttribute !== 'function') return;
            if (hide) nav.setAttribute('inert', '');
            else if (typeof nav.removeAttribute === 'function') nav.removeAttribute('inert');
        });
    };
    if (mobileQuery) {
        if (typeof mobileQuery.addEventListener === 'function') mobileQuery.addEventListener('change', syncMenuFocusability);
        else if (typeof mobileQuery.addListener === 'function') mobileQuery.addListener(syncMenuFocusability);
    }
    syncMenuFocusability();

    const closeMobileMenu = function() {
        hamburger.classList.remove('active');
        hamburger.setAttribute('aria-expanded', 'false');
        navLinksList.forEach(nav => nav.classList && nav.classList.remove('active'));
        syncMenuFocusability();
    };

    const toggleMobileMenu = function() {
        const isCurrentlyExpanded = hamburger.getAttribute('aria-expanded') === 'true';
        const willExpand = !isCurrentlyExpanded;

        hamburger.classList.toggle('active', willExpand);
        hamburger.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
        navLinksList.forEach(nav => nav.classList && nav.classList.toggle('active', willExpand));
        syncMenuFocusability();
        return willExpand;
    };

    hamburger.addEventListener('click', function(e) {
        if (e && e.stopPropagation) e.stopPropagation();
        const opened = toggleMobileMenu();
        // Opened from the keyboard (Enter or Space reports detail 0): the menu is before the button in
        // the page, so move focus into it instead of leaving the user to Shift+Tab back.
        if (opened && e && e.detail === 0 && navLinksList.length && typeof navLinksList[0].querySelector === 'function') {
            const first = navLinksList[0].querySelector('a[href]');
            if (first && typeof first.focus === 'function') first.focus();
        }
    });

    // Tabbing out of the open menu (past its last link) closes it instead of leaving it covering the page.
    doc.addEventListener('focusin', function(e) {
        if (!hamburger.classList.contains('active') || !e || !e.target) return;
        const target = e.target;
        if (hamburger.contains && hamburger.contains(target)) return;
        let insideNav = false;
        navLinksList.forEach(nav => { if (nav.contains && nav.contains(target)) insideNav = true; });
        if (!insideNav) closeMobileMenu();
    });

    // Close mobile menu on Escape key press and restore focus to hamburger
    doc.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && hamburger.classList.contains('active')) {
            closeMobileMenu();
            if (typeof hamburger.focus === 'function') {
                hamburger.focus();
            }
        }
    });

    // Close mobile menu when clicking outside
    doc.addEventListener('click', function(e) {
        if (hamburger.classList.contains('active') && hamburger.contains && !hamburger.contains(e.target)) {
            let insideNav = false;
            navLinksList.forEach(nav => {
                if (nav.contains && nav.contains(e.target)) insideNav = true;
            });
            if (!insideNav) {
                closeMobileMenu();
            }
        }
    });

    // Close mobile menu when a navigation anchor is clicked
    if (doc.querySelectorAll) {
        doc.querySelectorAll('.nav-links a').forEach(link => {
            link.addEventListener('click', function() {
                if (typeof window !== 'undefined' && window.innerWidth <= 992) {
                    closeMobileMenu();
                }
            });
        });

        // Mobile dropdown functionality
        const dropdownToggles = doc.querySelectorAll('.dropdown-toggle');
        dropdownToggles.forEach(toggle => {
            toggle.addEventListener('click', function(e) {
                if (typeof window !== 'undefined' && window.innerWidth <= 992) {
                    if (e && e.preventDefault) e.preventDefault();
                    const dropdown = this.closest ? this.closest('.dropdown') : null;
                    if (dropdown) {
                        const isExpanded = dropdown.classList.toggle('active');
                        this.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
                    }
                }
            });
        });
    }

    return true;
}

function initializeBackToTopButton() {
    if (document.querySelector('.back-to-top-btn')) {
        return;
    }

    const backToTopButton = document.createElement('button');
    backToTopButton.type = 'button';
    backToTopButton.className = 'back-to-top-btn';
    backToTopButton.setAttribute('aria-label', 'Back to top');
    backToTopButton.innerHTML = '<i class="fas fa-arrow-up" aria-hidden="true"></i>';
    document.body.appendChild(backToTopButton);

    if (!document.getElementById('back-to-top-styles')) {
        const styles = document.createElement('style');
        styles.id = 'back-to-top-styles';
        styles.textContent = `
            .back-to-top-btn {
                position: fixed;
                right: 1.5rem;
                /* The Emergency SOS button (app-enhancements.js) sits at the bottom right with a higher z-index and
                   covered this one completely, so it could not be clicked. Keep it above that button. */
                bottom: 5.5rem;
                z-index: 1000;
                width: 3rem;
                height: 3rem;
                border: none;
                border-radius: 50%;
                background: linear-gradient(135deg, #3498db, #1d6fa5);
                color: #fff;
                font-size: 1rem;
                cursor: pointer;
                box-shadow: 0 8px 18px rgba(0, 0, 0, 0.2);
                opacity: 0;
                visibility: hidden;
                transform: translateY(10px);
                transition: opacity 0.25s ease, transform 0.25s ease, visibility 0.25s ease;
            }

            .back-to-top-btn.is-visible {
                opacity: 1;
                visibility: visible;
                transform: translateY(0);
            }

            .back-to-top-btn:hover,
            .back-to-top-btn:focus-visible {
                background: linear-gradient(135deg, #2f89c5, #175f90);
                transform: translateY(-2px);
                outline: none;
            }
        `;
        document.head.appendChild(styles);
    }

    const toggleVisibility = () => {
        if (window.scrollY > 300) {
            backToTopButton.classList.add('is-visible');
        } else {
            backToTopButton.classList.remove('is-visible');
        }
    };

    window.addEventListener('scroll', toggleVisibility, { passive: true });
    toggleVisibility();

    backToTopButton.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: reliefPrefersReducedMotion() ? 'instant' : 'smooth' });
    });
}

// Check authentication status and update UI
function checkAuthStatus() {
    const activeSession = window.ReliefSession?.getCurrentSession?.();

    if (activeSession?.user) {
        updateAuthUI(activeSession.user);

        const isAuthPage = /\/(login|signup)\.html$/.test(window.location.pathname);
        if (isAuthPage) {
            window.location.href = 'dashboard.html';
        }

        return;
    }

    if (typeof ReliefAPI === 'undefined') {
        updateAuthUI(null);
        return;
    }

    ReliefAPI.getCurrentUser().then(user => {
        if (user) {
            window.ReliefSession?.createSession?.(user);
        }
        updateAuthUI(user);
    }).catch(error => {
        console.error('Error checking auth status:', error && error.name);
        updateAuthUI(null);
    });
}

// Update UI based on authentication status
function updateAuthUI(user) {
    const loginButtons = document.querySelectorAll('.btn-login');
    const signupButtons = document.querySelectorAll('.btn-signup');

    ensureDashboardActions(user);

    const userMenuItems = document.querySelectorAll('.user-menu');

    if (user) {
        loginButtons.forEach(btn => btn.style.display = 'none');
        signupButtons.forEach(btn => btn.style.display = 'none');
        userMenuItems.forEach(item => {
            item.style.display = 'flex';
            item.style.gap = '0.5rem';
        });
    } else {
        loginButtons.forEach(btn => btn.style.display = 'block');
        signupButtons.forEach(btn => btn.style.display = 'block');
        userMenuItems.forEach(item => {
            item.style.display = 'none';
        });
    }
}

// Form Validation for Login/Signup
function validateForm(formId) {
    const form = document.getElementById(formId);
    if (!form) return;

    form.addEventListener('submit', function(e) {
        e.preventDefault();
        let isValid = true;

        // Validate email
        const email = form.querySelector('input[type="email"]');
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)) {
            isValid = false;
            if (email.nextElementSibling) {
                email.nextElementSibling.textContent = 'Please enter a valid email address';
            }
        } else if (email && email.nextElementSibling) {
            email.nextElementSibling.textContent = '';
        }

        // Validate password (for login/signup)
        const password = form.querySelector('input[type="password"]');
        if (password && password.value.length < 6) {
            isValid = false;
            if (password.nextElementSibling) {
                password.nextElementSibling.textContent = 'Password must be at least 6 characters';
            }
        } else if (password && password.nextElementSibling) {
            password.nextElementSibling.textContent = '';
        }

        // Validate password confirmation (for signup)
        const confirmPassword = form.querySelector('input[name="confirm-password"]');
        if (confirmPassword && confirmPassword.value !== password?.value) {
            isValid = false;
            if (confirmPassword.nextElementSibling) {
                confirmPassword.nextElementSibling.textContent = 'Passwords do not match';
            }
        } else if (confirmPassword && confirmPassword.nextElementSibling) {
            confirmPassword.nextElementSibling.textContent = '';
        }

        // If form is valid, submit it
        if (isValid && typeof ReliefAPI !== 'undefined') {
            if (formId === 'login-form') {
                handleLogin(email.value, password.value);
            } else if (formId === 'signup-form') {
                const nameInput = form.querySelector('input[name="name"]');
                const name = nameInput ? nameInput.value : '';
                handleSignup(name, email.value, password.value);
            }
        }
    });
}

// Handle login
function handleLogin(email, password) {
    if (typeof ReliefAPI === 'undefined') return;

    ReliefAPI.login(email, password)
        .then(user => {
            window.ReliefSession?.createSession?.(user);
            updateAuthUI(user);
            window.location.href = 'dashboard.html';
        })
        .catch(error => {
            alert(error.message || 'Login failed');
        });
}

// Handle signup
function handleSignup(name, email, password) {
    if (typeof ReliefAPI === 'undefined') return;

    const userData = {
        name,
        email,
        password,
        joined: new Date().toISOString()
    };

    ReliefAPI.signup(userData)
        .then(user => {
            window.ReliefSession?.createSession?.(user);
            updateAuthUI(user);
            window.location.href = 'dashboard.html';
        })
        .catch(error => {
            alert(error.message || 'Signup failed');
        });
}

// Handle logout
function handleLogout() {
    const finalizeLogout = () => {
        // Tell the other open tabs first, so they stop showing protected content.
        window.ReliefSessionGuard?.signOutEverywhere?.();
        window.ReliefSession?.clearSessions?.();
        updateAuthUI(null);
        window.location.href = window.location.pathname.includes('/pages/') ? '../index.html' : 'index.html';
    };

    if (typeof ReliefAPI === 'undefined') {
        finalizeLogout();
        return;
    }

    ReliefAPI.logout()
        .then(finalizeLogout)
        .catch(error => {
            console.error('Logout failed:', error && error.name);
            finalizeLogout();
        });
}

// Initialize form validation when pages load
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function() {
        validateForm('login-form');
        validateForm('signup-form');
        validateForm('symptoms-form');

        // Add logout event listeners
        document.querySelectorAll('.btn-logout').forEach(btn => {
            btn.addEventListener('click', handleLogout);
        });
    });
}

// Geolocation function
function getLocation() {
    if (typeof window !== 'undefined' && window.ReliefLocation) {
        // Shared helper: timeout, retry, readable error reasons and expiring storage
        return window.ReliefLocation.getPositionWithRetry({ retries: 1, timeout: 10000 }).then(pos => {
            window.ReliefLocation.saveLocation(pos);
            return { lat: pos.lat, lng: pos.lng };
        });
    }
    return new Promise((resolve, reject) => {
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                position => {
                    const lat = position.coords.latitude;
                    const lng = position.coords.longitude;
                    const valid = [lat, lng].every(Number.isFinite) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
                    if (!valid) {
                        reject(new Error('Invalid coordinates'));
                        return;
                    }
                    localStorage.setItem('userLocation', JSON.stringify({ lat, lng }));
                    resolve({ lat, lng });
                },
                error => {
                    console.error('Error getting location:', error && error.code);
                    reject(error);
                }
            );
        } else {
            console.error('Geolocation is not supported by this browser.');
            reject(new Error('Geolocation not supported'));
        }
    });
}

// Initialize geolocation on pages that need it
function initLocationServices() {
    if (document.querySelector('.location-based-services')) {
        getLocation().catch(() => {
            // Fallback to default location or prompt user
        });
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', initLocationServices);

    document.addEventListener('DOMContentLoaded', function() {
        // Secondary safety check: ensure hamburger exists before accessing
        const hamburger = document.querySelector('.hamburger');
        if (!hamburger || hamburger.dataset.navInitialized === 'true') {
            return;
        }

        const navLinks = document.querySelector('.nav-links');
        if (navLinks) {
            hamburger.addEventListener('click', function() {
                const isExpanded = this.getAttribute('aria-expanded') === 'true';
                this.setAttribute('aria-expanded', isExpanded ? 'false' : 'true');
                this.classList.toggle('active');
                navLinks.classList.toggle('active');
            });
        }
    });
}

// Offline support: register the service worker and show an offline banner
const RELIEF_LAST_SYNC_KEY = 'relief_last_online_sync';
const RELIEF_SW_URL = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src)
    ? new URL('../../sw.js', document.currentScript.src).href
    : null;

function formatReliefSyncTime(timestamp) {
    const date = new Date(Number(timestamp));
    return Number.isNaN(date.getTime()) ? 'unknown' : date.toLocaleString();
}

function updateOfflineBanner() {
    let banner = document.getElementById('relief-offline-banner');
    if (navigator.onLine) {
        if (banner) banner.remove();
        return;
    }
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'relief-offline-banner';
        banner.setAttribute('role', 'status');
        banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:10000;background:#7a4a00;color:#fff;padding:8px 12px;text-align:center;font:600 14px sans-serif';
        document.body.appendChild(banner);
    }
    let lastSync = null;
    try {
        lastSync = localStorage.getItem(RELIEF_LAST_SYNC_KEY);
    } catch (error) {
        lastSync = null;
    }
    banner.textContent = 'You are offline. This is a saved copy' +
        (lastSync ? ' (last updated ' + formatReliefSyncTime(lastSync) + ')' : '') +
        '. It may be out of date. In an emergency, call your local emergency number.';
}

function initOfflineSupport() {
    if (navigator.onLine) {
        try {
            localStorage.setItem(RELIEF_LAST_SYNC_KEY, String(Date.now()));
        } catch (error) {
            // storage can be blocked, the banner just won't show a time
        }
    }
    updateOfflineBanner();
    window.addEventListener('online', updateOfflineBanner);
    window.addEventListener('offline', updateOfflineBanner);

    if (RELIEF_SW_URL && 'serviceWorker' in navigator &&
        (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register(RELIEF_SW_URL).catch((error) => {
            console.error('Service worker registration failed:', error && error.name);
        });
    }
}

if (typeof document !== 'undefined' && typeof navigator !== 'undefined') {
    document.addEventListener('DOMContentLoaded', initOfflineSupport);
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        initMobileNavigation,
        getDeviceType,
        ReliefSession
    };
}
