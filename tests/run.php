<?php
declare(strict_types=1);

// Isolate storage in a temporary directory for tests.
$tmpStorage = sys_get_temp_dir() . '/tsjiotv-test-' . bin2hex(random_bytes(6));
mkdir($tmpStorage, 0700, true);
putenv('TSJIO_STORAGE=' . $tmpStorage);

require_once __DIR__ . '/../app/Core/bootstrap.php';
require_once __DIR__ . '/../app/Core/Guide.php';
require_once __DIR__ . '/../app/Core/Playlist.php';
require_once __DIR__ . '/../app/Core/Xmltv.php';
require_once __DIR__ . '/../app/Core/Preferences.php';

$passed = 0;
$failed = 0;

function check(bool $condition, string $label): void
{
    global $passed, $failed;
    if ($condition) {
        $passed++;
        echo "  [PASS] $label\n";
    } else {
        $failed++;
        fwrite(STDERR, "  [FAIL] $label\n");
    }
}

echo "Running TS-JioTV unit tests...\n";

// 1. Routes
check(validProgram('250918144000', '20261224T100000', '20261224T110000'), 'validProgram accepts ISO compact timestamps');
check(validProgram('abc_123-xyz', '1735000000', '1735003600'), 'validProgram accepts epoch timestamps');
check(!validProgram('../bad', '20261224T100000', '20261224T110000'), 'validProgram rejects path traversal srno');
check(livePath('144', true) === 'live/144.m3u8', 'livePath pretty format');
check(livePath('144', false) === 'live.php?id=144&e=.m3u8', 'livePath php format');
check(str_contains(epgUrl(), 'epg'), 'epgUrl returns epg route');

// 2. Catalog & Guide cache
$rows = channelRows([
    ['channel_id' => 144, 'channel_name' => 'Star Sports 1 HD', 'channelCategoryId' => 'Sports', 'channelLanguageId' => 'English', 'isCatchupAvailable' => true, 'isHD' => true, 'logoUrl' => LOGOS . 'Star_Sports_HD1.png'],
    ['channel_id' => 1984, 'channel_name' => 'Sony Max HD', 'channelCategoryId' => 'Movies', 'channelLanguageId' => 'Hindi', 'isCatchupAvailable' => true, 'isHD' => true, 'logoUrl' => LOGOS . 'Sony_Max_HD.png'],
    ['channel_id' => 'bad', 'channel_name' => 'Invalid'],
    ['channel_id' => 162, 'channel_name' => 'Star Sports 2 HD', 'channelCategoryId' => 'Sports', 'channelLanguageId' => 'English', 'isCatchupAvailable' => false, 'isHD' => true, 'logoUrl' => ''],
]);
check(count($rows) === 3, 'channelRows filters invalid rows');
check($rows[0]['hd'] === true && $rows[0]['catchup'] === true, 'channelRows parses hd and catchup flags');

$recs = recommendedChannels($rows, $rows[0], 2);
check($recs[0]['id'] === '162', 'recommendedChannels ranks same genre + language highest');

check(guideCacheTtl(0) === 300, 'guideCacheTtl for today is 300s');
check(guideCacheTtl(-1) === 21600, 'guideCacheTtl for past days is 21600s');
check(guideCacheTtl(1) === 1800, 'guideCacheTtl for future days is 1800s');
check(guideCacheName('144', -2) === 'guide_144_m2', 'guideCacheName handles negative offset');

// Test guide cache read without network
$sampleGuide = ['epg' => [[
    'showname' => 'Live Cricket & Highlights',
    'description' => 'Match <Day 1>',
    'startEpoch' => 1766550600000,
    'endEpoch' => 1766554200000,
    'showCategory' => 'Sports',
]]];
storeValue(guideCacheName('144', 0), json_encode($sampleGuide, JSON_THROW_ON_ERROR));
$loadedGuide = guide('144', 0, false);
check(($loadedGuide['epg'][0]['showname'] ?? '') === 'Live Cricket & Highlights', 'guide reads cached entry cleanly');
check(guideCacheStats()['count'] === 1, 'guideCacheStats counts cached files');

// 3. Guide helpers
[$cur, $next] = programWindow($sampleGuide['epg'], 1766551000);
check($cur !== null && $next === null, 'programWindow identifies current airing show');
check(minutesUntil(1766554600, 1766551000) === '1 hr', 'minutesUntil formats exact hour');
check(str_contains(programTimes($cur, 1766551000), 'IST'), 'programTimes formats IST range');

// 4. Playlist entries including favorites filter
$m3uAll = iterator_to_array(playlistEntries($rows, 'http://localhost/app/', true, [
    'lang' => '', 'genre' => '', 'catchup' => false, 'group' => '', 'favorites' => false, 'favoriteIds' => [],
]));
check(count($m3uAll) === 3, 'playlistEntries includes all valid channels');

$m3uFavs = iterator_to_array(playlistEntries($rows, 'http://localhost/app/', true, [
    'lang' => '', 'genre' => '', 'catchup' => false, 'group' => 'lang', 'favorites' => true, 'favoriteIds' => ['1984'],
]));
check(count($m3uFavs) === 1 && str_contains($m3uFavs[0], 'tvg-id="1984"'), 'playlistEntries filters by favorites');
check(str_contains($m3uFavs[0], 'group-title="TS-JioTV Hindi"'), 'playlistEntries groups by language');
check(str_contains($m3uFavs[0], 'catchup-days="7"'), 'playlistEntries includes catch-up attributes');

// 5. XMLTV generation & DOM validity
$selected = filterEpgChannels($rows, ['favorites' => true, 'favoriteIds' => ['144']], 10);
check(count($selected) === 1 && $selected[0]['id'] === '144', 'filterEpgChannels supports favorites');
$xml = buildXmltv($selected, static fn(string $id, int $offset) => $loadedGuide, 1);
$dom = new DOMDocument();
check($dom->loadXML($xml) === true, 'buildXmltv outputs well-formed XML');
check(str_contains($xml, 'Live Cricket &amp; Highlights'), 'buildXmltv escapes ampersands');
check(str_contains($xml, 'Match &lt;Day 1&gt;'), 'buildXmltv escapes angle brackets');
check(str_contains($xml, '+0530'), 'buildXmltv uses IST (+0530) offset');

// 6. Preferences storage, history & resume positions
$updated = updatePreferences(static function (array $p) {
    $p['favorites'] = ['144', 'bad', '144', '1984'];
    $p = recordWatchHistory($p, [
        'id' => '1984', 'name' => 'Sony Max HD', 'mode' => 'catchup',
        'srno' => '250918144000', 'begin' => '20261224T100000', 'end' => '20261224T120000',
        'title' => 'Classic Movie', 'position' => 600, 'duration' => 7200,
    ]);
    $p = recordWatchHistory($p, [
        'id' => '1984', 'name' => 'Sony Max HD', 'mode' => 'catchup',
        'srno' => '250918144000', 'begin' => '20261224T100000', 'end' => '20261224T120000',
        'title' => 'Classic Movie', 'position' => 950, 'duration' => 7200,
    ]);
    $p['player'] = ['quality' => 2, 'audio' => 'Hindi', 'mute' => true];
    return $p;
});
check($updated['favorites'] === ['144', '1984'], 'preferences sanitizes and deduplicates favorites');
check(count($updated['history']) === 1 && $updated['history'][0]['position'] === 950, 'recordWatchHistory updates duplicate catch-up resume position');
check($updated['player']['audio'] === 'Hindi' && $updated['player']['mute'] === true, 'preferences persists player settings');

// 7. Clear guide cache
$cleared = clearGuideCache();
check($cleared >= 1 && guideCacheStats()['count'] === 0, 'clearGuideCache removes cached guide files');

// Cleanup temporary storage
foreach (glob($tmpStorage . '/*') ?: [] as $file) {
    @unlink($file);
}
@rmdir($tmpStorage);

echo "\nResults: $passed passed, $failed failed.\n";
exit($failed > 0 ? 1 : 0);
