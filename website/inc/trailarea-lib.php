<?php
// Shared code for trail areas (Ledområden): database, editing rights, validation and history.
// Included by the inc/trailarea*.php endpoints, trailarea.php and admin/api.php.

require_once __DIR__ . '/database_config.php';
require_once __DIR__ . '/functions.php';
require_once __DIR__ . '/../vendor/autoload.php';

const TA_MAX_POINTS = 1000;          // corners in one polygon
const TA_MAX_SPAN_LAT = 8.0;         // degrees, roughly the size of the largest county
const TA_MAX_SPAN_LNG = 16.0;
const TA_MAX_EDITS_PER_HOUR = 30;    // per account, moderators excepted
// Days an organisation has to click the confirmation link in the claim e-mail
const CLAIM_LINK_DAYS = 7;

// Kinds of areas in trail_areas.type. Only ledområden are built so far; friåkningsområden are planned
// (simpler information, no managers or claims, comments instead) and will reuse the editor, history,
// page and layer code. Everything for ledområden filters on TA_TYPE_TRAIL.
const TA_TYPE_TRAIL = 'trail';
const TA_TYPE_FREERIDE = 'freeride';
const TA_TYPES = [TA_TYPE_TRAIL => 'Ledområde', TA_TYPE_FREERIDE => 'Friåkningsområde'];

// Trail fee choice in trail_areas.fee_type, with the text shown for it
const TA_FEE_TYPES = [
	'unknown' => 'Vet ej',
	'none' => 'Ingen ledavgift',
	'voluntary' => 'Frivillig ledavgift / ledstöd',
	'required' => 'Obligatorisk ledavgift',
];

const TA_ORG_TYPES = [
	'forening' => 'Förening',
	'kommun' => 'Kommun',
	'lansstyrelse' => 'Länsstyrelse',
	'foretag' => 'Företag',
	'annan' => 'Annan',
];

// Open PDO and Delight\Auth. The mysqli connection from database_config.php is not used here.
function taConnect(): array {
	global $db;
	if (isset($db) && $db instanceof mysqli) {
		$db->close();
		$db = null;
	}
	try {
		$pdo = new \PDO('mysql:dbname=' . DATABASE . ';host=' . HOST . ';charset=utf8mb4', USER, PASSWORD, [
			\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
			\PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
		]);
	} catch (\PDOException $e) {
		error_log('Trail areas: database connection failed: ' . $e->getMessage());
		taFail('Databasen svarar inte.', 503);
	}
	return [$pdo, new \Delight\Auth\Auth($pdo)];
}

function taJson(array $data, int $code = 200): void {
	http_response_code($code);
	header('Content-Type: application/json; charset=utf-8');
	header('Cache-Control: no-store');
	echo json_encode($data, JSON_UNESCAPED_UNICODE);
	exit;
}

function taFail(string $message, int $code = 400): void {
	taJson(['status' => 'error', 'message' => $message], $code);
}

function taEsc($s): string {
	return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
}

// The logged-in user, or null. The name is shown publicly in the history, so the e-mail is never used.
function taUser(\Delight\Auth\Auth $auth): ?array {
	if (!$auth->isLoggedIn()) return null;
	$id = (int)$auth->getUserId();
	$name = trim((string)$auth->getUsername());
	return [
		'id' => $id,
		'name' => $name !== '' ? $name : 'Användare ' . $id,
		'moderator' => $auth->hasAnyRole(
			\Delight\Auth\Role::MODERATOR,
			\Delight\Auth\Role::SUPER_MODERATOR,
			\Delight\Auth\Role::ADMIN,
			\Delight\Auth\Role::SUPER_ADMIN
		),
	];
}

function taLoadArea(\PDO $pdo, int $id): ?array {
	$stmt = $pdo->prepare('SELECT id, type, slug, name, description, trail_fee, fee_type, membership, km, status, verified, locked, version,
		org_name, org_type, link1, link2, link3, youtube, otherweb, hash, createtime, updated,
		ST_Latitude(point) AS lat, ST_Longitude(point) AS lng, ST_AsGeoJSON(polygon) AS polygon_json
		FROM trail_areas WHERE id = ?');
	$stmt->execute([$id]);
	$area = $stmt->fetch();
	return $area ?: null;
}

// Test servers only: define('TA_GUEST_EDIT', true); in database_config-define.php lets visitors who
// aren't logged in create and edit open trail areas, as "Gäst". Never set it in production.
function taGuestEdit(): bool {
	return defined('TA_GUEST_EDIT') && TA_GUEST_EDIT === true;
}

// The user for creating and editing areas: the logged-in user, or a guest when TA_GUEST_EDIT is on.
// Claims, managers and moderation always use taUser(), so they still need a real account.
function taEditor(\Delight\Auth\Auth $auth): ?array {
	$user = taUser($auth);
	if ($user || !taGuestEdit()) return $user;
	return ['id' => null, 'name' => 'Gäst', 'moderator' => false, 'guest' => true];
}

function taIsManager(\PDO $pdo, int $areaId, int $userId): bool {
	$stmt = $pdo->prepare('SELECT 1 FROM trail_area_managers WHERE area_id = ? AND user_id = ?');
	$stmt->execute([$areaId, $userId]);
	return (bool)$stmt->fetchColumn();
}

// open = every logged-in user may edit, verified = only the organisation's accounts, locked = only moderators
function taEditState(array $area): string {
	if ((int)$area['locked'] === 1) return 'locked';
	if ((int)$area['verified'] === 1) return 'verified';
	return 'open';
}

function taCanEdit(\PDO $pdo, array $area, ?array $user): bool {
	if (!$user) return false;
	if ($user['moderator']) return true;
	if ((int)$area['status'] !== 1) return false;
	$state = taEditState($area);
	if ($state === 'open') return true;
	if ($state === 'verified') return $user['id'] !== null && taIsManager($pdo, (int)$area['id'], $user['id']);
	return false;
}

// Who may invite and remove managers: the managers of a verified area, and moderators
function taCanManage(\PDO $pdo, array $area, ?array $user): bool {
	if (!$user) return false;
	if ($user['moderator']) return true;
	return (int)$area['verified'] === 1 && taIsManager($pdo, (int)$area['id'], $user['id']);
}

// GeoJSON polygon (lng, lat) to [[lat, lng], ...] without the closing corner
function taPolygonLatLngs(?string $geojson): ?array {
	if (!$geojson) return null;
	$data = json_decode($geojson, true);
	$ring = $data['coordinates'][0] ?? null;
	if (!is_array($ring) || count($ring) < 4) return null;
	array_pop($ring);
	return array_map(fn($c) => [round((float)$c[1], 6), round((float)$c[0], 6)], $ring);
}

// Marker types and their icons, as in js/skoterleder.js
const TA_MARKER_TYPES = [
	1 => ['snowmobile-green.png', 'Information om skoterled'],
	2 => ['information.png', 'Allmän information'],
	3 => ['treedown.png', 'Blockerad skoterled'],
	4 => ['caution.png', 'Varning, fara!'],
	5 => ['fixmap.png', 'Rapportera kartfel'],
	6 => ['parking.png', 'Skoterparkering'],
	7 => ['coffee.png', 'Servering för skoteråkare'],
	500 => ['fuel.png', 'Bensinstation tillgänglig med skoter'],
	501 => ['shelter.png', 'Vindskydd eller liknande'],
	502 => ['wildernesshut.png', 'Stuga tillgänglig med skoter'],
];
const TA_MARKER_LIMIT = 100;

// Visible markers inside an area's polygon, newest first. Both the polygon and POINT(lng, lat) are SRID 0
// with x = longitude, so the lat/lng columns are used instead of marker.point, which older markers lack.
// $polygon is [[lat, lng], ...] from taPolygonLatLngs; its bounding box cuts down the rows to test.
function taMarkersInArea(PDO $pdo, int $areaId, ?array $polygon): array {
	if (!$polygon) return [];
	$lats = array_column($polygon, 0);
	$lngs = array_column($polygon, 1);
	$stmt = $pdo->prepare('SELECT m.id, m.title, m.description, m.type, m.lat, m.lng, IFNULL(m.updatetime, m.createtime) AS changed
		FROM marker m JOIN trail_areas t ON t.id = ?
		WHERE m.status = 1 AND m.lat BETWEEN ? AND ? AND m.lng BETWEEN ? AND ?
			AND ST_Contains(t.polygon, POINT(m.lng, m.lat))
		ORDER BY changed DESC LIMIT ' . TA_MARKER_LIMIT);
	$stmt->execute([$areaId, min($lats), max($lats), min($lngs), max($lngs)]);
	return $stmt->fetchAll(PDO::FETCH_ASSOC);
}

// Marker list for trail area and kommun pages. $markers come with 'icon' (from TA_MARKER_TYPES), 'name' and 'summary'.
// Every marker is in the HTML, so search engines see them all; js/trail.js shows the first $first,
// adds "Visa fler" and sorts by date, name or type. $first = 0 shows all (kommun pages, for search engines).
const TA_LIST_FIRST = 10;

function taMarkerList(array $markers, int $first = TA_LIST_FIRST): string {
	if ($first <= 0) $first = count($markers);
	$typeOrder = array_flip(array_keys(TA_MARKER_TYPES));
	$html = '<p class="markerSort">Sortera: <a href="#" data-sort="date" class="selected">Senast ändrad</a>'
		. ' <a href="#" data-sort="name">Namn</a> <a href="#" data-sort="type">Typ</a></p>' . "\n";
	$html .= '<ul class="trailarea-markers" data-first="' . $first . '">' . "\n";
	foreach ($markers as $i => $m) {
		$type = (int)$m['type'];
		$html .= '<li data-name="' . taEsc(mb_strtolower($m['name'])) . '" data-type="' . ($typeOrder[$type] ?? 999)
			. '" data-typename="' . taEsc($m['icon'][1]) . '" data-icon="' . taEsc($m['icon'][0]) . '" data-changed="' . taEsc($m['changed']) . '"'
			. ($i >= $first ? ' class="hidden"' : '') . '>'
			. '<img src="/images/icons/' . taEsc($m['icon'][0]) . '" alt="" title="' . taEsc($m['icon'][1]) . '" width="20" height="20"> '
			. '<a href="/marker/?id=' . (int)$m['id'] . '">' . taEsc($m['name']) . '</a> '
			. '<span class="gray">' . taEsc(substr((string)$m['changed'], 0, 10)) . '</span>'
			. ($m['summary'] !== '' ? '<span class="markerSummary">' . taEsc($m['summary']) . '</span>' : '')
			. "</li>\n";
	}
	$html .= "</ul>\n";
	if (count($markers) > $first) {
		$html .= '<p><a href="#" class="showMoreMarkers">Visa fler (' . (count($markers) - $first) . ' till)</a></p>' . "\n";
	}
	return $html;
}

// The first sentence of a marker's description, up to a full stop or line break, for lists.
// Empty when it only repeats the title.
function taMarkerSummary(?string $description, string $title, int $max = 100): string {
	$text = trim((string)$description);
	if ($text === '') return '';
	$text = trim(preg_split('/\R/u', $text)[0]);
	if (preg_match('/^(.+?[.!?])(\s|$)/u', $text, $m)) $text = $m[1];
	if (mb_strlen($text) > $max) $text = rtrim(mb_substr($text, 0, $max - 1)) . '…';
	return mb_strtolower($text) === mb_strtolower(trim($title)) ? '' : $text;
}

// Text from a form: valid UTF-8, no control characters except line breaks and tabs, limited length
function taCleanText($value, int $max): string {
	$value = mb_convert_encoding((string)$value, 'UTF-8', 'UTF-8');
	$value = preg_replace('/[^\P{C}\n\t]/u', '', str_replace("\r\n", "\n", $value));
	return mb_substr(trim($value), 0, $max);
}

// A web address: empty, or http(s) with a host. Returns false when it is not a usable address.
function taCleanUrl($value) {
	$value = trim((string)$value);
	if ($value === '') return '';
	if (!preg_match('~^[a-z][a-z0-9+.-]*://~i', $value)) $value = 'https://' . $value;
	if (strlen($value) > 250 || !filter_var($value, FILTER_VALIDATE_URL)) return false;
	$scheme = strtolower((string)parse_url($value, PHP_URL_SCHEME));
	if (!in_array($scheme, ['http', 'https'], true) || !parse_url($value, PHP_URL_HOST)) return false;
	return $value;
}

function taValidLatLng($lat, $lng): bool {
	return is_numeric($lat) && is_numeric($lng) && abs((float)$lat) <= 90 && abs((float)$lng) <= 180;
}

// MySQL 8 reads SRID 4326 as "lat lng" unless told otherwise
function taPointSql(): string {
	return "ST_GeomFromText(?, 4326, 'axis-order=long-lat')";
}

function taPointWkt(float $lat, float $lng): string {
	return sprintf('POINT(%.6F %.6F)', $lng, $lat);
}

// Polygon from the form: JSON [[lat, lng], ...]. Returns WKT "POLYGON((lng lat, ...))" (SRID 0, as the
// column and the GPX server expect), null for no polygon, or an error message string prefixed with "!".
function taParsePolygon(\PDO $pdo, $json) {
	$json = trim((string)$json);
	if ($json === '' || $json === '[]') return null;
	$points = json_decode($json, true);
	if (!is_array($points)) return '!Ytan kunde inte läsas.';

	$ring = [];
	foreach ($points as $p) {
		if (!is_array($p) || count($p) < 2 || !taValidLatLng($p[0], $p[1])) return '!Ytan har felaktiga koordinater.';
		$ll = [round((float)$p[0], 6), round((float)$p[1], 6)];
		if ($ring && $ring[count($ring) - 1] === $ll) continue;
		$ring[] = $ll;
	}
	if (count($ring) > 1 && $ring[0] === $ring[count($ring) - 1]) array_pop($ring);
	if (count($ring) < 3) return '!Ytan behöver minst tre hörn.';
	if (count($ring) > TA_MAX_POINTS) return '!Ytan har för många hörn (högst ' . TA_MAX_POINTS . ').';

	$lats = array_column($ring, 0);
	$lngs = array_column($ring, 1);
	if (max($lats) - min($lats) > TA_MAX_SPAN_LAT || max($lngs) - min($lngs) > TA_MAX_SPAN_LNG) {
		return '!Ytan är för stor.';
	}

	$ring[] = $ring[0];
	$wkt = 'POLYGON((' . implode(',', array_map(fn($ll) => sprintf('%.6F %.6F', $ll[1], $ll[0]), $ring)) . '))';

	try {
		$stmt = $pdo->prepare('SELECT ST_IsValid(ST_GeomFromText(?))');
		$stmt->execute([$wkt]);
		if ((int)$stmt->fetchColumn() !== 1) return '!Ytans kanter korsar varandra. Flytta hörnen så att kanterna inte korsas.';
	} catch (\PDOException $e) {
		return '!Ytan är inte giltig.';
	}
	return $wkt;
}

function taSlugify(string $name): string {
	$slug = str_replace(['å', 'ä', 'ö', 'Å', 'Ä', 'Ö', 'é', 'É', 'ü', 'Ü'], ['a', 'a', 'o', 'a', 'a', 'o', 'e', 'e', 'u', 'u'], $name);
	$slug = strtolower($slug);
	$slug = preg_replace('/[^a-z0-9]+/', '-', $slug);
	$slug = trim($slug, '-');
	$slug = substr($slug, 0, 80);
	return $slug !== '' ? $slug : 'omrade';
}

function taUniqueSlug(\PDO $pdo, string $name): string {
	$base = taSlugify($name);
	$stmt = $pdo->prepare('SELECT 1 FROM trail_areas WHERE slug = ?');
	for ($n = 1; ; $n++) {
		$slug = $n === 1 ? $base : $base . '-' . $n;
		$stmt->execute([$slug]);
		if (!$stmt->fetchColumn()) return $slug;
	}
}

// Copy the area as it is now into the history
function taSnapshot(\PDO $pdo, int $areaId, ?array $user, string $action, string $comment = ''): void {
	$stmt = $pdo->prepare('INSERT INTO trail_area_history (area_id, version, user_id, username, action, comment,
		name, description, trail_fee, fee_type, membership, link1, link2, link3, youtube, otherweb, lat, lng, polygon)
		SELECT id, version, ?, ?, ?, ?, name, description, trail_fee, fee_type, membership, link1, link2, link3, youtube, otherweb,
		ST_Latitude(point), ST_Longitude(point), polygon FROM trail_areas WHERE id = ?');
	$stmt->execute([$user['id'] ?? null, $user['name'] ?? null, $action, mb_substr($comment, 0, 250), $areaId]);
}

function taTooManyEdits(\PDO $pdo, array $user): bool {
	if ($user['moderator']) return false;
	if ($user['id'] === null) {
		// Guests share one limit
		$count = $pdo->query('SELECT COUNT(*) FROM trail_area_history WHERE user_id IS NULL AND createtime > NOW() - INTERVAL 1 HOUR')->fetchColumn();
		return (int)$count >= TA_MAX_EDITS_PER_HOUR * 10;
	}
	$stmt = $pdo->prepare('SELECT COUNT(*) FROM trail_area_history WHERE user_id = ? AND createtime > NOW() - INTERVAL 1 HOUR');
	$stmt->execute([$user['id']]);
	return (int)$stmt->fetchColumn() >= TA_MAX_EDITS_PER_HOUR;
}

// Address of the GPX server, and the folder there that holds this site's area GPX files.
// Production and test share one GPX server, so the test site's files are kept in a folder of their own.
const TA_GPX_SERVER = 'https://gpx.skoterleder.org/';

function taIsProduction(): bool {
	$host = strtolower((string)parse_url(SERVERADRESS, PHP_URL_HOST));
	return $host === 'skoterleder.org' || $host === 'www.skoterleder.org';
}

function taGpxUrl(int $id, string $slug): string {
	return TA_GPX_SERVER . 'trailarea/' . (taIsProduction() ? '' : 'test/') . $id . '-' . rawurlencode($slug) . '.gpx';
}

// Tell the GPX server that an area got a new polygon, so it can make the area's GPX file and count km.
// The site's own address is sent along so the GPX server reports km back to the right database.
function taNotifyGpx(int $id, ?string $wkt, ?string $hash, string $slug): void {
	if (!$wkt || !$hash) return;
	$url = TA_GPX_SERVER . 'newpoly.php?' . http_build_query(
		['id' => $id, 'pj' => $wkt, 'hash' => $hash, 'slug' => $slug, 'site' => SERVERADRESS], '', '&', PHP_QUERY_RFC3986);
	$context = stream_context_create(['http' => [
		'method' => 'GET',
		'header' => ['Accept: */*', 'User-Agent: skoterleder-client/1.0'],
		'timeout' => 10,
		'ignore_errors' => true,
	]]);
	if (@file_get_contents($url, false, $context) === false) {
		$error = error_get_last();
		error_log('Trail areas: GPX server call failed for area ' . $id . ': ' . ($error['message'] ?? 'unknown'));
	}
}

// Public data for one area, used by the map and the area page
function taPublicArea(\PDO $pdo, array $area, ?array $user): array {
	return [
		'id' => (int)$area['id'],
		'slug' => $area['slug'],
		'name' => $area['name'],
		'description' => $area['description'] ?? '',
		'trail_fee' => $area['trail_fee'] ?? '',
		'fee_type' => $area['fee_type'] ?? 'unknown',
		'membership' => $area['membership'] ?? '',
		'link1' => $area['link1'] ?? '',
		'link2' => $area['link2'] ?? '',
		'link3' => $area['link3'] ?? '',
		'km' => $area['km'] !== null ? (int)$area['km'] : null,
		'lat' => $area['lat'] !== null ? round((float)$area['lat'], 6) : null,
		'lng' => $area['lng'] !== null ? round((float)$area['lng'], 6) : null,
		'polygon' => taPolygonLatLngs($area['polygon_json']),
		'version' => (int)$area['version'],
		'state' => taEditState($area),
		'org_name' => (int)$area['verified'] === 1 ? $area['org_name'] : null,
		'status' => (int)$area['status'],
		'canEdit' => taCanEdit($pdo, $area, $user),
		'loggedIn' => $user !== null,
	];
}

// ---- link previews (Facebook and others) ----

const TA_OG_WIDTH = 1200;   // 1.91:1, the size Facebook shows as a large preview
const TA_OG_HEIGHT = 630;

// Map images for link previews, centred on the area's marker with the border drawn on it.
// Zoom 11 or closer, so place names show; a large area simply doesn't fit. Returns absolute URLs,
// the first one is the default.
const TA_OG_ZOOMS = [11, 12];

function taOgImages(array $area, ?array $polygon): array {
	$urls = [];
	foreach (TA_OG_ZOOMS as $zoom) {
		$urls[] = taOgImage((float)$area['lat'], (float)$area['lng'], $zoom, $polygon);
	}
	return $urls;
}

function taOgImage(float $lat, float $lng, int $zoom, ?array $polygon): string {
	$lat = round($lat, 5);
	$lng = round($lng, 5);
	$path = tileImage($zoom, $lat, $lng, TA_OG_HEIGHT, TA_OG_WIDTH);

	if ($polygon) {
		$file = IMGPATH . basename($path);
		$image = @imagecreatefrompng($file);
		if ($image) {
			$cx = taTileX($lng, $zoom);
			$cy = taTileY($lat, $zoom);
			$points = [];
			foreach ($polygon as [$plat, $plng]) {
				$points[] = (int)round((taTileX($plng, $zoom) - $cx) * 256 + TA_OG_WIDTH / 2);
				$points[] = (int)round((taTileY($plat, $zoom) - $cy) * 256 + TA_OG_HEIGHT / 2);
			}
			imagealphablending($image, true);
			imagefilledpolygon($image, $points, imagecolorallocatealpha($image, 223, 215, 67, 95));
			imagesetthickness($image, 4);
			imagepolygon($image, $points, imagecolorallocate($image, 211, 131, 86));
			imagepng($image, $file);
			imagedestroy($image);
		}
	}
	return rtrim(SERVERADRESS, '/') . $path;
}

function taTileX(float $lng, int $zoom): float {
	return ($lng + 180) / 360 * pow(2, $zoom);
}

function taTileY(float $lat, int $zoom): float {
	return (1 - log(tan(deg2rad($lat)) + 1 / cos(deg2rad($lat))) / pi()) / 2 * pow(2, $zoom);
}

// Text for link previews: the start of the area's description, cut at a word, plus the trail length
function taOgDescription(array $area): string {
	$text = trim(preg_replace('/\s+/u', ' ', (string)$area['description']));
	$max = 220;
	if (mb_strlen($text) > $max) {
		$cut = mb_substr($text, 0, $max);
		// End at a whole sentence when there is a reasonably long one, else at a word
		$sentence = max((int)mb_strrpos($cut, '. '), (int)mb_strrpos($cut, '! '), (int)mb_strrpos($cut, '? '));
		if ($sentence >= 80) {
			$text = mb_substr($cut, 0, $sentence + 1);
		} else {
			$space = mb_strrpos($cut, ' ');
			$text = rtrim(mb_substr($cut, 0, $space ?: $max), ' ,.;:-') . '…';
		}
	}
	$parts = [];
	if ($text !== '') $parts[] = $text;
	if ($area['km']) $parts[] = 'Ca ' . (int)$area['km'] . ' km leder inritade på kartan.';
	if (!$parts) $parts[] = 'Ledområde på skoterleder.org: information, ledavgifter, karta och GPX-fil.';
	return implode(' ', $parts);
}

