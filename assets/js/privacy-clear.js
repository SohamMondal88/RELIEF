/**
 * Relief - "Clear local data on this device" control on the dashboard (Issue #81).
 * Wires the button, the confirmation step and the result message. The clearing
 * itself (and the exact list of what it removes) lives in privacy-data.js.
 * It never contacts a server and never deletes an account.
 */
document.addEventListener('DOMContentLoaded', () => {
    const P = window.ReliefPrivacy;
    const openBtn = document.getElementById('privacy-clear');
    if (!P || !openBtn || typeof P.clearLocalData !== 'function') return;

    const confirmBox = document.getElementById('privacy-clear-confirm');
    const confirmTitle = document.getElementById('privacy-clear-confirm-title');
    const confirmList = document.getElementById('privacy-clear-confirm-list');
    const yesBtn = document.getElementById('privacy-clear-yes');
    const cancelBtn = document.getElementById('privacy-clear-cancel');
    const status = document.getElementById('privacy-clear-status');
    const cachesBox = document.getElementById('privacy-clear-caches');

    function showStatus(tone, headline, lines) {
        status.className = 'privacy-status' + (tone ? ' privacy-status--' + tone : '');
        status.textContent = '';
        const h = document.createElement('p');
        const strong = document.createElement('strong');
        strong.textContent = headline;
        h.appendChild(strong);
        status.appendChild(h);
        (lines || []).forEach((line) => {
            const p = document.createElement('p');
            p.textContent = line;
            status.appendChild(p);
        });
        status.hidden = false;
    }

    async function refreshList() {
        const found = await P.describeBrowserData({});
        const labels = found.local.concat(found.session).map((row) => row.label);
        if (cachesBox.checked && found.caches.length) labels.push('Saved offline copies');
        confirmList.textContent = labels.length
            ? 'This will remove: ' + labels.join(', ') + '.'
            : 'No RELIEF data is stored in this browser right now.';
    }

    function openConfirm() {
        status.hidden = true;
        confirmBox.hidden = false;
        openBtn.setAttribute('aria-expanded', 'true');
        confirmTitle.focus();
        refreshList();
    }

    function closeConfirm() {
        confirmBox.hidden = true;
        openBtn.setAttribute('aria-expanded', 'false');
    }

    // Signing out is local: it ends this browser's session with the sign-in service and
    // deletes nothing there. A slow or failing service must not block the clearing.
    async function signOutQuietly() {
        try {
            const api = typeof ReliefAPI !== 'undefined' ? ReliefAPI : null;
            if (api && typeof api.logout === 'function') {
                await Promise.race([api.logout(), new Promise((resolve) => setTimeout(resolve, 3000))]);
            }
            if (window.ReliefSessionGuard && window.ReliefSessionGuard.signOutEverywhere) {
                window.ReliefSessionGuard.signOutEverywhere();
            }
        } catch (e) {
            // the local session keys are removed below anyway
        }
    }

    async function run() {
        yesBtn.disabled = true;
        cancelBtn.disabled = true;
        showStatus('', 'Clearing...', ['Please wait. Do not close this page.']);
        closeConfirm();

        await signOutQuietly();
        let result;
        try {
            result = await P.clearLocalData({ includeCaches: cachesBox.checked });
        } catch (e) {
            result = {
                status: 'failed',
                local: { state: 'unavailable', found: [], removed: [], failed: [], remaining: [] },
                session: { state: 'unavailable', found: [], removed: [], failed: [], remaining: [] },
                caches: { state: 'skipped', found: [], removed: [], failed: [] },
                server: { state: 'not-contacted', message: 'RELIEF did not contact any server and did not delete any account.' }
            };
        }

        yesBtn.disabled = false;
        cancelBtn.disabled = false;

        // Lets the dashboard drop what it holds in memory so it does not save it again.
        document.dispatchEvent(new CustomEvent('relief:data-deleted', { detail: result }));
        if (typeof updateAuthUI === 'function') updateAuthUI(null);

        const text = P.describeClearResult(result);
        showStatus(text.tone, text.headline, text.lines);
        status.focus();
    }

    openBtn.addEventListener('click', openConfirm);
    cachesBox.addEventListener('change', () => { if (!confirmBox.hidden) refreshList(); });
    yesBtn.addEventListener('click', run);
    cancelBtn.addEventListener('click', () => {
        closeConfirm();
        showStatus('', 'Cancelled. Nothing was cleared.', []);
        openBtn.focus();
    });
    confirmBox.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !yesBtn.disabled) cancelBtn.click();
    });
});
