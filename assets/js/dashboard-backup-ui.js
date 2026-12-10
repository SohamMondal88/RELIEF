/**
 * Relief - "Back up or restore your dashboard data" section (Issue #82).
 * Wires the download button, the file chooser, the preview and the result message.
 * The checks and the writing live in dashboard-backup.js. Nothing is uploaded: the file is
 * created and read in this browser only.
 */
document.addEventListener('DOMContentLoaded', () => {
    const B = window.ReliefDashboardBackup;
    const exportBtn = document.getElementById('backup-export');
    const fileInput = document.getElementById('backup-file');
    if (!B || !exportBtn || !fileInput) return;

    const preview = document.getElementById('backup-preview');
    const previewTitle = document.getElementById('backup-preview-title');
    const previewLines = document.getElementById('backup-preview-lines');
    const yesBtn = document.getElementById('backup-import-yes');
    const cancelBtn = document.getElementById('backup-import-cancel');
    const status = document.getElementById('backup-status');

    // The checked backup waits here until the user confirms. Nothing is written before that.
    let pending = null;

    function showStatus(tone, headline, lines) {
        status.className = 'backup-status' + (tone ? ' backup-status--' + tone : '');
        status.textContent = '';
        const h = document.createElement('p');
        const strong = document.createElement('strong');
        strong.textContent = headline;
        h.appendChild(strong);
        status.appendChild(h);
        if (lines && lines.length) {
            const ul = document.createElement('ul');
            lines.forEach((line) => {
                const li = document.createElement('li');
                li.textContent = line;
                ul.appendChild(li);
            });
            status.appendChild(ul);
        }
        status.hidden = false;
    }

    function closePreview() {
        pending = null;
        preview.hidden = true;
    }

    function readFileText(file) {
        if (typeof file.text === 'function') return file.text();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsText(file);
        });
    }

    exportBtn.addEventListener('click', () => {
        try {
            const now = new Date();
            const text = B.serializeBackup(B.buildBackup(window.localStorage, now));
            const blob = new Blob([text], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = B.backupFileName(now);
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            showStatus('success', 'Backup file created.', [
                'It was saved by your browser as ' + B.backupFileName(now) + ', usually in your Downloads folder.',
                'It is a local copy of what you typed, not a verified medical record. Keep it private.'
            ]);
        } catch (e) {
            showStatus('error', 'Could not create the backup file.', ['Your browser blocked it. Your data on this page was not changed.']);
        }
    });

    fileInput.addEventListener('change', async () => {
        closePreview();
        status.hidden = true;
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;

        const meta = B.checkFileMeta(file);
        if (!meta.ok) {
            showStatus('error', 'That file cannot be used.', [meta.message]);
            fileInput.value = '';
            return;
        }
        let text;
        try {
            text = await readFileText(file);
        } catch (e) {
            showStatus('error', 'That file could not be read.', ['Nothing was changed.']);
            fileInput.value = '';
            return;
        }
        const parsed = B.parseBackup(text);
        fileInput.value = '';
        if (!parsed.ok) {
            showStatus('error', 'That file cannot be restored.', [parsed.message].concat(parsed.errors));
            return;
        }

        pending = parsed.backup;
        const info = B.describeImport(pending, window.localStorage);
        previewLines.textContent = '';
        info.lines.forEach((line) => {
            const li = document.createElement('li');
            li.textContent = line;
            previewLines.appendChild(li);
        });
        preview.hidden = false;
        previewTitle.focus();
    });

    yesBtn.addEventListener('click', () => {
        if (!pending) return;
        const backup = pending;
        closePreview();
        const result = B.applyImport(window.localStorage, backup, { now: new Date() });
        if (!result.ok) {
            showStatus('error', 'Nothing was restored.', [result.message]);
            status.focus();
            return;
        }
        document.dispatchEvent(new CustomEvent('relief:data-imported', { detail: { reminders: result.reminders, history: result.history } }));
        showStatus('success', 'Backup restored.', [
            result.reminders + ' reminder' + (result.reminders === 1 ? '' : 's') + ' and ' + result.history + ' timeline entr' + (result.history === 1 ? 'y' : 'ies') + ' now replace what was saved in this browser.',
            'Reminders only show while this page is open. Check them before you rely on them.'
        ]);
        status.focus();
    });

    cancelBtn.addEventListener('click', () => {
        closePreview();
        showStatus('', 'Cancelled. Nothing was changed.', []);
        fileInput.focus();
    });

    preview.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') cancelBtn.click();
    });
});
