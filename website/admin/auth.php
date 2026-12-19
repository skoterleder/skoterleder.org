<?php
// Shared bootstrap for the admin dashboard: database connection and moderator check.
// Every file in admin/ must include this first.

require_once __DIR__ . '/../inc/database_config.php';
require_once __DIR__ . '/../vendor/autoload.php';

// The admin pages use PDO; the mysqli connection opened by database_config.php is not needed
if (isset($db) && $db instanceof mysqli) {
	$db->close();
}

try {
	$pdo = new \PDO('mysql:dbname=' . DATABASE . ';host=' . HOST . ';charset=utf8mb4', USER, PASSWORD, [
		\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
		\PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
	]);
} catch (\PDOException $e) {
	error_log('Admin: database connection failed: ' . $e->getMessage());
	http_response_code(503);
	exit('Databasen svarar inte.');
}

$auth = new \Delight\Auth\Auth($pdo);

function adminIsModerator(\Delight\Auth\Auth $auth): bool {
	return $auth->isLoggedIn() && $auth->hasAnyRole(
		\Delight\Auth\Role::MODERATOR,
		\Delight\Auth\Role::SUPER_MODERATOR,
		\Delight\Auth\Role::ADMIN,
		\Delight\Auth\Role::SUPER_ADMIN
	);
}

// Token that every state-changing request must send back (session is started by Delight\Auth)
function adminCsrfToken(): string {
	if (empty($_SESSION['admin_csrf'])) {
		$_SESSION['admin_csrf'] = bin2hex(random_bytes(32));
	}
	return $_SESSION['admin_csrf'];
}

function adminCheckCsrf(?string $token): bool {
	return !empty($_SESSION['admin_csrf']) && is_string($token) && hash_equals($_SESSION['admin_csrf'], $token);
}

header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
