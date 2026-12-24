'use strict';
const find = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const root = document.body.dataset.root;
const search = find('#search');

all('[data-dialog]').forEach((button) =>
    button.addEventListener('click', () => {
        const dialog = document.getElementById(button.dataset.dialog);
        dialog.showModal();
    }),
);
all('.dismiss').forEach((button) => (button.onclick = () => button.closest('dialog').close()));
all('dialog').forEach((dialog) =>
    dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (
            event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom
        )
            dialog.close();
    }),
);

const csrfToken = document.body.dataset.csrf || '';

async function prefsApi(payload) {
    try {
        const response = await fetch(root + 'app/preferences.php', {
            method: payload ? 'POST' : 'GET',
            headers: payload
                ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }
                : {},
            body: payload ? JSON.stringify(payload) : undefined,
            cache: 'no-store',
        });
        if (!response.ok) return null;
        return await response.json();
    } catch {
        return null;
    }
}

find('#playlist').addEventListener('change', () => {
    const input = find('#playlistUrl');
    const url = new URL(input.defaultValue);
    const scope = find('#playlistScope').value;
    if (scope === 'catchup' || scope === '1') url.searchParams.set('catchup', '1');
    if (scope === 'favorites') url.searchParams.set('favorites', '1');
    if (find('#playlistGroup').value) url.searchParams.set('group', 'lang');
    if (find('#playlistEpg')?.value === 'local') url.searchParams.set('epg', 'local');
    input.value = url.href;
    find('#playlist a[download]').href = url.href;
    const epgLink = find('#epgLink');
    if (epgLink) {
        const epg = new URL(epgLink.getAttribute('href'), location.href);
        epg.search = '';
        if (scope === 'catchup') epg.searchParams.set('catchup', '1');
        if (scope === 'favorites') epg.searchParams.set('favorites', '1');
        epgLink.href = epg.href;
    }
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register(root + 'sw.js', { scope: root }).catch(() => {});
    });
}

find('#copy').onclick = async (event) => {
    const button = event.currentTarget;
    const input = find('#playlistUrl');
    input.select();
    try {
        await navigator.clipboard.writeText(input.value);
        button.textContent = 'Copied';
    } catch {
        button.textContent = document.execCommand('copy') ? 'Copied' : 'Select and copy';
    }
    setTimeout(() => (button.textContent = 'Copy URL'), 2500);
};

function openSearch() {
    find('.bar').classList.add('searching');
    search.focus();
}
find('.mobile-search').onclick = () => {
    if (find('.bar').classList.contains('searching')) {
        search.value = '';
        search.dispatchEvent(new Event('input'));
        find('.bar').classList.remove('searching');
    } else openSearch();
};
document.addEventListener('keydown', (event) => {
    if (find('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '/' && !event.target.matches('input, select, textarea')) {
        event.preventDefault();
        openSearch();
    } else if (event.key === 'Escape' && !search.value) {
        search.blur();
        find('.bar').classList.remove('searching');
    }
});
if (find('.notice')) setTimeout(() => find('.notice')?.remove(), 4500);
const resend = find('#resend');
if (resend) {
    const until = Date.now() + Number(resend.dataset.wait) * 1000;
    function tick() {
        const remaining = Math.ceil((until - Date.now()) / 1000);
        resend.disabled = remaining > 0;
        resend.textContent = remaining > 0 ? 'Resend in ' + remaining + 's' : 'Resend OTP';
        if (remaining > 0) setTimeout(tick, 1000);
    }
    tick();
}
document.addEventListener('error', (event) => {
    if (event.target.matches?.('img[data-fallback]')) event.target.hidden = true;
}, true);
all('img[data-fallback]').forEach((img) => {
    if (img.complete && !img.naturalWidth) img.hidden = true;
});
