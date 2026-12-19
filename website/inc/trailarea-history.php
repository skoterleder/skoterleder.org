<?php
// History of a trail area (Ledområde) as JSON, newest first: GET ?id=
// Every saved version is public, like the area itself. Account ids and e-mail are never included.

require_once __DIR__ . '/trailarea-lib.php';

[$pdo, $auth] = taConnect();
$user = taUser($auth);

$id = (int)($_GET['id'] ?? 0);

try {
	$area = taLoadArea($pdo, $id);
	if (!$area || ((int)$area['status'] !== 1 && !($user['moderator'] ?? false))) taFail('Området finns inte.', 404);

	$stmt = $pdo->prepare('SELECT id, version, createtime, username, action, comment, name, description, trail_fee, fee_type, membership,
		link1, link2, link3, lat, lng, ST_AsGeoJSON(polygon) AS polygon_json
		FROM trail_area_history WHERE area_id = ? ORDER BY id DESC LIMIT 200');
	$stmt->execute([$id]);

	$versions = [];
	foreach ($stmt->fetchAll() as $row) {
		$row['id'] = (int)$row['id'];
		$row['version'] = (int)$row['version'];
		$row['lat'] = $row['lat'] !== null ? (float)$row['lat'] : null;
		$row['lng'] = $row['lng'] !== null ? (float)$row['lng'] : null;
		$row['polygon'] = taPolygonLatLngs($row['polygon_json']);
		unset($row['polygon_json']);
		$versions[] = $row;
	}

	// Everyone can see the history; only moderators can restore an old version
	taJson(['status' => 'ok', 'canRestore' => (bool)($user['moderator'] ?? false), 'version' => (int)$area['version'], 'versions' => $versions]);
} catch (\PDOException $e) {
	error_log('trailarea-history: ' . $e->getMessage());
	taFail('Databasfel.', 500);
}
