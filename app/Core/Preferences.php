<?php
declare(strict_types=1);

const PREFS_CACHE = 'preferences';
const MAX_FAVORITES = 500;
const MAX_HISTORY = 40;

function defaultPreferences(): array
{
    return [
        'favorites' => [],
        'history' => [],
        'player' => [
            'quality' => -1,
            'audio' => '',
            'mute' => false,
        ],
    ];
}

function sanitizeFavoriteIds($ids): array
{
    if (!is_array($ids)) {
        return [];
    }
    $clean = [];
    $seen = [];
    foreach ($ids as $id) {
        $str = is_int($id) || is_string($id) ? trim((string)$id) : '';
        if (!preg_match('/^\d{1,10}$/D', $str) || isset($seen[$str])) {
            continue;
        }
        $seen[$str] = true;
        $clean[] = $str;
        if (count($clean) >= MAX_FAVORITES) {
            break;
        }
    }
    return $clean;
}

function sanitizeHistoryEntry($entry): ?array
{
    if (!is_array($entry)) {
        return null;
    }
    $id = is_int($entry['id'] ?? null) || is_string($entry['id'] ?? null) ? trim((string)$entry['id']) : '';
    if (!preg_match('/^\d{1,10}$/D', $id)) {
        return null;
    }
    $mode = ($entry['mode'] ?? 'live') === 'catchup' ? 'catchup' : 'live';
    $clean = [
        'id' => $id,
        'name' => substr(trim(preg_replace('/[\x00-\x1f\x7f]+/', ' ', (string)($entry['name'] ?? "Channel $id"))), 0, 120),
        'mode' => $mode,
        'updatedAt' => is_numeric($entry['updatedAt'] ?? null) ? (int)$entry['updatedAt'] : time(),
    ];
    if ($mode === 'catchup') {
        $srno = (string)($entry['srno'] ?? '');
        $begin = (string)($entry['begin'] ?? '');
        $end = (string)($entry['end'] ?? '');
        if (validProgram($srno, $begin, $end)) {
            $clean['srno'] = $srno;
            $clean['begin'] = $begin;
            $clean['end'] = $end;
        } else {
            $clean['mode'] = 'live';
        }
        $title = substr(trim(preg_replace('/[\x00-\x1f\x7f]+/', ' ', (string)($entry['title'] ?? ''))), 0, 160);
        if ($title !== '') {
            $clean['title'] = $title;
        }
        $pos = is_numeric($entry['position'] ?? null) ? max(0, (int)$entry['position']) : 0;
        $dur = is_numeric($entry['duration'] ?? null) ? max(0, (int)$entry['duration']) : 0;
        $clean['position'] = $dur > 0 ? min($pos, $dur) : $pos;
        $clean['duration'] = $dur;
    }
    return $clean;
}

function sanitizePlayerPrefs($player): array
{
    $defaults = defaultPreferences()['player'];
    if (!is_array($player)) {
        return $defaults;
    }
    return [
        'quality' => is_numeric($player['quality'] ?? null) ? max(-1, min(20, (int)$player['quality'])) : -1,
        'audio' => substr(trim(preg_replace('/[\x00-\x1f\x7f]+/', ' ', (string)($player['audio'] ?? ''))), 0, 64),
        'mute' => filter_var($player['mute'] ?? false, FILTER_VALIDATE_BOOL),
    ];
}

function sanitizePreferences($raw): array
{
    $defaults = defaultPreferences();
    if (!is_array($raw)) {
        return $defaults;
    }
    $history = [];
    if (is_array($raw['history'] ?? null)) {
        foreach ($raw['history'] as $item) {
            $clean = sanitizeHistoryEntry($item);
            if ($clean !== null) {
                $history[] = $clean;
            }
            if (count($history) >= MAX_HISTORY) {
                break;
            }
        }
    }
    return [
        'favorites' => sanitizeFavoriteIds($raw['favorites'] ?? []),
        'history' => $history,
        'player' => sanitizePlayerPrefs($raw['player'] ?? []),
    ];
}

function preferences(): array
{
    $raw = readStored(PREFS_CACHE);
    if ($raw === '') {
        return defaultPreferences();
    }
    return sanitizePreferences(json_decode($raw, true));
}

function updatePreferences(callable $mutator): array
{
    return locked(PREFS_CACHE, static function () use ($mutator) {
        $raw = readStored(PREFS_CACHE);
        $current = $raw === '' ? defaultPreferences() : sanitizePreferences(json_decode($raw, true));
        $updated = sanitizePreferences($mutator($current));
        storeValue(PREFS_CACHE, json_encode($updated, JSON_THROW_ON_ERROR));
        return $updated;
    });
}

function historyKey(array $entry): string
{
    if ($entry['mode'] === 'catchup' && !empty($entry['srno'])) {
        return 'c:' . $entry['id'] . ':' . $entry['srno'] . ':' . ($entry['begin'] ?? '');
    }
    return 'l:' . $entry['id'];
}

function recordWatchHistory(array $current, array $entry): array
{
    $clean = sanitizeHistoryEntry($entry);
    if ($clean === null) {
        return $current;
    }
    $clean['updatedAt'] = time();
    $key = historyKey($clean);
    $history = array_values(array_filter(
        $current['history'],
        static fn(array $row) => historyKey($row) !== $key
    ));
    array_unshift($history, $clean);
    $current['history'] = array_slice($history, 0, MAX_HISTORY);
    return $current;
}
