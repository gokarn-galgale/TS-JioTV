<?php
declare(strict_types=1);
require_once __DIR__ . '/Core/bootstrap.php';
require_once __DIR__ . '/Core/Preferences.php';

startSession();
$message = '';
$values = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    requirePost();
    $action = $_POST['action'] ?? '';
    if ($action === 'unlock') {
        $password = $_POST['password'] ?? '';
        if (unlockSettings(is_string($password) ? $password : '')) {
            redirectTo(settingsUrl());
        }
        $message = http_response_code() === 429
            ? 'Too many attempts. Try again in ten minutes.' : 'Incorrect settings password. Try again.';
    } else {
        requireSettings();
        if ($action === 'lock') {
            unset($_SESSION['settingsUntil'], $_SESSION['settingsSignature'], $_SESSION['challenge']);
            session_regenerate_id(true);
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
            redirectTo(settingsUrl());
        }
        if ($action === 'clear_epg') {
            $removed = clearGuideCache();
            $_SESSION['notice'] = "Cleared $removed cached guide file(s).";
            redirectTo(settingsUrl());
        }
        if ($action === 'refresh_catalog') {
            [$fresh, $stale] = catalog(true);
            $_SESSION['notice'] = $stale
                ? 'Could not refresh catalog from upstream; keeping saved list.'
                : 'Refreshed catalog (' . count($fresh) . ' channels).';
            redirectTo(settingsUrl());
        }
        if ($action === 'clear_history') {
            updatePreferences(static function (array $prefs) {
                $prefs['history'] = [];
                return $prefs;
            });
            $_SESSION['notice'] = 'Watch history cleared.';
            redirectTo(settingsUrl());
        }
        if ($action === 'check_upstream') {
            $t0 = microtime(true);
            [$status] = requestUpstream(M3U_FEED, [], null, 5);
            $ms = (int)round((microtime(true) - $t0) * 1000);
            $_SESSION['notice'] = $status === 200
                ? "Upstream feed reachable (HTTP 200, {$ms} ms)."
                : "Upstream feed returned HTTP $status ({$ms} ms).";
            redirectTo(settingsUrl());
        }
        if ($action !== 'save') {
            fail(400, 'Unknown settings action.');
        }
        try {
            $values = configInput($_POST);
            saveConfig($values);
            $_SESSION['notice'] = 'Settings saved. Reopen active streams to apply playback changes.';
            redirectTo(settingsUrl());
        } catch (InvalidArgumentException $error) {
            $message = $error->getMessage();
        } catch (RuntimeException $error) {
            $message = 'Could not save settings. Check write access to config.local.ini and the project directory.';
        }
    }
}
$unlocked = settingsUnlocked();
$health = [];
if ($unlocked) {
    if (!$values) {
        foreach (CONFIG_DEFAULTS as $key => $_) {
            $values[$key] = setting($key);
        }
    }
    $catalogPath = STORAGE . '/' . CATALOG_CACHE . '.php';
    $prefs = preferences();
    $guideStats = guideCacheStats();
    $requiredExts = ['curl', 'openssl', 'dom', 'json', 'ctype', 'session'];
    $missingExts = array_values(array_filter($requiredExts, static fn($ext) => !extension_loaded($ext)));
    $health = [
        'php' => PHP_VERSION,
        'missingExts' => $missingExts,
        'storageWritable' => is_dir(STORAGE) && is_writable(STORAGE),
        'keySource' => getenv('TSJIO_KEY') ? 'Environment (TSJIO_KEY)' : 'Storage file',
        'catalogCount' => count(catalog()[0]),
        'catalogAge' => is_file($catalogPath) ? max(0, time() - filemtime($catalogPath)) : null,
        'guideCount' => $guideStats['count'],
        'guideBytes' => $guideStats['bytes'],
        'favoritesCount' => count($prefs['favorites']),
        'historyCount' => count($prefs['history']),
    ];
}
require __DIR__ . '/Views/settings.php';
