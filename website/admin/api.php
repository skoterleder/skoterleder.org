<?php
// JSON endpoint for the admin dashboard (admin/index.php). Moderators only.
//
// GET  ?do=overview
// GET  ?do=markers|comments|gpx|users&q=...&filter=...&offset=0&limit=7
// GET  ?do=locations&days=7
// GET  ?do=visits&period=day|week|month
// GET  ?do=top&kind=sources|pages|markers&days=1|7|30
// GET  ?do=tiles
// GET  ?do=tileclients&filter=today|yesterday&offset=0&limit=7
// GET  ?do=trailclaims&filter=open|all
// GET  ?do=trailareas&filter=|open|verified|locked|hidden&q=...
// GET  ?do=trailhistory&filter=|fee   recent changes to trail areas (fee = trail fee or links changed)
// GET  ?do=trailreports&filter=open|fixed|rejected|all&q=...   reported trails; unconfirmed ones are never listed
// POST do=marker|comment, op=hide|restore|unflag, id, csrf
// POST do=trailarea, op=hide|unhide|lock|unlock|unverify, id, csrf
// POST do=trailclaim, op=approve|reject, id, message (optional, mailed to the applicant), csrf
// POST do=trailreport, op=fixed|rejected|reopen, id, message (optional, mailed to the reporter), csrf
// POST do=trailmanager, op=add (id = area, user = username or e-mail) | remove (id = area, user_id), csrf

require __DIR__ . '/auth.php';
require_once __DIR__ . '/../inc/trail-lib.php';

header('Content-Type: application/json; charset=utf-8');

function respond(array $data, int $code = 200): void {
	http_response_code($code);
	echo json_encode($data, JSON_UNESCAPED_UNICODE);
	exit;
}

if (!adminIsModerator($auth)) {
	respond(['status' => 'error', 'message' => 'Ingen behörighet.'], 403);
}

const MAX_LIMIT = 5000;

$do = $_REQUEST['do'] ?? '';

// Turns "hem|hemma bor" into OR groups of terms: (hem) OR (hemma AND bor), each matched with LIKE on $columns
function searchWhere(string $q, array $columns, array &$params): string {
	$groups = [];
	foreach (explode('|', $q) as $alt) {
		$terms = preg_split('/\s+/u', trim($alt), -1, PREG_SPLIT_NO_EMPTY);
		if (!$terms) continue;
		$ands = [];
		foreach ($terms as $term) {
			$like = '%' . addcslashes($term, '%_\\') . '%';
			$ors = [];
			foreach ($columns as $col) {
				$ors[] = "$col LIKE ?";
				$params[] = $like;
			}
			$ands[] = '(' . implode(' OR ', $ors) . ')';
		}
		$groups[] = '(' . implode(' AND ', $ands) . ')';
	}
	return $groups ? '(' . implode(' OR ', $groups) . ')' : '';
}

// Runs a paged list query and returns rows plus the total count
function pagedList(\PDO $pdo, string $select, string $from, array $where, array $params, string $order): array {
	$offset = max(0, (int)($_GET['offset'] ?? 0));
	$limit = min(MAX_LIMIT, max(1, (int)($_GET['limit'] ?? 7)));
	$whereSql = $where ? ' WHERE ' . implode(' AND ', $where) : '';

	$stmt = $pdo->prepare("SELECT COUNT(*) FROM $from$whereSql");
	$stmt->execute($params);
	$total = (int)$stmt->fetchColumn();

	$stmt = $pdo->prepare("SELECT $select FROM $from$whereSql ORDER BY $order LIMIT $limit OFFSET $offset");
	$stmt->execute($params);

	return ['status' => 'ok', 'total' => $total, 'offset' => $offset, 'rows' => $stmt->fetchAll()];
}

function scalar(\PDO $pdo, string $sql) {
	return $pdo->query($sql)->fetchColumn();
}

// Recount the visible comments on the marker or GPX track a comment belongs to
function recountComments(\PDO $pdo, string $identifier): void {
	if (ctype_digit($identifier)) {
		$stmt = $pdo->prepare('UPDATE marker SET comments = (SELECT COUNT(*) FROM comment WHERE identifier = ? AND status = 1) WHERE id = ?');
		$stmt->execute([$identifier, (int)$identifier]);
	} elseif (preg_match('/^(\d+)-track$/', $identifier, $m)) {
		$stmt = $pdo->prepare('UPDATE gpxtrack SET comments = (SELECT COUNT(*) FROM comment WHERE identifier = ? AND status = 1) WHERE id = ?');
		$stmt->execute([$identifier, (int)$m[1]]);
	}
}

// Deletes a GPX track for good: points, comment pins, comments on it (with their images) and the track row.
// Same steps as deleteAccountContent() in inc/accountdelete.php, for a single track.
function deleteGpxTrack(\PDO $pdo, \Delight\Auth\Auth $auth, int $id): void {
	$stmt = $pdo->prepare('SELECT trackname FROM gpxtrack WHERE id = ?');
	$stmt->execute([$id]);
	$name = $stmt->fetchColumn();
	if ($name === false) {
		respond(['status' => 'error', 'message' => 'Spåret finns inte.'], 404);
	}

	$identifier = $id . '-track';
	$stmt = $pdo->prepare('SELECT id, filename FROM comment WHERE identifier = ?');
	$stmt->execute([$identifier]);
	$images = [];
	foreach ($stmt->fetchAll() as $row) {
		// Comment images are saved by postcomment.php as <id>-<width>-<filename> in UPLOADPATH
		if ($row['filename'] !== null && $row['filename'] !== '' && UPLOADPATH !== '') {
			foreach ([5000, 600] as $width) {
				$images[] = rtrim(UPLOADPATH, '/') . '/' . $row['id'] . '-' . $width . '-' . basename($row['filename']);
			}
		}
	}

	$pdo->beginTransaction();
	$pdo->prepare('DELETE FROM comment WHERE identifier = ?')->execute([$identifier]);
	$pdo->prepare('DELETE FROM gpxpoint WHERE trackid = ?')->execute([$id]);
	$pdo->prepare('DELETE FROM gpxwaypoint WHERE trackid = ?')->execute([$id]);
	$pdo->prepare('DELETE FROM gpxtrackgeo WHERE trackid = ?')->execute([$id]);
	$pdo->prepare('DELETE FROM gpxtrack WHERE id = ?')->execute([$id]);
	$pdo->commit();

	foreach ($images as $file) {
		if (is_file($file)) @unlink($file);
	}
	error_log(sprintf('Admin: user %d deleted GPX track %d "%s"', $auth->getUserId(), $id, $name));
	respond(['status' => 'ok']);
}

try {
	if ($_SERVER['REQUEST_METHOD'] === 'POST') {
		if (!adminCheckCsrf($_POST['csrf'] ?? null)) {
			respond(['status' => 'error', 'message' => 'Sidan är för gammal, ladda om den.'], 403);
		}
		$id = (int)($_POST['id'] ?? 0);
		$op = $_POST['op'] ?? '';
		if (in_array($do, ['trailarea', 'trailclaim', 'trailmanager'], true)) {
			trailAreaPost($pdo, $auth, $do, $op, $id);
		}
		if ($do === 'trailreport') {
			trailReportPost($pdo, $auth, $op, $id);
		}
		if ($do === 'gpx' && $op === 'delete' && $id > 0) {
			deleteGpxTrack($pdo, $auth, $id);
		}
		$table = ['marker' => 'marker', 'comment' => 'comment'][$do] ?? null;
		$set = ['hide' => 'status = -1', 'restore' => 'status = 1', 'unflag' => 'flag = 0'][$op] ?? null;
		if (!$table || !$set || $id <= 0) {
			respond(['status' => 'error', 'message' => 'Ogiltigt anrop.'], 400);
		}

		$stmt = $pdo->prepare("UPDATE $table SET $set WHERE id = ?");
		$stmt->execute([$id]);

		if ($table === 'comment' && $op !== 'unflag') {
			$stmt = $pdo->prepare('SELECT identifier FROM comment WHERE id = ?');
			$stmt->execute([$id]);
			$identifier = $stmt->fetchColumn();
			if ($identifier !== false) recountComments($pdo, (string)$identifier);
		}

		error_log(sprintf('Admin: user %d set %s %d: %s', $auth->getUserId(), $table, $id, $op));
		respond(['status' => 'ok']);
	}

	$q = trim((string)($_GET['q'] ?? ''));
	$filter = $_GET['filter'] ?? '';
	$params = [];
	$where = [];

	switch ($do) {
		case 'overview':
			$week = "NOW() - INTERVAL 7 DAY";
			$counts = [
				'markers'         => scalar($pdo, 'SELECT COUNT(*) FROM marker WHERE status = 1'),
				'markersNew'      => scalar($pdo, "SELECT COUNT(*) FROM marker WHERE status = 1 AND createtime > $week"),
				'markersFlagged'  => scalar($pdo, 'SELECT COUNT(*) FROM marker WHERE flag = 1 AND status = 1'),
				'commentsNew'     => scalar($pdo, "SELECT COUNT(*) FROM comment WHERE status = 1 AND createtime > $week"),
				'commentsFlagged' => scalar($pdo, 'SELECT COUNT(*) FROM comment WHERE flag = 1 AND status = 1'),
				'gpxNew'          => scalar($pdo, "SELECT COUNT(*) FROM gpxtrack WHERE status = 'new'"),
				'usersNew'        => scalar($pdo, 'SELECT COUNT(*) FROM users WHERE registered > UNIX_TIMESTAMP() - 7 * 86400'),
				'appUsers'        => scalar($pdo, 'SELECT COUNT(DISTINCT user_id) FROM app_tokens WHERE last_used > NOW() - INTERVAL 30 DAY'),
				'activeNow'       => scalar($pdo, 'SELECT COUNT(DISTINCT identifier) FROM location WHERE time > NOW() - INTERVAL 15 MINUTE'),
			];
			$counts = array_map('intval', $counts);
			// The visit tables come with sql/2026-12-14-visits.sql; show "–" until it has been run
			try {
				$counts['visitorsToday'] = (int)scalar($pdo, 'SELECT COUNT(*) FROM visit_visitor WHERE day = CURDATE()');
				$counts['viewsToday'] = (int)scalar($pdo, 'SELECT IFNULL(SUM(views), 0) FROM visit_visitor WHERE day = CURDATE()');
				// The visitor codes change every month, so someone seen before and after the 1st counts twice
				$counts['visitors30'] = (int)scalar($pdo, 'SELECT COUNT(DISTINCT visitor) FROM visit_visitor WHERE day > CURDATE() - INTERVAL 30 DAY');
			} catch (\PDOException $e) {
				$counts['visitorsToday'] = $counts['viewsToday'] = $counts['visitors30'] = null;
			}
			// Comes with sql/2026-12-25-trail-reports.sql
			try {
				$counts['trailReports'] = (int)scalar($pdo, 'SELECT COUNT(*) FROM trail_report WHERE status = 1');
			} catch (\PDOException $e) {
				$counts['trailReports'] = null;
			}
			respond(['status' => 'ok', 'counts' => $counts]);

		case 'markers':
			if ($filter === 'flagged') $where[] = 'flag = 1 AND status = 1';
			elseif ($filter === 'new') $where[] = 'status = 1 AND createtime > NOW() - INTERVAL 7 DAY';
			elseif ($filter === 'removed') $where[] = 'status < 0';
			elseif ($filter === 'all') $where[] = '1 = 1';
			else $where[] = 'status = 1';
			if ($q !== '') {
				if (ctype_digit($q)) {
					$where[] = 'id = ?';
					$params[] = (int)$q;
				} else {
					$where[] = searchWhere($q, ['title', 'description', 'name', 'email'], $params);
				}
			}
			respond(pagedList($pdo,
				'id, title, description, name, email, type, status, flag, count, comments, lat, lng, createtime, updatetime',
				'marker', $where, $params, 'IFNULL(updatetime, createtime) DESC, id DESC'));

		case 'comments':
			if ($filter === 'flagged') $where[] = 'flag = 1 AND status = 1';
			elseif ($filter === 'new') $where[] = 'status = 1 AND createtime > NOW() - INTERVAL 7 DAY';
			elseif ($filter === 'removed') $where[] = 'status <> 1';
			elseif ($filter === 'all') $where[] = '1 = 1';
			else $where[] = 'status = 1';
			// Category from the identifier: "123" = marker, "123-track" = GPX track, anything else = info page
			$cat = $_GET['cat'] ?? '';
			if ($cat === 'marker') $where[] = "identifier REGEXP '^[0-9]+$'";
			elseif ($cat === 'track') $where[] = "identifier REGEXP '^[0-9]+-track$'";
			elseif ($cat === 'info') $where[] = "identifier NOT REGEXP '^[0-9]+(-track)?$'";
			if ($q !== '') {
				$where[] = searchWhere($q, ['comment', 'name', 'email', 'title'], $params);
			}
			respond(pagedList($pdo,
				'id, identifier, title, url, comment, name, email, status, flag, flagmessage, createtime',
				'comment', $where, $params, 'id DESC'));

		case 'gpx':
			if (in_array($filter, ['new', 'inprogress', 'done'], true)) {
				$where[] = 'status = ?';
				$params[] = $filter;
			}
			if ($q !== '') {
				$where[] = searchWhere($q, ['trackname', 'description', 'name', 'email'], $params);
			}
			respond(pagedList($pdo,
				'id, trackname, description, name, email, status, points, comments, created',
				'gpxtrack', $where, $params, 'id DESC'));

		case 'users':
			// Content per account is matched on e-mail, since markers, comments and tracks store the author's e-mail.
			// Both sides are converted to one collation, as the auth tables and the old tables may differ.
			$from = 'users u
				LEFT JOIN (SELECT CONVERT(email USING utf8mb4) COLLATE utf8mb4_unicode_ci AS email, COUNT(*) AS n FROM marker WHERE status = 1 GROUP BY 1) m ON m.email = CONVERT(u.email USING utf8mb4) COLLATE utf8mb4_unicode_ci
				LEFT JOIN (SELECT CONVERT(email USING utf8mb4) COLLATE utf8mb4_unicode_ci AS email, COUNT(*) AS n FROM comment WHERE status = 1 GROUP BY 1) c ON c.email = CONVERT(u.email USING utf8mb4) COLLATE utf8mb4_unicode_ci
				LEFT JOIN (SELECT CONVERT(email USING utf8mb4) COLLATE utf8mb4_unicode_ci AS email, COUNT(*) AS n FROM gpxtrack GROUP BY 1) g ON g.email = CONVERT(u.email USING utf8mb4) COLLATE utf8mb4_unicode_ci';
			if ($filter === 'content') $where[] = '(m.n > 0 OR c.n > 0 OR g.n > 0)';
			elseif ($filter === 'empty') $where[] = 'm.n IS NULL AND c.n IS NULL AND g.n IS NULL';
			elseif ($filter === 'unverified') $where[] = 'u.verified = 0';
			elseif ($filter === 'new') $where[] = 'u.registered > UNIX_TIMESTAMP() - 7 * 86400';
			elseif ($filter === 'app') $where[] = 'u.id IN (SELECT user_id FROM app_tokens WHERE last_used > NOW() - INTERVAL 30 DAY)';
			if ($q !== '') {
				$where[] = searchWhere($q, ['u.username', 'u.email'], $params);
			}
			$sorts = [
				'markers' => 'IFNULL(m.n, 0) DESC, u.id DESC',
				'comments' => 'IFNULL(c.n, 0) DESC, u.id DESC',
				'login' => 'u.last_login IS NULL, u.last_login DESC',
				'new' => 'u.id DESC',
			];
			$result = pagedList($pdo,
				'u.id, u.username, u.email, u.status, u.verified, FROM_UNIXTIME(u.registered) AS registered,
				FROM_UNIXTIME(u.last_login) AS last_login, IFNULL(m.n, 0) AS markers, IFNULL(c.n, 0) AS comments, IFNULL(g.n, 0) AS tracks',
				$from, $where, $params, $sorts[$_GET['sort'] ?? ''] ?? $sorts['new']);
			// Summary for the whole user table, to see how many accounts are actually used
			$result['summary'] = $pdo->query("SELECT COUNT(*) AS total, SUM(u.verified = 1) AS verified,
				SUM(u.last_login IS NULL OR u.last_login = 0) AS neverBack,
				SUM(m.n > 0 OR c.n > 0 OR g.n > 0) AS withContent,
				SUM(u.registered > UNIX_TIMESTAMP() - 30 * 86400) AS last30
				FROM $from")->fetch();
			respond($result);

		case 'visits':
			// Visitors are counted per salt month, so a visitor seen in two months is counted twice in a week that spans both
			$periods = [
				'day'   => ["DATE_FORMAT(day, '%Y-%m-%d')", 'CURDATE() - INTERVAL 30 DAY'],
				'week'  => ["DATE_FORMAT(day, '%x v%v')", 'CURDATE() - INTERVAL 26 WEEK'],
				'month' => ["DATE_FORMAT(day, '%Y-%m')", 'CURDATE() - INTERVAL 24 MONTH'],
			];
			[$label, $since] = $periods[$_GET['period'] ?? 'day'] ?? $periods['day'];
			try {
				// The os column comes with sql/2026-12-29-visit-os.sql. Rows from before it have os = NULL and are left out of the
				// device counts; a visitor code includes the browser, so each visitor has one device.
				$os = $pdo->query("SHOW COLUMNS FROM visit_visitor LIKE 'os'")->fetch() ? 'os' : 'NULL';
				$devices = "COUNT(DISTINCT IF($os = 'android', visitor, NULL)) AS android,
					COUNT(DISTINCT IF($os = 'ios', visitor, NULL)) AS ios,
					COUNT(DISTINCT IF($os = 'other', visitor, NULL)) AS other";
				$rows = $pdo->query("SELECT $label AS period, COUNT(DISTINCT visitor) AS visitors, SUM(views) AS views,
					COUNT(DISTINCT IF(mobile = 1, visitor, NULL)) AS mobile, $devices
					FROM visit_visitor WHERE day > $since GROUP BY period ORDER BY period")->fetchAll();
				$last30 = $pdo->query("SELECT MIN(IF($os IS NULL, NULL, day)) AS since, COUNT(DISTINCT visitor) AS visitors,
					COUNT(DISTINCT IF(mobile = 1, visitor, NULL)) AS mobile, $devices
					FROM visit_visitor WHERE day > CURDATE() - INTERVAL 30 DAY")->fetch();
				respond(['status' => 'ok', 'rows' => $rows, 'devices' => $last30]);
			} catch (\PDOException $e) {
				respond(['status' => 'error', 'message' => 'Besökstabellerna saknas. Kör sql/2026-12-14-visits.sql.'], 500);
			}

		case 'top':
			// Top lists for today (days=1), the last 7 or the last 30 days
			$days = in_array((int)($_GET['days'] ?? 30), [1, 7, 30], true) ? (int)$_GET['days'] : 30;
			// Same clock as inc/visit.php, which stores CURDATE()
			$since = $pdo->query('SELECT CURDATE() - INTERVAL ' . ($days - 1) . ' DAY')->fetchColumn();
			$kind = $_GET['kind'] ?? '';
			try {
				if ($kind === 'sources') {
					$stmt = $pdo->prepare('SELECT source AS name, SUM(visits) AS n FROM visit_source WHERE day >= ?
						GROUP BY source ORDER BY n DESC LIMIT 100');
					$stmt->execute([$since]);
					respond(['status' => 'ok', 'rows' => $stmt->fetchAll()]);
				}
				$stmt = $pdo->prepare('SELECT path, SUM(views) AS n FROM visit_page WHERE day >= ? GROUP BY path');
				$stmt->execute([$since]);
				$paths = $stmt->fetchAll(\PDO::FETCH_KEY_PAIR);
				if ($kind === 'pages') {
					// One row per kind of page: marker and track ids are collapsed to *
					$grouped = [];
					foreach ($paths as $path => $n) {
						$key = preg_replace('~#(marker|track)/\d+~', '#$1/*', $path);
						$grouped[$key] = ($grouped[$key] ?? 0) + (int)$n;
					}
					arsort($grouped);
					$rows = [];
					foreach (array_slice($grouped, 0, 100, true) as $name => $n) $rows[] = ['name' => $name, 'n' => $n];
					respond(['status' => 'ok', 'rows' => $rows]);
				}
				if ($kind === 'markers') {
					// Views per marker id, counted since inc/visit.php started keeping marker ids (2026-12-19)
					$views = [];
					foreach ($paths as $path => $n) {
						if (preg_match('~#marker/(\d+)~', $path, $m)) $views[(int)$m[1]] = ($views[(int)$m[1]] ?? 0) + (int)$n;
					}
					arsort($views);
					$views = array_slice($views, 0, 100, true);
					$titles = [];
					if ($views) {
						$ids = implode(',', array_map('intval', array_keys($views)));
						$titles = $pdo->query("SELECT id, title FROM marker WHERE id IN ($ids)")->fetchAll(\PDO::FETCH_KEY_PAIR);
					}
					$rows = [];
					foreach ($views as $id => $n) $rows[] = ['id' => $id, 'name' => $titles[$id] ?? ('#' . $id), 'n' => $n];
					respond(['status' => 'ok', 'rows' => $rows]);
				}
			} catch (\PDOException $e) {
				respond(['status' => 'error', 'message' => 'Besökstabellerna saknas.'], 500);
			}
			respond(['status' => 'error', 'message' => 'Okänd lista.'], 400);

		case 'tiles':
			// Filled by inc/tilestats.php on the production server; the tables may be missing elsewhere
			try {
				// Tile times are stored in Swedish local time by inc/tilestats.php; use PHP's clock, not the database's NOW()
				date_default_timezone_set('Europe/Stockholm');
				$t = [
					'hour' => date('Y-m-d H:i:00', strtotime('-60 minutes')),
					'today' => date('Y-m-d 00:00:00'),
					'day' => date('Y-m-d H:00:00', strtotime('-23 hours')),
					'week' => date('Y-m-d H:00:00', strtotime('-7 days +1 hour')),
					'minutes' => date('Y-m-d H:i:00', strtotime('-3 hours')),
					'date' => date('Y-m-d'),
					'zoom' => date('Y-m-d', strtotime('-6 days')),
				];
				$stmt = $pdo->prepare("SELECT
					(SELECT IFNULL(SUM(requests), 0) FROM tile_minute WHERE minute >= :hour) AS lastHour,
					(SELECT IFNULL(SUM(requests), 0) FROM tile_hour WHERE hour >= :today) AS today,
					(SELECT IFNULL(SUM(requests), 0) FROM tile_hour WHERE hour >= :day1) AS day,
					(SELECT IFNULL(SUM(bytes), 0) FROM tile_hour WHERE hour >= :day2) AS bytes,
					(SELECT IFNULL(SUM(blank), 0) FROM tile_hour WHERE hour >= :day3) AS blank,
					(SELECT IFNULL(SUM(cached), 0) FROM tile_hour WHERE hour >= :day4) AS cached,
					(SELECT COUNT(DISTINCT ip) FROM tile_client_day WHERE day = :date) AS clientsToday,
					(SELECT MAX(updated) FROM tile_logstate) AS updated");
				$stmt->execute(['hour' => $t['hour'], 'today' => $t['today'], 'day1' => $t['day'], 'day2' => $t['day'],
					'day3' => $t['day'], 'day4' => $t['day'], 'date' => $t['date']]);
				$kpi = $stmt->fetch();
				$stmt = $pdo->prepare("SELECT DATE_FORMAT(hour, '%Y-%m-%d %H:00') AS t, layer, requests FROM tile_hour WHERE hour >= ? ORDER BY hour");
				$stmt->execute([$t['week']]);
				$perHour = $stmt->fetchAll();
				$stmt = $pdo->prepare("SELECT DATE_FORMAT(minute, '%Y-%m-%d %H:%i') AS t, layer, requests FROM tile_minute WHERE minute >= ? ORDER BY minute");
				$stmt->execute([$t['minutes']]);
				$perMinute = $stmt->fetchAll();
				$stmt = $pdo->prepare('SELECT zoom, SUM(requests) AS requests FROM tile_zoom_day WHERE day >= ? GROUP BY zoom ORDER BY zoom');
				$stmt->execute([$t['zoom']]);
				$zoom = $stmt->fetchAll();
				respond(['status' => 'ok', 'now' => date('Y-m-d H:i'), 'kpi' => $kpi, 'perHour' => $perHour, 'perMinute' => $perMinute, 'zoom' => $zoom]);
			} catch (\PDOException $e) {
				respond(['status' => 'error', 'message' => 'Ingen tile-statistik här. Den finns på produktionsservern när sql/2026-12-14-tile-stats.sql är körd.'], 500);
			}

		case 'tileclients':
			date_default_timezone_set('Europe/Stockholm');
			$where[] = 'day = ?';
			$params[] = $filter === 'yesterday' ? date('Y-m-d', strtotime('-1 day')) : date('Y-m-d');
			if ($q !== '') {
				$where[] = searchWhere($q, ['ip', 'agent'], $params);
			}
			respond(pagedList($pdo, 'ip, agent, requests, bytes', 'tile_client_day', $where, $params, 'requests DESC'));

		case 'trailclaims':
			// Open: confirmed requests, and unconfirmed ones whose link is still valid
			$expired = '(c.status = 0 AND c.createtime < NOW() - INTERVAL ' . CLAIM_LINK_DAYS . ' DAY)';
			if ($filter !== 'all') $where[] = "(c.status = 1 OR (c.status = 0 AND NOT $expired))";
			$result = pagedList($pdo,
				"c.id, c.area_id, c.createtime, c.org_name, c.org_type, c.org_email, c.website, c.message, c.status, c.confirmed_at,
				c.handled_at, hu.username AS handled_by_name, $expired AS expired," . '
				t.name AS area_name, t.slug, t.verified, u.username, u.email AS user_email',
				'trail_area_claims c JOIN trail_areas t ON t.id = c.area_id LEFT JOIN users u ON u.id = c.user_id
					LEFT JOIN users hu ON hu.id = c.handled_by',
				$where, $params, 'c.status = 1 DESC, c.id DESC');
			respond($result);

		case 'trailreports':
			$where[] = ['fixed' => 'r.status = 2', 'rejected' => 'r.status = 3', 'all' => 'r.status > 0'][$filter] ?? 'r.status = 1';
			if ($q !== '') {
				$where[] = searchWhere($q, ['r.comment', 'r.name', 'r.email', 'r.kommun', 'r.trail_name'], $params);
			}
			$result = pagedList($pdo,
				'r.id, r.status, r.createtime, r.confirmed_at, r.reason, r.role, r.comment, r.name, r.email, r.way_ids, r.trail_name, r.length_m,
				r.lat, r.lng, r.kommun, r.gone_at, r.handled_at, r.note, u.username AS handled_by_name, ST_AsGeoJSON(r.line, 6) AS line,
				ST_AsGeoJSON(r.proposal, 6) AS proposal',
				'trail_report r LEFT JOIN users u ON u.id = r.handled_by', $where, $params, 'r.status = 1 DESC, r.id DESC');
			foreach ($result['rows'] as &$row) {
				$row['line'] = trReportLines($row['line']);
				$row['proposal'] = trLatLngs($row['proposal']);
				$row['way_ids'] = json_decode($row['way_ids'], true);
				$row['reason'] = TR_REASONS[$row['reason']] ?? $row['reason'];
				$row['role'] = TR_ROLES[$row['role']] ?? $row['role'];
			}
			unset($row);
			respond($result);

		case 'trailareas':
			if ($filter === 'open') $where[] = 't.status = 1 AND t.verified = 0 AND t.locked = 0';
			elseif ($filter === 'verified') $where[] = 't.verified = 1';
			elseif ($filter === 'locked') $where[] = 't.locked = 1';
			elseif ($filter === 'hidden') $where[] = 't.status <> 1';
			if ($q !== '') {
				$where[] = searchWhere($q, ['t.name', 't.description', 't.org_name'], $params);
			}
			$result = pagedList($pdo,
				't.id, t.type, t.slug, t.name, t.description, t.km, t.status, t.verified, t.locked, t.org_name, t.org_type, t.org_email,
				t.version, t.createtime, t.updated, cu.username AS created_by_name, uu.username AS updated_by_name,
				(SELECT COUNT(*) FROM trail_area_claims c WHERE c.area_id = t.id AND c.status IN (0, 1)) AS open_claims',
				'trail_areas t LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users uu ON uu.id = t.updated_by',
				$where, $params, 'IFNULL(t.updated, t.createtime) DESC, t.id DESC');
			// Managers per area on this page
			$ids = array_map(fn($r) => (int)$r['id'], $result['rows']);
			$managers = [];
			if ($ids) {
				$in = implode(',', $ids);
				foreach ($pdo->query("SELECT m.area_id, m.user_id, u.username, u.email FROM trail_area_managers m
					LEFT JOIN users u ON u.id = m.user_id WHERE m.area_id IN ($in) ORDER BY m.added") as $m) {
					$managers[(int)$m['area_id']][] = $m;
				}
			}
			foreach ($result['rows'] as &$row) {
				$row['managers'] = $managers[(int)$row['id']] ?? [];
			}
			unset($row);
			respond($result);

		case 'trailhistory':
			// Did the trail fee or the links change compared with the version before?
			$same = fn(string $col) => "COALESCE(h.$col, '') = COALESCE(p.$col, '')";
			$feeChanged = '(p.id IS NOT NULL AND NOT (' . $same('trail_fee') . ' AND ' . $same('fee_type') . ' AND ' . $same('membership') . '))';
			$linksChanged = '(p.id IS NOT NULL AND NOT (' . $same('link1') . ' AND ' . $same('link2') . ' AND ' . $same('link3') . '))';
			if ($filter === 'fee') $where[] = "($feeChanged OR $linksChanged)";
			if ($q !== '') {
				$where[] = searchWhere($q, ['t.name', 'h.username', 'h.comment'], $params);
			}
			respond(pagedList($pdo,
				"h.id, h.area_id, h.version, h.createtime, h.username, h.action, h.comment, h.trail_fee, h.fee_type, h.membership, h.link1, h.link2, h.link3,
				p.trail_fee AS prev_trail_fee, p.fee_type AS prev_fee_type, p.membership AS prev_membership, t.name AS area_name, t.slug, t.verified,
				$feeChanged AS fee_changed, $linksChanged AS links_changed",
				'trail_area_history h JOIN trail_areas t ON t.id = h.area_id
					LEFT JOIN trail_area_history p ON p.area_id = h.area_id AND p.version = h.version - 1',
				$where, $params, 'h.id DESC'));

		case 'locations':
			$days = min(365, max(1, (int)($_GET['days'] ?? 7)));
			// Coarse grid (0.1 degree) with the number of distinct visitors per cell
			$stmt = $pdo->prepare('SELECT ROUND(lat, 1) AS lat, ROUND(lng, 1) AS lng, COUNT(DISTINCT identifier) AS visitors
				FROM location WHERE time > NOW() - INTERVAL ? DAY GROUP BY ROUND(lat, 1), ROUND(lng, 1)
				ORDER BY visitors DESC LIMIT 3000');
			$stmt->execute([$days]);
			respond(['status' => 'ok', 'cells' => $stmt->fetchAll()]);
	}

	respond(['status' => 'error', 'message' => 'Okänt anrop.'], 400);
} catch (\PDOException $e) {
	error_log('Admin API: ' . $e->getMessage());
	respond(['status' => 'error', 'message' => 'Databasfel.'], 500);
}

// Moderator actions on trail areas (Ledområden). Every action is also written to the area's history.
function trailAreaPost(\PDO $pdo, \Delight\Auth\Auth $auth, string $do, string $op, int $id): void {
	$user = taUser($auth);
	if ($id <= 0) respond(['status' => 'error', 'message' => 'Ogiltigt anrop.'], 400);

	if ($do === 'trailclaim') {
		$stmt = $pdo->prepare('SELECT * FROM trail_area_claims WHERE id = ?');
		$stmt->execute([$id]);
		$claim = $stmt->fetch();
		if (!$claim || (int)$claim['status'] >= 2) respond(['status' => 'error', 'message' => 'Förfrågan finns inte eller är redan hanterad.'], 400);
		if ($op === 'approve' && (int)$claim['status'] !== 1) {
			respond(['status' => 'error', 'message' => 'Organisationen har inte bekräftat e-postadressen än.'], 400);
		}
		$areaId = (int)$claim['area_id'];
		$note = taCleanText($_POST['message'] ?? '', 2000);

		$pdo->beginTransaction();
		if ($op === 'approve') {
			$pdo->prepare('UPDATE trail_areas SET verified = 1, verified_at = NOW(), verified_by = ?, org_name = ?, org_type = ?, org_email = ?
				WHERE id = ?')->execute([$user['id'], $claim['org_name'], $claim['org_type'], $claim['org_email'], $areaId]);
			$pdo->prepare('INSERT IGNORE INTO trail_area_managers (area_id, user_id, added_by) VALUES (?, ?, ?)')
				->execute([$areaId, $claim['user_id'], $user['id']]);
			$pdo->prepare('UPDATE trail_area_claims SET status = 2, handled_at = NOW(), handled_by = ? WHERE id = ?')->execute([$user['id'], $id]);
			// Other open requests for the same area are no longer needed
			$pdo->prepare('UPDATE trail_area_claims SET status = 3, handled_at = NOW(), handled_by = ? WHERE area_id = ? AND status IN (0, 1)')
				->execute([$user['id'], $areaId]);
			taSnapshot($pdo, $areaId, $user, 'verify', 'Förvaltas av ' . $claim['org_name']);
		} elseif ($op === 'reject') {
			$pdo->prepare('UPDATE trail_area_claims SET status = 3, handled_at = NOW(), handled_by = ? WHERE id = ?')->execute([$user['id'], $id]);
		} else {
			$pdo->rollBack();
			respond(['status' => 'error', 'message' => 'Ogiltigt anrop.'], 400);
		}
		$pdo->commit();
		error_log(sprintf('Admin: user %d %s trail area claim %d', $user['id'], $op, $id));
		mailClaimant($pdo, $claim, $op === 'approve', $note);
		respond(['status' => 'ok']);
	}

	if ($do === 'trailmanager') {
		if ($op === 'add') {
			$who = trim((string)($_POST['user'] ?? ''));
			$stmt = $pdo->prepare('SELECT id FROM users WHERE username = ? OR email = ? LIMIT 2');
			$stmt->execute([$who, $who]);
			$found = $stmt->fetchAll(\PDO::FETCH_COLUMN);
			if (count($found) !== 1) respond(['status' => 'error', 'message' => 'Hittar inget konto med det namnet eller den e-postadressen.'], 400);
			$pdo->prepare('INSERT IGNORE INTO trail_area_managers (area_id, user_id, added_by) VALUES (?, ?, ?)')
				->execute([$id, (int)$found[0], $user['id']]);
		} elseif ($op === 'remove') {
			$pdo->prepare('DELETE FROM trail_area_managers WHERE area_id = ? AND user_id = ?')->execute([$id, (int)($_POST['user_id'] ?? 0)]);
		} else {
			respond(['status' => 'error', 'message' => 'Ogiltigt anrop.'], 400);
		}
		error_log(sprintf('Admin: user %d %s manager on trail area %d', $user['id'], $op, $id));
		respond(['status' => 'ok']);
	}

	$set = [
		'hide' => 'status = 0',
		'unhide' => 'status = 1',
		'lock' => 'locked = 1',
		'unlock' => 'locked = 0',
		'unverify' => 'verified = 0, verified_at = NULL, verified_by = NULL',
	][$op] ?? null;
	if (!$set) respond(['status' => 'error', 'message' => 'Ogiltigt anrop.'], 400);

	$pdo->beginTransaction();
	$pdo->prepare("UPDATE trail_areas SET $set WHERE id = ?")->execute([$id]);
	taSnapshot($pdo, $id, $user, $op);
	$pdo->commit();
	error_log(sprintf('Admin: user %d set trail area %d: %s', $user['id'], $id, $op));
	respond(['status' => 'ok']);
}

// Closes or reopens a report about a wrong trail, and tells the reporter when it is closed
function trailReportPost(\PDO $pdo, \Delight\Auth\Auth $auth, string $op, int $id): void {
	$status = ['fixed' => 2, 'rejected' => 3, 'reopen' => 1][$op] ?? null;
	if (!$status || $id <= 0) respond(['status' => 'error', 'message' => 'Ogiltigt anrop.'], 400);
	$note = taCleanText($_POST['message'] ?? '', 2000);

	if ($op === 'reopen') {
		$stmt = $pdo->prepare('UPDATE trail_report SET status = 1, handled_at = NULL, handled_by = NULL WHERE id = ? AND status IN (2, 3)');
		$stmt->execute([$id]);
	} else {
		// Only an open report, so two moderators don't both send a mail
		$stmt = $pdo->prepare('UPDATE trail_report SET status = ?, handled_at = NOW(), handled_by = ?, note = ? WHERE id = ? AND status = 1');
		$stmt->execute([$status, $auth->getUserId(), $note !== '' ? $note : null, $id]);
	}
	if ($stmt->rowCount() !== 1) respond(['status' => 'error', 'message' => 'Rapporten finns inte eller är redan hanterad.'], 400);
	error_log(sprintf('Admin: user %d set trail report %d: %s', $auth->getUserId(), $id, $op));

	if ($op !== 'reopen') {
		$stmt = $pdo->prepare('SELECT email, kommun, lat, lng FROM trail_report WHERE id = ?');
		$stmt->execute([$id]);
		$report = $stmt->fetch();
		if ($report['email']) {
			$link = SERVERADRESS . '#!map/14/' . (float)$report['lat'] . '/' . (float)$report['lng'];
			$place = $report['kommun'] ? ' i ' . taEsc($report['kommun']) : '';
			$text = $op === 'fixed'
				? '<p>Tack för din rapport om leden' . $place . '. Den är nu rättad i kartdatan och försvinner från kartan vid nästa uppdatering, oftast inom något dygn.</p>'
				: '<p>Tack för din rapport om leden' . $place . '. Vi har gått igenom den men inte ändrat något på kartan.</p>';
			if ($note !== '') $text .= '<p>Meddelande från moderatorn:<br>' . nl2br(taEsc($note)) . '</p>';
			$text .= '<p><a href="' . taEsc($link) . '">Visa platsen på kartan</a></p>';
			sendMail($report['email'], 'Din rapport om en skoterled är hanterad', trMail($text), false);
		}
	}
	respond(['status' => 'ok']);
}

// Tell the account that sent a trail area request whether it was approved
function mailClaimant(\PDO $pdo, array $claim, bool $approved, string $note): void {
	$stmt = $pdo->prepare('SELECT u.email, t.name, t.slug FROM users u JOIN trail_areas t ON t.id = ? WHERE u.id = ?');
	$stmt->execute([$claim['area_id'], $claim['user_id']]);
	$row = $stmt->fetch();
	if (!$row || !$row['email']) return;

	$areaLink = SERVERADRESS . 'trailarea/' . rawurlencode($row['slug']);
	$text = $approved
		? '<p>Er förfrågan är godkänd. ' . taEsc($claim['org_name']) . ' förvaltar nu ledområdet <b>' . taEsc($row['name'])
			. '</b>, och bara era konton kan ändra uppgifterna. Fler konton kan bjudas in under Förvaltare på områdets sida.</p>'
		: '<p>Er förfrågan om att förvalta ledområdet <b>' . taEsc($row['name']) . '</b> för ' . taEsc($claim['org_name'])
			. ' blev tyvärr inte godkänd.</p>';
	if ($note !== '') $text .= '<p>Meddelande från moderatorn:<br>' . nl2br(taEsc($note)) . '</p>';

	$mail = '<html><body><p>Hej!</p>' . $text
		. '<p><a href="' . taEsc($areaLink) . '">' . taEsc($row['name']) . ' på skoterleder.org</a></p>'
		. '<p>Med vänliga hälsningar<br><a href="' . taEsc(SERVERADRESS) . '">Skoterleder.org</a></p></body></html>';
	sendMail($row['email'], ($approved ? 'Godkänd: ' : 'Inte godkänd: ') . $claim['org_name'] . ' förvaltar ' . $row['name'], $mail, false);
}
