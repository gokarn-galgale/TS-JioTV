'use strict';

const stage = find('#stage');
const video = find('#fallback');
const format = find('#format');
const quality = find('#quality');
const audio = find('#audio');
const statusLine = find('#status');
const pipBtn = find('#pipBtn');
const refreshBtn = find('#refreshStream');
const favBtn = find('#toggleFavorite');
const jwLibrary = stage.dataset.library;
const isCatchup = stage.dataset.catchup === '1';
const channelId = stage.dataset.channelId;
const channelName = stage.dataset.channelName || stage.dataset.title;
const initialResume = Number(stage.dataset.resume || 0);
const RENEW_INTERVAL_MS = 3 * 60 * 60 * 1000 + 45 * 60 * 1000; // 3h 45m before 4h relay expiry

let sources;
let player;
let fallback;
let generation = 0;
let renewTimer = null;
let autoRetries = 0;
let lastPosition = initialResume;
let lastDuration = 0;
let playerPrefs = { quality: -1, audio: '', mute: false };
let switcherChannels = null;
let switcherFavorites = new Set();

function loadScript(url) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const timer = setTimeout(() => reject(new Error('Player load timed out')), 10000);
        script.src = url;
        script.referrerPolicy = 'no-referrer';
        script.onload = () => {
            clearTimeout(timer);
            resolve();
        };
        script.onerror = () => {
            clearTimeout(timer);
            reject(new Error('Player could not load'));
        };
        document.head.append(script);
    });
}

function activeVideoElement() {
    if (!video.hidden) return video;
    return stage.querySelector('video');
}

function updatePipVisibility() {
    if (!pipBtn) return;
    pipBtn.hidden = !document.pictureInPictureEnabled;
}

async function togglePip() {
    const el = activeVideoElement();
    if (!el || !document.pictureInPictureEnabled) return;
    try {
        if (document.pictureInPictureElement) {
            await document.exitPictureInPicture();
        } else {
            await el.requestPictureInPicture();
        }
    } catch {}
}

function toggleMute() {
    if (player) {
        const nextMute = !player.getMute();
        player.setMute(nextMute);
        playerPrefs.mute = nextMute;
        savePlayerPrefs();
    } else if (!video.hidden) {
        video.muted = !video.muted;
        playerPrefs.mute = video.muted;
        savePlayerPrefs();
    }
}

function togglePlayPause() {
    if (player) {
        const state = player.getState?.();
        if (state === 'playing' || state === 'buffering') player.pause();
        else player.play();
    } else if (!video.hidden) {
        if (video.paused) video.play().catch(() => {});
        else video.pause();
    }
}

function toggleFullscreen() {
    if (player?.setFullscreen) {
        player.setFullscreen(!player.getFullscreen());
        return;
    }
    const target = activeVideoElement() || stage;
    if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
    } else if (target.requestFullscreen) {
        target.requestFullscreen().catch(() => {});
    }
}

function seekBy(seconds) {
    if (!isCatchup) return;
    if (player?.getPosition && player?.seek) {
        const target = Math.max(0, player.getPosition() + seconds);
        player.seek(target);
    } else if (!video.hidden && Number.isFinite(video.currentTime)) {
        video.currentTime = Math.max(0, video.currentTime + seconds);
    }
}

function recordHistory(pos = lastPosition, dur = lastDuration) {
    const entry = {
        id: channelId,
        name: channelName,
        mode: isCatchup ? 'catchup' : 'live',
    };
    if (isCatchup) {
        entry.srno = stage.dataset.srno;
        entry.begin = stage.dataset.begin;
        entry.end = stage.dataset.end;
        entry.title = stage.dataset.title;
        entry.position = Math.max(0, Math.floor(pos || 0));
        entry.duration = Math.max(0, Math.floor(dur || 0));
    }
    prefsApi({ action: 'record_history', entry });
}

function savePlayerPrefs() {
    prefsApi({ action: 'save_player', player: playerPrefs });
}

function unavailable(status, reason, message, stageName = '') {
    const denied = reason === '3012';
    const messages = {
        401: 'Your JioTV session has expired. Sign in again to continue.',
        403: 'JioTV declined access to this stream.',
        404: 'This stream is no longer available.',
        429: 'Too many playback requests. Please wait before trying again.',
        502: 'The server could not load the stream from JioTV.',
    };
    const suffix = stageName || (reason && reason !== '3012' ? `code ${reason}` : '')
        ? ` [${[stageName, reason && reason !== '3012' ? `code ${reason}` : ''].filter(Boolean).join(', ')}]`
        : '';
    statusLine.textContent = denied
        ? 'JioTV found no eligible plan for this channel (3012). Check access in the official JioTV app using the same number.'
        : (message || messages[status] || 'Playback failed. Check your connection and try again.') + suffix;
    stage.hidden = true;
    find('.player-controls').classList.add('playback-error');
    format.parentElement.hidden = quality.parentElement.hidden = audio.parentElement.hidden = true;
    if (pipBtn) pipBtn.hidden = true;
    find('#account-link').hidden = !denied && status !== 401 && status !== 403;
    find('#account-link').textContent = denied ? 'Switch account' : 'Sign in again';
    find('#browse-link').hidden = false;
    find('#retry').hidden = false;
}

function removePlayer() {
    generation++;
    clearTimeout(renewTimer);
    renewTimer = null;
    player?.remove();
    player = null;
    fallback?.destroy();
    fallback = null;
}

function scheduleRenewal() {
    clearTimeout(renewTimer);
    renewTimer = setTimeout(() => {
        refreshStreamSources('Refreshing stream link before expiry…');
    }, RENEW_INTERVAL_MS);
}

async function fetchSources() {
    const endpoint = new URL(stage.dataset.source, location.href);
    endpoint.searchParams.set('format', 'player');
    const response = await fetch(endpoint, { cache: 'no-store' });
    if (!response.ok) {
        const message = (await response.text().catch(() => '')).trim().slice(0, 180);
        return {
            error: true,
            status: response.status,
            reason: response.headers.get('X-JioTV-Error'),
            stageName: response.headers.get('X-JioTV-Stage') || '',
            message,
        };
    }
    return { error: false, data: await response.json() };
}

async function refreshStreamSources(notice = 'Refreshing stream link…') {
    const savedPos = player?.getPosition?.() || (!video.hidden ? video.currentTime : lastPosition) || 0;
    if (isCatchup && savedPos > 0) {
        lastPosition = savedPos;
    }
    statusLine.textContent = notice;
    try {
        const res = await fetchSources();
        if (res.error) {
            if (autoRetries < 2 && res.status !== 401 && res.reason !== '3012') {
                autoRetries++;
                setTimeout(() => refreshStreamSources('Reconnecting…'), 2500 * autoRetries);
                return;
            }
            unavailable(res.status, res.reason, res.message, res.stageName);
            return;
        }
        autoRetries = 0;
        sources = res.data;
        stage.hidden = false;
        find('.player-controls').classList.remove('playback-error');
        find('#retry').hidden = true;
        if (window.jwplayer && !video.hidden) {
            await selectSource();
        } else if (window.jwplayer) {
            setupJW(format.value || (sources.widevine ? 'widevine' : 'hls'), 'Stream link refreshed.');
        } else {
            await useFallback();
        }
        scheduleRenewal();
    } catch {
        statusLine.textContent = 'Could not refresh stream link. Try Retry.';
    }
}

async function useFallback() {
    removePlayer();
    if (!sources.hls) {
        unavailable(0, null, 'JW Player is required for this Widevine stream.');
        return;
    }
    format.parentElement.hidden = true;
    const container = find('#myElement');
    if (container) container.hidden = true;
    video.hidden = false;
    video.muted = !!playerPrefs.mute;
    statusLine.textContent = 'Using the backup HLS player.';
    updatePipVisibility();
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.onerror = () => unavailable();
        video.src = sources.hls;
        if (isCatchup && lastPosition > 5) {
            video.addEventListener('loadedmetadata', () => {
                video.currentTime = lastPosition;
            }, { once: true });
        }
        scheduleRenewal();
        return;
    }
    try {
        await loadScript(root + 'app/assets/vendor/hls.min.js');
        if (!window.Hls?.isSupported()) throw new Error('HLS unsupported');
        fallback = new Hls({ enableWorker: true });
        fallback.on(Hls.Events.ERROR, (_, data) => {
            if (!data.fatal) return;
            if ((data.response?.code === 401 || data.response?.code === 403) && autoRetries < 2) {
                autoRetries++;
                refreshStreamSources('Stream token expired. Refreshing…');
                return;
            }
            const stageHeader = data.networkDetails?.getResponseHeader?.('X-JioTV-Stage') || '';
            const detailMsg = typeof data.response?.text === 'string' && data.response.text.length < 180 ? data.response.text.trim() : '';
            removePlayer();
            unavailable(data.response?.code || data.networkDetails?.status, null, detailMsg, stageHeader);
        });
        fallback.on(Hls.Events.MANIFEST_PARSED, () => {
            quality.replaceChildren(new Option('Auto', '-1'));
            fallback.levels.forEach((level, index) => {
                const label = level.height ? level.height + 'p' : Math.round(level.bitrate / 1000) + ' kbps';
                quality.add(new Option(label, index));
            });
            if (playerPrefs.quality >= -1 && playerPrefs.quality < fallback.levels.length) {
                quality.value = String(playerPrefs.quality);
                fallback.currentLevel = playerPrefs.quality;
            }
            quality.parentElement.hidden = fallback.levels.length < 2;
            if (isCatchup && lastPosition > 5) {
                video.currentTime = lastPosition;
                statusLine.textContent = `Resumed at ${Math.floor(lastPosition / 60)}m.`;
            }
            video.play().catch(() => {});
        });
        fallback.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
            audio.replaceChildren(...fallback.audioTracks.map((track, i) => new Option(track.name || track.lang, i)));
            if (playerPrefs.audio) {
                const match = fallback.audioTracks.findIndex((t) => (t.name || t.lang) === playerPrefs.audio);
                if (match >= 0) {
                    fallback.audioTrack = match;
                    audio.value = String(match);
                }
            }
            audio.parentElement.hidden = audio.length < 2;
        });
        fallback.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_, track) => {
            audio.value = String(track.id);
        });
        quality.onchange = () => {
            const level = Number(quality.value);
            fallback.currentLevel = level;
            playerPrefs.quality = level;
            savePlayerPrefs();
        };
        audio.onchange = () => {
            const idx = Number(audio.value);
            fallback.audioTrack = idx;
            const track = fallback.audioTracks[idx];
            playerPrefs.audio = track?.name || track?.lang || '';
            savePlayerPrefs();
        };
        fallback.loadSource(sources.hls);
        fallback.attachMedia(video);
        scheduleRenewal();
    } catch {
        unavailable(0, null, 'The player could not load. Check your connection or try another browser.');
    }
}

function setupJW(mode, notice = '') {
    const position = player?.getPosition?.() || lastPosition;
    const muted = player?.getMute?.() ?? !!playerPrefs.mute;
    removePlayer();
    const current = generation;
    const protectedStream = mode === 'widevine';
    const source = protectedStream ? sources.widevine : { file: sources.hls, type: 'hls' };
    format.value = mode;
    statusLine.textContent = notice;
    function handleFailure() {
        if (generation !== current) return;
        if (protectedStream && sources.hls) {
            setupJW('hls', 'Widevine could not start. Playing the available HLS stream.');
        } else if (protectedStream) {
            removePlayer();
            unavailable(0, null, 'Widevine playback failed. Check browser support and license access.');
        } else if (autoRetries < 1) {
            autoRetries++;
            refreshStreamSources('Playback interrupted. Refreshing stream…');
        } else {
            useFallback();
        }
    }
    try {
        player = jwplayer('myElement').setup({
            playlist: [{
                title: stage.dataset.title.replace(/[<>]/g, ''),
                description: 'SnehTV',
                image: stage.dataset.poster,
                sources: [source],
            }],
            skin: { name: 'netflix' },
            aspectratio: '16:9',
            width: '100%',
            mute: muted,
            autostart: true,
            controls: true,
            captions: { color: '#fff', fontSize: 16, backgroundOpacity: 0 },
        });
        player.on('setupError', handleFailure);
        player.on('error', handleFailure);
        player.on('mute', (ev) => {
            playerPrefs.mute = !!ev.mute;
            savePlayerPrefs();
        });
        player.on('time', (ev) => {
            if (!isCatchup) return;
            lastPosition = ev.position || 0;
            lastDuration = ev.duration || lastDuration;
        });
        player.once('firstFrame', () => {
            updatePipVisibility();
            if (generation === current && position > 5 && isCatchup) {
                player.seek(position);
                statusLine.textContent = `Resumed at ${Math.floor(position / 60)}m.`;
            }
        });
        scheduleRenewal();
    } catch {
        handleFailure();
    }
}

async function selectSource() {
    const mode = format.value;
    if (mode === 'widevine') {
        const current = generation;
        format.disabled = true;
        try {
            await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
                initDataTypes: ['cenc'],
                videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }],
            }]);
        } catch {
            if (generation === current) {
                if (!sources.hls) {
                    unavailable(0, null, 'Enable protected content in a Widevine-compatible browser to watch this channel.');
                } else if (!player) {
                    setupJW('hls');
                } else {
                    format.value = 'hls';
                    statusLine.textContent = 'Widevine is unavailable in this browser. Enable protected content to use DASH.';
                }
            }
            return;
        } finally {
            format.disabled = false;
        }
        if (generation !== current) return;
    }
    setupJW(mode);
}

async function loadSwitcher() {
    const list = find('#switcherList');
    if (!list) return;
    if (!switcherChannels) {
        try {
            const [chRes, prefRes] = await Promise.all([
                fetch(root + 'app/channels.php').then((r) => r.json()),
                prefsApi(),
            ]);
            switcherChannels = chRes.channels || [];
            switcherFavorites = new Set(prefRes?.favorites || []);
        } catch {
            list.replaceChildren();
            const p = document.createElement('p');
            p.className = 'guide-status';
            p.textContent = 'Could not load channels.';
            list.append(p);
            return;
        }
    }
    renderSwitcher(find('#switcherSearch')?.value || '');
}

function renderSwitcher(query) {
    const list = find('#switcherList');
    if (!list || !switcherChannels) return;
    const q = query.trim().toLowerCase();
    const clean = document.body.dataset.routes === 'clean';
    const items = switcherChannels
        .filter((ch) => !q || `${ch.name} ${ch.genre} ${ch.lang}`.toLowerCase().includes(q))
        .sort((a, b) => Number(switcherFavorites.has(b.id)) - Number(switcherFavorites.has(a.id)))
        .slice(0, 60);
    const nodes = items.map((ch) => {
        const a = document.createElement('a');
        a.className = 'switcher-item' + (ch.id === channelId ? ' current' : '');
        a.href = root + 'app/' + (clean ? 'watch/' : 'play.php?id=') + ch.id;
        const name = document.createElement('strong');
        name.textContent = ch.name;
        const meta = document.createElement('small');
        meta.textContent = (switcherFavorites.has(ch.id) ? '★ ' : '') + `${ch.genre} · ${ch.lang}`;
        a.append(name, meta);
        return a;
    });
    list.replaceChildren(...(nodes.length ? nodes : [Object.assign(document.createElement('p'), { className: 'guide-status', textContent: 'No matching channels.' })]));
}

function openSwitcher() {
    const dialog = find('#switcher');
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    loadSwitcher();
    find('#switcherSearch')?.focus();
}

async function startPlayer() {
    const prefs = await prefsApi();
    if (prefs?.player) {
        playerPrefs = { ...playerPrefs, ...prefs.player };
    }
    if (prefs?.favorites) {
        switcherFavorites = new Set(prefs.favorites);
        if (favBtn) favBtn.setAttribute('aria-pressed', String(switcherFavorites.has(channelId)));
    }
    recordHistory(initialResume, 0);

    try {
        const res = await fetchSources();
        if (res.error) {
            unavailable(res.status, res.reason, res.message, res.stageName);
            return;
        }
        sources = res.data;
    } catch {
        unavailable();
        return;
    }
    const canUseDrm = window.isSecureContext && !!navigator.requestMediaKeySystemAccess;
    if (!sources.hls && (!sources.widevine || !canUseDrm)) {
        unavailable(0, null, 'This channel requires a Widevine-compatible browser and a secure connection.');
        return;
    }
    try {
        await loadScript(jwLibrary);
        if (!window.jwplayer) throw new Error('JW Player unavailable');
    } catch {
        await useFallback();
        return;
    }
    const drmAvailable = canUseDrm && !!sources.widevine;
    format.parentElement.hidden = !(drmAvailable && sources.hls);
    format.onchange = selectSource;
    format.value = drmAvailable && (stage.dataset.preferDrm === '1' || !sources.hls) ? 'widevine' : 'hls';
    await selectSource();
}

if (video) {
    video.addEventListener('timeupdate', () => {
        if (!isCatchup) return;
        lastPosition = video.currentTime || 0;
        lastDuration = Number.isFinite(video.duration) ? video.duration : lastDuration;
    });
    video.addEventListener('volumechange', () => {
        playerPrefs.mute = video.muted;
    });
}
if (pipBtn) pipBtn.onclick = togglePip;
if (refreshBtn) refreshBtn.onclick = () => refreshStreamSources('Refreshing stream link…');
if (favBtn) {
    favBtn.onclick = async () => {
        const res = await prefsApi({ action: 'toggle_favorite', id: channelId });
        if (res?.favorites) {
            switcherFavorites = new Set(res.favorites);
            favBtn.setAttribute('aria-pressed', String(switcherFavorites.has(channelId)));
        }
    };
}
const openSwitcherBtn = find('#openSwitcher');
if (openSwitcherBtn) openSwitcherBtn.onclick = openSwitcher;
const switcherSearch = find('#switcherSearch');
if (switcherSearch) switcherSearch.oninput = () => renderSwitcher(switcherSearch.value);

document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.matches('input, select, textarea')) return;
    const key = event.key.toLowerCase();
    if (key === 'c') {
        event.preventDefault();
        openSwitcher();
    } else if (key === '?') {
        const dlg = find('#shortcuts');
        if (dlg) dlg.open ? dlg.close() : dlg.showModal();
    } else if (find('dialog[open]')) {
        return;
    } else if (key === ' ' || key === 'k') {
        event.preventDefault();
        togglePlayPause();
    } else if (key === 'm') {
        toggleMute();
    } else if (key === 'f') {
        toggleFullscreen();
    } else if (key === 'p') {
        togglePip();
    } else if (key === 'r') {
        refreshStreamSources('Refreshing stream link…');
    } else if (key === 'arrowup') {
        const prev = find('#prevChannel');
        if (prev) location.assign(prev.href);
    } else if (key === 'arrowdown') {
        const next = find('#nextChannel');
        if (next) location.assign(next.href);
    } else if (key === 'arrowleft') {
        seekBy(-10);
    } else if (key === 'arrowright') {
        seekBy(10);
    }
});

if (isCatchup) {
    setInterval(() => {
        if (!document.hidden && lastPosition > 5) recordHistory(lastPosition, lastDuration);
    }, 15000);
}

find('#retry').onclick = () => location.reload();
window.addEventListener('pagehide', (event) => {
    if (isCatchup && lastPosition > 5) recordHistory(lastPosition, lastDuration);
    if (!event.persisted) removePlayer();
});
startPlayer();
