<?php
// Counts a page view for the visitor statistics (replaces Google Analytics). Called by js/visit.js
// with navigator.sendBeacon: POST page=<location.pathname>, path=<location.hash or a virtual page>.
// Stores no cookie and no IP address, see sql/2026-12-14-visits.sql.

include_once 'database_config.php';

http_response_code(204);

if ($_SERVER['REQUEST_METHOD'] !== 'POST') exit;

$agent = $_SERVER['HTTP_USER_AGENT'] ?? '';
if ($agent === '' || preg_match('/bot|crawl|spider|slurp|preview|headless|lighthouse/i', $agent)) exit;

// Make a short, anonymous page name: drop "#!" and "#", replace numbers (ids, coordinates) with "*"
function visitPath(string $page, string $path): string {
	$page = preg_replace('~[^a-z0-9/._-]~i', '', $page);
	if ($page === '' || $page === '/index.html') $page = '/';
	$path = ltrim(rawurldecode($path), '#!');
	// Keep the id of a marker or GPX track (views per marker), replace other numbers such as coordinates
	$keep = '';
	if (preg_match('~^(marker|track)/\d+~', $path, $m)) {
		$keep = $m[0];
		$path = substr($path, strlen($keep));
	}
	$path = $keep . preg_replace('~-?\d+(\.\d+)?~', '*', $path);
	$path = preg_replace('~[^\p{L}\p{N}/._*-]~u', '', $path);
	$full = $path === '' ? $page : $page . '#' . $path;
	return mb_substr($full, 0, 120);
}

// Turns a referrer URL into a source name: "Direkt", "Google", "Facebook" or the domain without www.
// Visits from our own site return null and are not counted as a source.
function visitSource(string $referrer): ?string {
	if ($referrer === '') return 'Direkt';
	$host = strtolower((string)parse_url($referrer, PHP_URL_HOST));
	if ($host === '') {
		// android-app://com.google.android.gm and similar
		return preg_match('~^android-app://([a-z0-9._-]+)~i', $referrer, $m) ? mb_substr('app: ' . $m[1], 0, 80) : 'Okänd';
	}
	$host = preg_replace('~^(www|m|l|lm)\.~', '', $host);
	$own = preg_replace('~^www\.~', '', strtolower((string)parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_HOST)));
	if ($host === $own || str_ends_with($host, '.skoterleder.org') || $host === 'skoterleder.org') return null;
	$known = [
		'~(^|\.)google\.~' => 'Google',
		'~(^|\.)(facebook\.com|fb\.com|fb\.me)$~' => 'Facebook',
		'~(^|\.)instagram\.com$~' => 'Instagram',
		'~(^|\.)bing\.com$~' => 'Bing',
		'~(^|\.)duckduckgo\.com$~' => 'DuckDuckGo',
		'~(^|\.)(t\.co|twitter\.com|x\.com)$~' => 'X/Twitter',
		'~(^|\.)youtube\.com$~' => 'YouTube',
	];
	foreach ($known as $pattern => $name) {
		if (preg_match($pattern, $host)) return $name;
	}
	return mb_substr($host, 0, 80);
}

$path = visitPath((string)($_POST['page'] ?? '/'), (string)($_POST['path'] ?? ''));
$mobile = preg_match('/Mobile|Android|iPhone|iPad/i', $agent) ? 1 : 0;
// iPads often present themselves as a Mac and are then counted as computers
$os = preg_match('/iPhone|iPad|iPod/i', $agent) ? 'ios' : (preg_match('/Android/i', $agent) ? 'android' : ($mobile ? 'other' : 'computer'));
$month = date('Y-m');

try {
	$stmt = $db->prepare('SELECT salt FROM visit_salt WHERE month = ?');
	$stmt->bind_param('s', $month);
	$stmt->execute();
	$salt = $stmt->get_result()->fetch_column();
	$stmt->close();

	if ($salt === null || $salt === false) {
		// First visit this month: new salt, forget the old ones
		$new = random_bytes(32);
		$stmt = $db->prepare('INSERT IGNORE INTO visit_salt (month, salt) VALUES (?, ?)');
		$stmt->bind_param('ss', $month, $new);
		$stmt->execute();
		$stmt->close();
		$stmt = $db->prepare('DELETE FROM visit_salt WHERE month <> ?');
		$stmt->bind_param('s', $month);
		$stmt->execute();
		$stmt->close();

		// Another request may have won the race, so read back the stored salt
		$stmt = $db->prepare('SELECT salt FROM visit_salt WHERE month = ?');
		$stmt->bind_param('s', $month);
		$stmt->execute();
		$salt = $stmt->get_result()->fetch_column();
		$stmt->close();
	}

	$visitor = substr(hash_hmac('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . $agent, $salt, true), 0, 8);

	try {
		$stmt = $db->prepare('INSERT INTO visit_visitor (day, visitor, mobile, os) VALUES (CURDATE(), ?, ?, ?) ON DUPLICATE KEY UPDATE views = views + 1, os = VALUES(os)');
		$stmt->bind_param('sis', $visitor, $mobile, $os);
	} catch (mysqli_sql_exception $e) {
		// 1054 = unknown column: sql/2026-12-29-visit-os.sql has not been run yet
		if ($e->getCode() !== 1054) throw $e;
		$stmt = $db->prepare('INSERT INTO visit_visitor (day, visitor, mobile) VALUES (CURDATE(), ?, ?) ON DUPLICATE KEY UPDATE views = views + 1');
		$stmt->bind_param('si', $visitor, $mobile);
	}
	$stmt->execute();
	$stmt->close();

	$stmt = $db->prepare('INSERT INTO visit_page (day, path) VALUES (CURDATE(), ?) ON DUPLICATE KEY UPDATE views = views + 1');
	$stmt->bind_param('s', $path);
	$stmt->execute();
	$stmt->close();

	if (!empty($_POST['first'])) {
		$source = visitSource((string)($_POST['ref'] ?? ''));
		if ($source !== null) {
			// Separate table (sql/2026-12-14-visit-source.sql); ignore errors until it exists
			try {
				$stmt = $db->prepare('INSERT INTO visit_source (day, source) VALUES (CURDATE(), ?) ON DUPLICATE KEY UPDATE visits = visits + 1');
				$stmt->bind_param('s', $source);
				$stmt->execute();
				$stmt->close();
			} catch (mysqli_sql_exception $e) {
				error_log('visit.php source: ' . $e->getMessage());
			}
		}
	}
} catch (mysqli_sql_exception $e) {
	error_log('visit.php: ' . $e->getMessage());
}
