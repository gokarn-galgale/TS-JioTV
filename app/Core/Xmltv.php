<?php
declare(strict_types=1);

function xmlText(string $value): string
{
    $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', '', $value) ?? '';
    return htmlspecialchars($clean, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function xmltvTimestamp(int $epoch): string
{
    return (new DateTimeImmutable('@' . $epoch))
        ->setTimezone(new DateTimeZone('Asia/Kolkata'))
        ->format('YmdHis O');
}

function filterEpgChannels(array $channels, array $filters, int $limit = 40): array
{
    $favoriteLookup = !empty($filters['favorites']) ? array_flip($filters['favoriteIds'] ?? []) : null;
    $idFilter = [];
    if (!empty($filters['ids'])) {
        foreach ($filters['ids'] as $id) {
            if (preg_match('/^\d{1,10}$/D', $id)) {
                $idFilter[$id] = true;
            }
        }
    }
    $selected = [];
    $seen = [];
    foreach ($channels as $channel) {
        $id = (string)($channel['id'] ?? '');
        if (!preg_match('/^\d{1,10}$/D', $id) || isset($seen[$id])) {
            continue;
        }
        $lang = (string)($channel['lang'] ?? '');
        $genre = (string)($channel['genre'] ?? '');
        if (($favoriteLookup !== null && !isset($favoriteLookup[$id]))
            || ($idFilter && !isset($idFilter[$id]))
            || (($filters['lang'] ?? '') !== '' && strcasecmp($filters['lang'], $lang) !== 0)
            || (($filters['genre'] ?? '') !== '' && strcasecmp($filters['genre'], $genre) !== 0)
            || (!empty($filters['catchup']) && empty($channel['catchup']))) {
            continue;
        }
        $seen[$id] = true;
        $selected[] = $channel;
        if (count($selected) >= $limit) {
            break;
        }
    }
    return $selected;
}

function buildXmltv(array $channels, callable $guideLoader, int $days = 1): string
{
    $days = max(1, min(3, $days));
    $lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE tv SYSTEM "xmltv.dtd">',
        '<tv generator-info-name="TS-JioTV ReBorn" generator-info-url="https://github.com/mitthu786/TS-JioTV">',
    ];
    foreach ($channels as $channel) {
        $id = xmlText((string)$channel['id']);
        $name = xmlText((string)($channel['name'] ?? "Channel $id"));
        $lines[] = sprintf('  <channel id="%s">', $id);
        $lines[] = sprintf('    <display-name>%s</display-name>', $name);
        $logo = channelLogoUrl((string)($channel['logo'] ?? ''));
        if ($logo !== '') {
            $lines[] = sprintf('    <icon src="%s" />', xmlText($logo));
        }
        $lines[] = '  </channel>';
    }
    foreach ($channels as $channel) {
        $id = (string)$channel['id'];
        $xmlId = xmlText($id);
        $genre = (string)($channel['genre'] ?? '');
        $lang = (string)($channel['lang'] ?? '');
        for ($offset = 0; $offset < $days; $offset++) {
            $payload = $guideLoader($id, $offset);
            foreach ((array)($payload['epg'] ?? []) as $row) {
                if (!is_array($row) || !is_numeric($row['startEpoch'] ?? null) || !is_numeric($row['endEpoch'] ?? null)) {
                    continue;
                }
                $start = intdiv((int)$row['startEpoch'], 1000);
                $end = intdiv((int)$row['endEpoch'], 1000);
                if ($start <= 0 || $end <= $start) {
                    continue;
                }
                $title = xmlText((string)($row['showname'] ?? 'Program'));
                $lines[] = sprintf(
                    '  <programme start="%s" stop="%s" channel="%s">',
                    xmltvTimestamp($start),
                    xmltvTimestamp($end),
                    $xmlId
                );
                if ($lang !== '' && $lang !== 'Other') {
                    $lines[] = sprintf('    <title lang="%s">%s</title>', xmlText(strtolower($lang)), $title);
                } else {
                    $lines[] = sprintf('    <title>%s</title>', $title);
                }
                $desc = trim((string)($row['description'] ?? ''));
                if ($desc !== '') {
                    $lines[] = sprintf('    <desc>%s</desc>', xmlText($desc));
                }
                $category = trim((string)($row['showCategory'] ?? $genre));
                if ($category !== '' && $category !== 'Other') {
                    $lines[] = sprintf('    <category>%s</category>', xmlText($category));
                }
                $poster = programPoster($row);
                if ($poster !== '') {
                    $lines[] = sprintf('    <icon src="%s" />', xmlText($poster));
                }
                $lines[] = '  </programme>';
            }
        }
    }
    $lines[] = '</tv>';
    return implode("\n", $lines) . "\n";
}
