<?php
declare(strict_types=1);
require_once __DIR__ . '/Core/bootstrap.php';
require_once __DIR__ . '/Core/Preferences.php';
require_once __DIR__ . '/Core/Guide.php';
require_once __DIR__ . '/Core/Xmltv.php';

if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) {
    header('Allow: GET, HEAD');
    fail(405, 'Use GET or HEAD.');
}

$daysRaw = query('days', 2);
$days = $daysRaw !== '' && ctype_digit($daysRaw) ? max(1, min(3, (int)$daysRaw)) : 1;
$limitRaw = query('limit', 4);
$limit = $limitRaw !== '' && ctype_digit($limitRaw) ? max(1, min(100, (int)$limitRaw)) : 30;
$idsRaw = trim(query('channels', 1024));
$ids = $idsRaw !== '' ? array_values(array_filter(array_map('trim', explode(',', $idsRaw)))) : [];
$filters = [
    'lang' => trim(query('lang', 64)),
    'genre' => trim(query('genre', 64)),
    'catchup' => query('catchup') === '1',
    'favorites' => query('favorites') === '1',
    'favoriteIds' => preferences()['favorites'] ?? [],
    'ids' => $ids,
];

header('Content-Type: application/xml; charset=utf-8');
header('Content-Disposition: inline; filename="TS-JioTV-EPG.xml"');
if ($_SERVER['REQUEST_METHOD'] === 'HEAD') {
    exit;
}

[$channels] = catalog();
$selected = filterEpgChannels($channels, $filters, $limit);
$cacheKey = 'epg_' . substr(hash('sha256', json_encode([
    array_column($selected, 'id'), $days, date('YmdH')
], JSON_THROW_ON_ERROR)), 0, 16);
$cachePath = STORAGE . "/$cacheKey.php";
if (is_file($cachePath) && filemtime($cachePath) > time() - 900) {
    $xml = readStored($cacheKey);
    if ($xml !== '') {
        header('X-EPG-Cache: HIT');
        echo $xml;
        exit;
    }
}

$xml = buildXmltv($selected, static fn(string $id, int $offset) => guide($id, $offset), $days);
storeValue($cacheKey, $xml);
header('X-EPG-Cache: MISS');
echo $xml;
