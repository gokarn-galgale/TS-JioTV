<?php
declare(strict_types=1);
require_once __DIR__ . '/Core/bootstrap.php';
require_once __DIR__ . '/Core/Preferences.php';
require_once __DIR__ . '/Core/Playlist.php';

if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) {
    header('Allow: GET, HEAD');
    fail(405, 'Use GET or HEAD.');
}
$favoritesOnly = query('favorites') === '1';
$filters = [
    'lang' => trim(query('lang', 64)),
    'genre' => trim(query('genre', 64)),
    'catchup' => query('catchup') === '1',
    'group' => query('group', 16),
    'favorites' => $favoritesOnly,
    'favoriteIds' => $favoritesOnly ? preferences()['favorites'] : [],
];
$base = origin() . appUrl();
$pretty = cleanRoutes() && query('portable') !== '1';
$epgMode = query('epg', 16);
$tvgUrl = XMLTV_FEED;
if ($epgMode === 'local') {
    $epgParams = array_filter([
        'lang' => $filters['lang'],
        'genre' => $filters['genre'],
        'catchup' => $filters['catchup'] ? '1' : '',
        'favorites' => $favoritesOnly ? '1' : '',
    ], 'strlen');
    $tvgUrl = origin() . epgUrl() . ($epgParams ? '?' . http_build_query($epgParams) : '');
}
header('Content-Type: application/vnd.apple.mpegurl; charset=utf-8');
header('Content-Disposition: inline; filename="TS-JioTV.m3u"');
if ($_SERVER['REQUEST_METHOD'] === 'HEAD') {
    exit;
}

[$channels, $stale] = catalog();
header('X-Catalog-Source: ' . ($stale ? 'fallback' : 'playlist'));
echo '#EXTM3U x-tvg-url="', m3uText($tvgUrl), '"', "\n";
foreach (playlistEntries($channels, $base, $pretty, $filters) as $entry) {
    echo $entry;
}
