// Contact Form Validation
// Longest accepted text. Longer input is refused with a message, never cut off silently.
const CONTACT_LIMITS = { name: 100, email: 254, message: 2000 };

const contactForm = document.getElementById('contactForm');
const contactGuard = contactForm && window.ReliefFormGuard
    ? window.ReliefFormGuard.createGuard('contact', { maxAttempts: 3, windowMs: 60 * 1000, minFillMs: 1500 })
    : null;

// Shared error display (form-errors.js): inline message tied to the field with aria-describedby, aria-invalid,
// an error summary, and focus. The summary also lists what to fix when more than one field is wrong.
const CONTACT_ERROR_FIELDS = {
    name: { focusId: 'name', errorId: 'name-error' },
    email: { focusId: 'email', errorId: 'email-error' },
    message: { focusId: 'message', errorId: 'message-error' },
    consent: { focusId: 'consent', errorId: 'consent-error' }
};
const CONTACT_ERROR_OPTIONS = {
    fields: CONTACT_ERROR_FIELDS,
    order: ['name', 'email', 'message', 'consent'],
    summaryId: 'contact-error-summary',
    title: 'Please fix the following'
};

if (contactForm) {
    window.ReliefFormGuard?.attachHoneypot(contactForm);

    contactForm.addEventListener('submit', function(e) {
        e.preventDefault();

        // Reset previous error states (the text the person typed is left alone)
        resetErrors();

        // Validate form. Several problems: focus goes to the summary. One problem: straight to its field.
        const errors = collectContactErrors();
        if (Object.keys(errors).length > 0) {
            showContactErrors(errors);
        } else {
            submitContactForm();
        }
    });

    // Real-time validation for fields
    const nameInput = document.getElementById('name');
    const emailInput = document.getElementById('email');
    const messageInput = document.getElementById('message');
    const consentCheckbox = document.getElementById('consent');

    nameInput.addEventListener('blur', validateName);
    emailInput.addEventListener('blur', validateEmail);
    messageInput.addEventListener('blur', validateMessage);
    consentCheckbox.addEventListener('change', validateConsent);

    // After a field was flagged, fixing it clears its message (and its line in the summary) as the person types.
    if (window.ReliefFormErrors) {
        window.ReliefFormErrors.bindSummaryLinks(document, CONTACT_ERROR_OPTIONS.summaryId);
        window.ReliefFormErrors.bindLiveCorrection(document, Object.assign({ validate: collectContactErrors }, CONTACT_ERROR_OPTIONS));
    }
}

// The rules. Each returns the message for a wrong value, or '' when the value is fine.
const CONTACT_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function nameProblem(value) {
    const name = String(value).trim();
    if (name === '') return 'Please enter your name';
    if (name.length < 2) return 'Name must be at least 2 characters';
    if (name.length > CONTACT_LIMITS.name) return 'Name must be ' + CONTACT_LIMITS.name + ' characters or fewer';
    return '';
}

function emailProblem(value) {
    const email = String(value).trim();
    if (email === '') return 'Please enter your email';
    if (email.length > CONTACT_LIMITS.email) return 'Email address must be ' + CONTACT_LIMITS.email + ' characters or fewer';
    if (!CONTACT_EMAIL_PATTERN.test(email)) return 'Please enter a valid email address';
    return '';
}

function messageProblem(value) {
    const message = String(value).trim();
    if (message === '') return 'Please enter your message';
    if (message.length < 10) return 'Message must be at least 10 characters';
    if (message.length > CONTACT_LIMITS.message) return 'Message must be ' + CONTACT_LIMITS.message + ' characters or fewer (now ' + message.length + ')';
    return '';
}

function consentProblem(checked) {
    return checked ? '' : 'You must agree to the privacy policy';
}

// The message for each wrong field, from the current values. Nothing is shown or changed.
function collectContactErrors() {
    const found = {};
    const problems = {
        name: nameProblem(document.getElementById('name').value),
        email: emailProblem(document.getElementById('email').value),
        message: messageProblem(document.getElementById('message').value),
        consent: consentProblem(document.getElementById('consent').checked)
    };
    Object.keys(problems).forEach(function(key) {
        if (problems[key]) found[key] = problems[key];
    });
    return found;
}

function showContactErrors(errors) {
    if (window.ReliefFormErrors) {
        window.ReliefFormErrors.applyErrors(document, errors, CONTACT_ERROR_OPTIONS);
    }
}

// Per-field checks (on blur and change): show or clear that one field's message and return true when it is fine.
function validateName() {
    const nameInput = document.getElementById('name');
    return checkField('name', nameInput, nameInput.nextElementSibling, nameProblem(nameInput.value));
}

function validateEmail() {
    const emailInput = document.getElementById('email');
    return checkField('email', emailInput, emailInput.nextElementSibling, emailProblem(emailInput.value));
}

function validateMessage() {
    const messageInput = document.getElementById('message');
    return checkField('message', messageInput, messageInput.nextElementSibling, messageProblem(messageInput.value));
}

function validateConsent() {
    const consentCheckbox = document.getElementById('consent');
    return checkField('consent', consentCheckbox, consentCheckbox.nextElementSibling.nextElementSibling, consentProblem(consentCheckbox.checked));
}

function checkField(key, input, errorElement, problem) {
    if (problem) {
        showError(key, input, errorElement, problem);
        return false;
    }
    clearError(key, input, errorElement);
    return true;
}

function showError(key, input, errorElement, message) {
    input.style.borderColor = 'var(--danger-color)';
    errorElement.textContent = message;
    // aria-invalid + aria-describedby when the shared helper is on the page (it is, in the browser).
    if (window.ReliefFormErrors) window.ReliefFormErrors.showFieldError(document, key, message, CONTACT_ERROR_OPTIONS);
}

function clearError(key, input, errorElement) {
    input.style.borderColor = '#ddd';
    errorElement.textContent = '';
    if (window.ReliefFormErrors) window.ReliefFormErrors.clearFieldError(document, key, CONTACT_ERROR_OPTIONS);
}

function resetErrors() {
    if (window.ReliefFormErrors) window.ReliefFormErrors.clearErrors(document, CONTACT_ERROR_OPTIONS);
    const errorMessages = document.querySelectorAll('.error-message');
    errorMessages.forEach(el => el.textContent = '');

    const inputs = document.querySelectorAll('.form-group input, .form-group textarea, .form-group select');
    inputs.forEach(input => input.style.borderColor = '#ddd');
}

function readContactFields() {
    return {
        name: contactForm.elements['name'].value,
        email: contactForm.elements['email'].value,
        subject: contactForm.elements['subject'].value,
        message: contactForm.elements['message'].value,
        consent: contactForm.elements['consent'].checked
    };
}

async function submitContactForm() {
    clearSendFailure();

    // The guard (rate limit, double submit, honeypot) still decides whether an attempt may go out.
    // sendContactMessage() throws when the message did not really arrive, which the guard reports as "failed".
    const outcome = contactGuard
        ? await contactGuard.run(() => sendContactMessage(), { honeypot: contactForm.elements['website']?.value })
        : await sendContactMessage().then(() => ({ ok: true }), (error) => ({ ok: false, reason: 'failed', error: error, message: error.message }));

    if (outcome.ok) return;

    // A blocked or failed attempt keeps the user's text and explains how to recover.
    const failedToSend = outcome.reason === 'failed' && outcome.error && outcome.error.kind;
    if (failedToSend) showSendFailure(outcome.error.message);
    // The guard message (for example "Too many attempts") is shown when it is the reason, or on top of a failure.
    const guardText = !failedToSend || outcome.retryAfterMs > 0 ? outcome.message : '';
    if (contactGuard) window.ReliefFormGuard.showGuardMessage(contactForm, guardText);
    // When only the guard spoke (too many attempts), move focus to its message as well.
    const guardBox = guardText && !failedToSend ? contactForm.querySelector('.form-guard-message') : null;
    if (guardBox) {
        guardBox.setAttribute('tabindex', '-1');
        guardBox.focus();
    }
}

// Sends the message through ReliefAPI. Shows the thank-you text only after the backend confirmed it.
async function sendContactMessage() {
    const submitButton = contactForm.querySelector('button[type="submit"]');
    const originalText = submitButton.textContent;

    submitButton.disabled = true;
    submitButton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...';

    try {
        await window.ReliefContactSend.send(window.ReliefAPI, readContactFields());
    } catch (error) {
        submitButton.disabled = false;
        submitButton.textContent = originalText;
        throw error;
    }

    const successMessage = document.createElement('div');
    successMessage.className = 'form-success';
    successMessage.setAttribute('role', 'status');
    successMessage.innerHTML = `
        <div class="success-content">
            <i class="fas fa-check-circle"></i>
            <h3>Message sent</h3>
            <p>Thank you. Your message was delivered to the RELIEF team.</p>
        </div>
    `;
    contactForm.replaceWith(successMessage);
}

// The contact details already on this page, so the fallback never invents an address.
function contactDetail(selector) {
    const link = document.querySelector(selector);
    if (!link) return null;
    return { value: link.getAttribute('href').replace(/^(mailto|tel):/, ''), text: link.textContent.trim() };
}

function clearSendFailure() {
    const box = contactForm.querySelector('.contact-send-failure');
    if (box) box.remove();
}

function showSendFailure(message) {
    clearSendFailure();
    const email = contactDetail('a.contact-link[href^="mailto:"]');
    const phone = contactDetail('a.contact-link[href^="tel:"]');

    const box = document.createElement('div');
    box.className = 'contact-send-failure';
    box.setAttribute('role', 'alert');

    const text = document.createElement('p');
    text.textContent = message + ' What you typed is still in the form.';
    box.appendChild(text);

    if (email || phone) {
        const options = document.createElement('p');
        options.append('You can reach the team another way: ');
        if (email) {
            const mail = document.createElement('a');
            mail.href = window.ReliefContactSend.mailtoHref(email.value, readContactFields());
            mail.textContent = 'open an email with your message to ' + email.text;
            options.appendChild(mail);
        }
        if (email && phone) options.append(' or call ');
        else if (phone) options.append('call ');
        if (phone) {
            const call = document.createElement('a');
            call.href = 'tel:' + phone.value;
            call.textContent = phone.text;
            options.appendChild(call);
        }
        options.append('.');
        box.appendChild(options);
    }

    const emergency = document.createElement('p');
    emergency.textContent = 'This form is not for emergencies. In an emergency, call your local emergency number.';
    box.appendChild(emergency);

    const submit = contactForm.querySelector('button[type="submit"]');
    submit.parentNode.insertBefore(box, submit);
    // Announced (role="alert") and focused, so a keyboard user is taken to the explanation and the way out.
    box.setAttribute('tabindex', '-1');
    box.scrollIntoView({ block: 'nearest' });
    box.focus();
}

// FAQ Accordion Functionality
const faqItems = document.querySelectorAll('.faq-item');
if (faqItems) {
    faqItems.forEach(item => {
        const question = item.querySelector('.faq-question');

        question.addEventListener('click', () => {
            // Close all other items
            faqItems.forEach(otherItem => {
                if (otherItem !== item && otherItem.classList.contains('active')) {
                    otherItem.classList.remove('active');
                }
            });

            // Toggle current item
            item.classList.toggle('active');
        });
    });

    // Open first FAQ item by default
    if (faqItems.length > 0) {
        faqItems[0].classList.add('active');
    }
}

// Initialize Google Map
function initMap() {
    // This function would be called by the Google Maps API
    // In this example, we're using an embedded iframe instead
    // For actual implementation, you would use the Google Maps JavaScript API
}

// Load Google Maps API (commented out - uncomment and add your API key for real implementation)
/*
function loadGoogleMaps() {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=YOUR_API_KEY&callback=initMap`;
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
}

window.addEventListener('load', loadGoogleMaps);
*/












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
