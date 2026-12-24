<?php
declare(strict_types=1);
require_once __DIR__ . '/Core/bootstrap.php';
require_once __DIR__ . '/Core/Preferences.php';

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $prefs = preferences();
    echo json_encode($prefs, JSON_THROW_ON_ERROR);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: GET, POST');
    fail(405, 'Use GET or POST.');
}

startSession();
$raw = file_get_contents('php://input');
if (!is_string($raw) || strlen($raw) > 65536) {
    fail(400, 'Invalid request body.');
}
$payload = json_decode($raw, true);
if (!is_array($payload)) {
    fail(400, 'Expected JSON payload.');
}

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($payload['csrf'] ?? '');
if (!is_string($token) || !hash_equals($_SESSION['csrf'], $token)
    || (isset($_SERVER['HTTP_ORIGIN']) && $_SERVER['HTTP_ORIGIN'] !== origin())) {
    fail(403, 'Session expired. Reload the page and try again.');
}
session_write_close();

$action = (string)($payload['action'] ?? '');
switch ($action) {
    case 'toggle_favorite':
        $id = channelId((string)($payload['id'] ?? ''));
        $updated = updatePreferences(static function (array $prefs) use ($id) {
            $index = array_search($id, $prefs['favorites'], true);
            if ($index !== false) {
                array_splice($prefs['favorites'], $index, 1);
            } else {
                $prefs['favorites'][] = $id;
            }
            return $prefs;
        });
        break;

    case 'merge_favorites':
        $ids = sanitizeFavoriteIds($payload['favorites'] ?? []);
        $updated = updatePreferences(static function (array $prefs) use ($ids) {
            $prefs['favorites'] = array_values(array_unique(array_merge($prefs['favorites'], $ids)));
            return $prefs;
        });
        break;

    case 'set_favorites':
        $ids = sanitizeFavoriteIds($payload['favorites'] ?? []);
        $updated = updatePreferences(static function (array $prefs) use ($ids) {
            $prefs['favorites'] = $ids;
            return $prefs;
        });
        break;

    case 'record_history':
        $updated = updatePreferences(static fn(array $prefs) => recordWatchHistory($prefs, $payload['entry'] ?? []));
        break;

    case 'save_player':
        $player = sanitizePlayerPrefs($payload['player'] ?? []);
        $updated = updatePreferences(static function (array $prefs) use ($player) {
            $prefs['player'] = $player;
            return $prefs;
        });
        break;

    case 'clear_history':
        $updated = updatePreferences(static function (array $prefs) {
            $prefs['history'] = [];
            return $prefs;
        });
        break;

    case 'import':
        $incoming = sanitizePreferences($payload['data'] ?? []);
        $replace = !empty($payload['replace']);
        $updated = updatePreferences(static function (array $prefs) use ($incoming, $replace) {
            if ($replace) {
                return $incoming;
            }
            $prefs['favorites'] = array_values(array_unique(array_merge($prefs['favorites'], $incoming['favorites'])));
            if (!$prefs['history'] && $incoming['history']) {
                $prefs['history'] = $incoming['history'];
            }
            return $prefs;
        });
        break;

    default:
        fail(400, 'Unknown preferences action.');
}

echo json_encode($updated, JSON_THROW_ON_ERROR);
