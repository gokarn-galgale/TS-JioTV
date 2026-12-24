<?php
if (!account()) {
    startSession();
    $_SESSION['watch'] = $live ? watchUrl($id) : replayUrl($id, $srno, $begin, $end, $name);
    redirectTo(appUrl('login/'));
}
require_once ROOT . '/app/Core/Preferences.php';
$page = 'watch';
$entry ??= channelEntry($id);
$channel = $entry ?? ['id'=>$id, 'name'=>"Channel $id", 'genre'=>'', 'lang'=>''];
$allChannels = catalog()[0];
$suggestions = recommendedChannels($allChannels, $channel);
$guideUrl = $entry ? channelUrl($id) : appUrl('details.php?data=' . bin2hex($channel['name'] . '=?=' . $id));
$prefs = preferences();
$isFavorite = in_array((string)$id, $prefs['favorites'], true);
$prevChannel = null;
$nextChannel = null;
$channelIds = array_column($allChannels, 'id');
$idx = array_search((string)$id, $channelIds, true);
if ($idx !== false && count($allChannels) > 1) {
    $prevChannel = $allChannels[($idx - 1 + count($allChannels)) % count($allChannels)];
    $nextChannel = $allChannels[($idx + 1) % count($allChannels)];
}
$savedResume = 0;
if (!$live) {
    foreach ($prefs['history'] as $item) {
        if ($item['mode'] === 'catchup' && $item['id'] === (string)$id && ($item['srno'] ?? '') === $srno && ($item['begin'] ?? '') === $begin) {
            $savedResume = (int)($item['position'] ?? 0);
            break;
        }
    }
}
header('Content-Security-Policy: ' . contentPolicy(true));
require __DIR__ . '/header.php';
?>
<main class="wrap">
    <div class="player-head">
        <span class="live"><?= $live ? 'LIVE' : 'CATCH-UP' ?></span>
        <h1><?= e($title) ?></h1>
        <div class="player-head-actions">
            <?php if ($prevChannel): ?>
                <a class="round" id="prevChannel" href="<?= e(watchUrl($prevChannel['id'])) ?>" title="Previous: <?= e($prevChannel['name']) ?> (↑)" aria-label="Previous channel: <?= e($prevChannel['name']) ?>"><?= icon('back') ?></a>
            <?php endif ?>
            <?php if ($nextChannel): ?>
                <a class="round" id="nextChannel" href="<?= e(watchUrl($nextChannel['id'])) ?>" title="Next: <?= e($nextChannel['name']) ?> (↓)" aria-label="Next channel: <?= e($nextChannel['name']) ?>"><?= icon('next') ?></a>
            <?php endif ?>
            <button class="round" id="toggleFavorite" data-channel-id="<?= e($id) ?>" aria-pressed="<?= $isFavorite ? 'true' : 'false' ?>" title="Toggle My List" aria-label="Toggle My List"><?= icon('list') ?></button>
            <button class="round" id="openSwitcher" title="Switch channel (C)" aria-label="Switch channel"><?= icon('search') ?></button>
            <button class="round" id="openShortcuts" data-dialog="shortcuts" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">?</button>
            <a class="guide-link" href="<?= e($guideUrl) ?>" aria-label="Channel guide"><?= icon('clock') ?><span>Channel guide</span></a>
        </div>
    </div>
    <div class="watch-layout">
        <div class="watch-player">
            <div id="stage"
                 data-source="<?= e($source) ?>"
                 data-title="<?= e($title) ?>"
                 data-channel-id="<?= e($id) ?>"
                 data-channel-name="<?= e($channel['name']) ?>"
                 data-poster="<?= e($poster) ?>"
                 data-catchup="<?= (int)!$live ?>"
                 data-srno="<?= e(!$live ? $srno : '') ?>"
                 data-begin="<?= e(!$live ? $begin : '') ?>"
                 data-end="<?= e(!$live ? $end : '') ?>"
                 data-resume="<?= $savedResume ?>"
                 data-prefer-drm="<?= (int)setting('prefer_drm') ?>"
                 data-library="<?= e(JW_LIBRARY) ?>">
                <div id="myElement"></div>
                <video id="fallback" hidden controls playsinline autoplay poster="<?= e($poster) ?>" aria-label="<?= e($title) ?>"></video>
            </div>
            <div class="player-controls">
                <label hidden>Source<select id="format">
                    <option value="hls">HLS</option>
                    <option value="widevine">DASH · Widevine</option>
                </select></label>
                <label hidden>Quality<select id="quality"></select></label>
                <label hidden>Audio<select id="audio"></select></label>
                <div class="player-quick">
                    <button class="button secondary" id="pipBtn" type="button" hidden>PiP</button>
                    <button class="button secondary" id="refreshStream" type="button" title="Refresh stream link (R)">Refresh</button>
                </div>
                <p role="status" id="status">Loading player…</p>
                <a class="button secondary" id="browse-link" href="<?= e(basePath()) ?>" hidden>Browse channels</a>
                <a class="link" id="account-link" href="<?= e(appUrl('login/')) ?>" hidden>Sign in again</a>
                <button class="link" id="retry" hidden>Retry</button>
            </div>
        </div>
        <aside class="watch-guide" data-guide-url="<?= e($guideUrl) ?>" aria-label="Live on <?= e($channel['name']) ?>">
            <?php if (!$live): ?>
                <a class="replay-live" href="<?= e(watchUrl($id)) ?>"><?= icon('live') ?>Live on <?= e($channel['name']) ?><?= icon('next') ?></a>
            <?php endif ?>
            <div class="programs"><p class="guide-status" role="status">Loading live schedule…</p></div>
        </aside>
    </div>
    <?php if ($suggestions): ?>
        <section class="recommendations" aria-labelledby="recommended-heading">
            <h2 id="recommended-heading">Recommended channels</h2>
            <div class="grid">
                <?php foreach ($suggestions as $index => $item): ?>
                    <article class="card">
                        <a href="<?= e(watchUrl($item['id'])) ?>" title="Watch <?= e($item['name']) ?>">
                            <div class="tile tone<?= $index ?>">
                                <img data-fallback loading="lazy" src="<?= e(channelLogoUrl($item['logo'])) ?>" alt="">
                                <strong><?= e($item['name']) ?></strong>
                                <?= icon('play') ?>
                            </div>
                            <h3><?= e($item['name']) ?></h3>
                            <p><?= e(implode(' · ', array_filter([$item['genre'], $item['lang']]))) ?></p>
                        </a>
                    </article>
                <?php endforeach ?>
            </div>
        </section>
    <?php endif ?>
</main>
<dialog id="switcher" class="channel-switcher" aria-label="Switch channel">
    <button class="round dismiss" aria-label="Close"><?= icon('close') ?></button>
    <h2>Switch channel</h2>
    <input type="search" id="switcherSearch" placeholder="Filter channels by name, genre, or language" autocomplete="off">
    <div id="switcherList" class="switcher-list"><p class="guide-status">Loading channels…</p></div>
</dialog>
<dialog id="shortcuts" aria-label="Keyboard shortcuts">
    <button class="round dismiss" aria-label="Close"><?= icon('close') ?></button>
    <h2>Keyboard shortcuts</h2>
    <dl class="shortcuts-list">
        <div><dt><kbd>Space</kbd> / <kbd>K</kbd></dt><dd>Play or pause</dd></div>
        <div><dt><kbd>M</kbd></dt><dd>Mute or unmute</dd></div>
        <div><dt><kbd>F</kbd></dt><dd>Toggle fullscreen</dd></div>
        <div><dt><kbd>P</kbd></dt><dd>Picture-in-Picture</dd></div>
        <div><dt><kbd>C</kbd></dt><dd>Open channel switcher</dd></div>
        <div><dt><kbd>↑</kbd> / <kbd>↓</kbd></dt><dd>Previous / next channel</dd></div>
        <div><dt><kbd>←</kbd> / <kbd>→</kbd></dt><dd>Seek ±10s (catch-up)</dd></div>
        <div><dt><kbd>R</kbd></dt><dd>Refresh stream link</dd></div>
        <div><dt><kbd>?</kbd></dt><dd>Toggle this help</dd></div>
    </dl>
</dialog>
<script defer src="<?= $assets ?>js/player.js"></script>
<script defer src="<?= $assets ?>js/guide.js"></script>
<?php require __DIR__ . '/footer.php';
