<?php
// Trail areas (Ledområden) as JSON.
//
// GET ?lat=&lng=              the nearest areas to that point, with distance in km (areas it is in first)
// GET ?lat=&lng=&mode=inside  the area that point is in (smallest if several), or null
// GET ?id=         one area with everything the edit form needs
// GET ?me=1        whether the visitor may create areas
// GET (nothing)    all areas with a polygon, for the map layer

require_once __DIR__ . '/trailarea-lib.php';

[$pdo, $auth] = taConnect();

const LIST_LIMIT = 10;

try {
	// May the visitor create areas? (logged in, or guest editing on a test server)
	if (isset($_GET['me'])) {
		taJson(['status' => 'ok', 'canCreate' => taEditor($auth) !== null]);
	}

	if (isset($_GET['id'])) {
		$area = taLoadArea($pdo, (int)$_GET['id']);
		$user = taEditor($auth);
		if (!$area || ((int)$area['status'] !== 1 && !($user['moderator'] ?? false))) taFail('Området finns inte.', 404);
		taJson(['status' => 'ok', 'area' => taPublicArea($pdo, $area, $user)]);
	}

	if (isset($_GET['lat'], $_GET['lng'])) {
		if (!taValidLatLng($_GET['lat'], $_GET['lng'])) taFail('Felaktig position.');
		$point = taPointWkt((float)$_GET['lat'], (float)$_GET['lng']);

		if (($_GET['mode'] ?? '') === 'inside') {
			// The area the point is in, for the button on the map. Smallest first, so a club's area
			// comes before a county that covers it.
			$stmt = $pdo->prepare('SELECT id, slug, name, km, verified, org_name FROM trail_areas
				WHERE type = \'' . TA_TYPE_TRAIL . '\' AND status = 1 AND polygon IS NOT NULL AND ST_Contains(polygon, ST_GeomFromText(?))
				ORDER BY ST_Area(polygon) LIMIT 1');
			$stmt->execute([$point]);
			$row = $stmt->fetch();
			taJson(['status' => 'ok', 'area' => $row ? listRow($row) : null]);
		}

		// The nearest areas; areas the point is inside come first, since the distance is to the area's marker
		$stmt = $pdo->prepare('SELECT id, slug, name, km, verified, org_name,
			ST_Distance_Sphere(point, ' . taPointSql() . ') AS distance,
			COALESCE(ST_Contains(polygon, ST_GeomFromText(?)), 0) AS inside
			FROM trail_areas WHERE type = \'' . TA_TYPE_TRAIL . '\' AND status = 1 ORDER BY inside DESC, distance LIMIT ' . LIST_LIMIT);
		$stmt->execute([$point, $point]);
		taJson(['status' => 'ok', 'areas' => array_map('listRow', $stmt->fetchAll())]);
	}

	$rows = $pdo->query('SELECT id, slug, name, km, fee_type, verified, org_name, ST_AsGeoJSON(polygon) AS polygon_json
		FROM trail_areas WHERE type = \'' . TA_TYPE_TRAIL . '\' AND status = 1 AND polygon IS NOT NULL')->fetchAll();
	$areas = [];
	foreach ($rows as $row) {
		$polygon = taPolygonLatLngs($row['polygon_json']);
		if (!$polygon) continue;
		$areas[] = ['id' => (int)$row['id'], 'slug' => $row['slug'], 'name' => $row['name'],
			'km' => $row['km'] !== null ? (int)$row['km'] : null, 'fee_type' => $row['fee_type'],
			'org_name' => (int)$row['verified'] === 1 ? $row['org_name'] : null, 'polygon' => $polygon];
	}
	taJson(['status' => 'ok', 'areas' => $areas]);
} catch (\PDOException $e) {
	error_log('trailareas: ' . $e->getMessage());
	taFail('Databasfel.', 500);
}

function listRow(array $row): array {
	return [
		'id' => (int)$row['id'],
		'slug' => $row['slug'],
		'name' => $row['name'],
		'km' => $row['km'] !== null ? (int)$row['km'] : null,
		'org_name' => (int)$row['verified'] === 1 ? $row['org_name'] : null,
		'distance_km' => isset($row['distance']) ? round($row['distance'] / 1000, 1) : null,
		'inside' => !empty($row['inside']),
	];
}
