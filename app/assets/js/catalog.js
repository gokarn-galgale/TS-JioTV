'use strict';
const grid = find('#grid');
const params = new URLSearchParams(location.search);
const labels = { live: 'Live Channels', catchup: 'Catch-up TV', saved: 'My List' };
const view = Object.hasOwn(labels, params.get('view')) ? params.get('view') : 'live';
const genres = all('[data-genre]').map((button) => button.dataset.genre);
const filters = ['availability', 'quality', 'sort'];
const featured = ['1132', '144', '1984', '471', '167', '173', '476', '463', '1145', '816', '1104', '162'];
const storageKey = 'jiotv:' + root + ':favorites';
let saved = new Set();
let watchHistory = [];
let channels = [];
let genre = params.get('genre') || 'All';
let pageSize = 48;
try {
    saved = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]'));
} catch {
    /* Private browsing may disable storage. */
}

function persistLocalFavorites() {
    try {
        localStorage.setItem(storageKey, JSON.stringify([...saved]));
    } catch {}
}

function updateSaved() {
    all('[data-save]').forEach((button) => {
        const selected = saved.has(button.dataset.save);
        button.setAttribute('aria-pressed', selected);
        const name = button.closest('.card, .slide').querySelector('h1,h3').textContent;
        button.setAttribute(
            'aria-label',
            (selected ? 'Remove ' : 'Add ') + name + (selected ? ' from' : ' to') + ' My List',
        );
    });
}
document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-save]');
    if (!button) return;
    const id = button.dataset.save;
    if (saved.has(id)) saved.delete(id);
    else saved.add(id);
    persistLocalFavorites();
    prefsApi({ action: 'toggle_favorite', id }).then((res) => {
        if (res?.favorites) {
            saved = new Set(res.favorites);
            persistLocalFavorites();
            if (view === 'saved') render();
            else updateSaved();
        }
    });
    if (view === 'saved') render();
    else updateSaved();
});

function watchHref(item) {
    const clean = document.body.dataset.routes === 'clean';
    if (item.mode === 'catchup' && item.srno && item.begin && item.end) {
        const title = item.title || item.name || 'Program';
        return clean
            ? root + `app/replay/${item.id}/${item.srno}/${item.begin}/${item.end}?name=${encodeURIComponent(title)}`
            : root + `app/catchup/cplay.php?id=${item.id}&srno=${encodeURIComponent(item.srno)}&begin=${encodeURIComponent(item.begin)}&end=${encodeURIComponent(item.end)}&name=${encodeURIComponent(title)}`;
    }
    return root + 'app/' + (clean ? 'watch/' : 'play.php?id=') + item.id;
}

function renderRecent() {
    const section = find('#recentSection');
    const container = find('#recentGrid');
    if (!section || !container) return;
    const q = search.value.trim();
    const lang = find('#lang').value;
    const filtered = !!(q || lang || genre !== 'All' || filters.some((key) => params.get(key)));
    const visible = view === 'live' && !filtered && watchHistory.length > 0;
    section.hidden = !visible;
    if (!visible) return;
    const byId = new Map(channels.map((ch) => [ch.id, ch]));
    const cards = watchHistory.slice(0, 8).map((entry) => {
        const ch = byId.get(entry.id);
        const link = document.createElement('a');
        link.className = 'recent-card';
        link.href = watchHref(entry);
        const badge = document.createElement('span');
        badge.className = 'recent-badge';
        badge.textContent = entry.mode === 'catchup' ? 'RESUME' : 'LIVE';
        const title = document.createElement('strong');
        title.textContent = entry.mode === 'catchup' ? (entry.title || entry.name) : (ch?.name || entry.name);
        const sub = document.createElement('small');
        if (entry.mode === 'catchup' && entry.position > 0) {
            const mins = Math.max(1, Math.floor(entry.position / 60));
            sub.textContent = `${ch?.name || entry.name} · ${mins}m watched`;
        } else {
            sub.textContent = ch ? `${ch.genre} · ${ch.lang}` : entry.name;
        }
        link.append(badge, title, sub);
        if (entry.mode === 'catchup' && entry.duration > 0 && entry.position > 0) {
            const bar = document.createElement('progress');
            bar.max = entry.duration;
            bar.value = Math.min(entry.position, entry.duration);
            link.append(bar);
        }
        return link;
    });
    container.replaceChildren(...cards);
}

function card(item) {
    const node = find('#card').content.cloneNode(true);
    const link = node.querySelector('a');
    link.href = root + 'app/' + (document.body.dataset.routes === 'clean' ? 'channel/' : 'details.php?id=') + item.id;
    const tile = node.querySelector('.tile');
    tile.classList.add(
        'tone' + (featured.includes(item.id) ? featured.indexOf(item.id) % 6 : Number(item.id) % 6),
    );
    const img = node.querySelector('img');
    const fallback = node.querySelector('strong');
    fallback.textContent = item.name;
    const showFallback = () => {
        img.hidden = true;
        fallback.hidden = false;
    };
    img.onerror = showFallback;
    if (item.logoUrl) img.src = item.logoUrl;
    else showFallback();
    node.querySelector('h3').textContent = item.name;
    node.querySelector('p').textContent = item.genre + '  ·  ' + item.lang;
    node.querySelector('.save').dataset.save = item.id;
    if (item.catchup) {
        const icon = find('nav [data-view=catchup] svg').cloneNode(true);
        icon.setAttribute('aria-hidden', 'false');
        icon.setAttribute('aria-label', 'Catch-up available');
        tile.append(icon);
    }
    return node;
}

function render() {
    const q = search.value.trim().toLowerCase();
    const lang = find('#lang').value;
    const [availability, quality, sort] = filters.map((key) => params.get(key) || '');
    const filtered = !!(q || lang || quality || availability || genre !== 'All');
    find('.hero').hidden = view !== 'live' || filtered || !find('.slide');
    const listTools = find('#listTools');
    if (listTools) listTools.hidden = view !== 'saved';
    find('#heading').textContent = q ? 'Search results' : labels[view];
    find('[data-dialog=filters]').classList.toggle('active', !!(quality || availability || sort));
    all('[data-genre]').forEach((button) =>
        button.setAttribute('aria-pressed', button.dataset.genre === genre),
    );
    find('#other').value = genres.includes(genre) ? '' : genre;
    for (const picker of all('.picker select')) {
        picker.parentElement.querySelector('span').textContent = picker.selectedOptions[0]?.textContent;
        picker.parentElement.classList.toggle('active', !!picker.value);
    }
    const terms = q.split(/\s+/);
    const results = channels.filter(
        (item) =>
            (view !== 'saved' || saved.has(item.id)) &&
            (view !== 'catchup' || item.catchup) &&
            (!availability || item.catchup === (availability === 'y')) &&
            (!quality || item.hd === (quality === 'hd')) &&
            (!lang || lang === item.lang) &&
            (genre === 'All' || genre === item.genre) &&
            terms.every((term) => item.key.includes(term)),
    );
    if (sort) results.sort((a, b) => a.name.localeCompare(b.name) * (sort === 'za' ? -1 : 1));
    find('#count').textContent = results.length.toLocaleString('en-IN');
    grid.replaceChildren(...results.slice(0, pageSize).map(card));
    grid.setAttribute('aria-busy', 'false');
    find('#more').hidden = results.length <= pageSize;
    find('#empty').hidden = results.length > 0;
    const noList = view === 'saved' && !saved.size;
    find('#empty h3').textContent = noList ? 'Your list is empty' : 'No channels found';
    find('#empty p').textContent = noList
        ? 'Use the bookmark on a channel to save it here.'
        : 'Try another name, language or genre.';
    find('#empty button').textContent = noList ? 'Browse live TV' : 'Clear filters';
    renderRecent();
    updateSaved();
}

function update() {
    pageSize = 48;
    for (const [key, value] of Object.entries({
        q: search.value.trim(),
        lang: find('#lang').value,
        genre: genre === 'All' ? '' : genre,
    })) {
        if (value) params.set(key, value);
        else params.delete(key);
    }
    history.replaceState(null, '', location.pathname + (params.size ? '?' + params : ''));
    if (channels.length) render();
}
find('.search').onsubmit = (e) => {
    e.preventDefault();
    update();
};
search.oninput = update;
find('#lang').onchange = update;
all('[data-genre]').forEach(
    (button) =>
        (button.onclick = () => {
            genre = button.dataset.genre;
            update();
        }),
);
find('#other').onchange = (event) => {
    genre = event.target.value || 'All';
    update();
};
find('[data-dialog=filters]').addEventListener('click', () => {
    filters.forEach((key) => (find('#' + key).value = params.get(key) || ''));
});
find('#filterForm').onsubmit = () => {
    filters.forEach((key) => {
        const value = find('#' + key).value;
        if (value) params.set(key, value);
        else params.delete(key);
    });
    update();
};
all('[data-reset]').forEach(
    (button) =>
        (button.onclick = () => {
            if (view === 'saved' && !saved.size) return location.assign(root);
            find('#filters').close();
            filters.forEach((key) => params.delete(key));
            search.value = find('#lang').value = '';
            genre = 'All';
            update();
        }),
);
find('#more').onclick = () => {
    pageSize += 48;
    render();
};
find('[data-view=' + view + ']').setAttribute('aria-current', 'page');
find('#availability').parentElement.hidden = view === 'catchup';
if (view === 'catchup') params.delete('availability');
search.value = params.get('q') || '';
if (search.value) find('.bar').classList.add('searching');
updateSaved();

async function loadChannels() {
    find('#retry').disabled = true;
    try {
        const response = await fetch(root + 'app/channels.php');
        if (!response.ok) throw Error();
        const data = await response.json();
        channels = data.channels
            .map((item) => ({
                ...item,
                key: [item.name, item.genre, item.lang, item.id, item.logo].join(' ').toLowerCase(),
                rank: featured.includes(item.id) ? featured.indexOf(item.id) : 999,
            }))
            .sort((a, b) => a.rank - b.rank);
        const options = (key) => [...new Set(channels.map((item) => item[key]))].sort();
        const lang = find('#lang');
        lang.length = find('#other').length = 1;
        for (const name of options('lang')) lang.add(new Option(name, name));
        for (const name of options('genre'))
            if (!genres.includes(name)) find('#other').add(new Option(name, name));
        lang.value = params.get('lang') || '';
        if (lang.selectedIndex < 0) lang.selectedIndex = 0;
        if (!options('genre').includes(genre)) genre = 'All';
        find('#feed').hidden = !data.stale;
        render();
    } catch {
        find('#feed').hidden = false;
        if (!channels.length) {
            find('#feed').firstChild.textContent = 'Could not load channels. ';
            grid.replaceChildren();
            grid.setAttribute('aria-busy', 'false');
        }
    } finally {
        find('#retry').disabled = false;
    }
}
find('#retry').onclick = loadChannels;

const clearBtn = find('#clearHistory');
if (clearBtn) {
    clearBtn.onclick = async () => {
        const res = await prefsApi({ action: 'clear_history' });
        watchHistory = res?.history || [];
        renderRecent();
    };
}

const exportBtn = find('#exportList');
if (exportBtn) {
    exportBtn.onclick = () => {
        const payload = JSON.stringify({ favorites: [...saved], exportedAt: new Date().toISOString() }, null, 2);
        const blob = new Blob([payload], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'TS-JioTV-my-list.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    };
}

const importInput = find('#importList');
if (importInput) {
    importInput.onchange = async () => {
        const file = importInput.files?.[0];
        if (!file) return;
        try {
            const parsed = JSON.parse(await file.text());
            const ids = Array.isArray(parsed) ? parsed : (parsed.favorites || []);
            const res = await prefsApi({ action: 'merge_favorites', favorites: ids });
            if (res?.favorites) {
                saved = new Set(res.favorites);
                persistLocalFavorites();
                render();
            }
        } catch {}
        importInput.value = '';
    };
}

async function syncPreferences() {
    const server = await prefsApi();
    if (!server) return;
    watchHistory = Array.isArray(server.history) ? server.history : [];
    const localIds = [...saved];
    const serverIds = Array.isArray(server.favorites) ? server.favorites : [];
    const missingOnServer = localIds.filter((id) => !serverIds.includes(id));
    if (missingOnServer.length) {
        const merged = await prefsApi({ action: 'merge_favorites', favorites: localIds });
        if (merged?.favorites) {
            saved = new Set(merged.favorites);
            persistLocalFavorites();
        }
    } else {
        saved = new Set(serverIds);
        persistLocalFavorites();
    }
    if (channels.length) render();
}

loadChannels().then(syncPreferences);
