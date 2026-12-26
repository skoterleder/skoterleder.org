<?php
// Helpers for the app API in /api/: JSON responses and Bearer-token login.
// Tokens are random 64-char hex strings. Only their SHA-256 hash is stored, in app_tokens
// (see sql/2026-12-12-app_tokens.sql).
include_once __DIR__ . '/database_config.php';
include_once __DIR__ . '/functions.php';
require_once __DIR__ . '/../vendor/autoload.php';

// Tokens unused for this long stop working
const APP_TOKEN_MAX_IDLE_DAYS = 365;

function apiJson($data, $httpCode = 200) {
	http_response_code($httpCode);
	header('Content-Type: application/json; charset=utf-8');
	header('Cache-Control: no-store');
	echo json_encode($data, JSON_UNESCAPED_UNICODE);
	exit;
}

function apiError($message, $httpCode) {
	apiJson(array('status' => 'error', 'message' => $message), $httpCode);
}

function apiRequireMethod($method) {
	if (($_SERVER['REQUEST_METHOD'] ?? '') !== $method) {
		header('Allow: ' . $method);
		apiError('Fel anropsmetod.', 405);
	}
}

// REMOTE_ADDR is the visitor's IP on both servers: nginx on web2 sets it from CF-Connecting-IP
// (real_ip), and production is not behind Cloudflare. Never read CF-Connecting-IP here, because
// on production anyone can send that header and get around the login throttling.
function apiClientIp() {
	return $_SERVER['REMOTE_ADDR'] ?? '';
}

// Delight\Auth with the visitor's real IP, so login throttling is per user and not per Cloudflare node
function apiDelightAuth() {
	$pdo = new \PDO('mysql:dbname=' . DATABASE . ';host=localhost;charset=utf8mb4', USER, PASSWORD);
	return new \Delight\Auth\Auth($pdo, apiClientIp());
}

function apiTokenFromRequest() {
	$header = $_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
	if (preg_match('/^Bearer\s+([0-9a-f]{64})$/i', trim($header), $m)) return strtolower($m[1]);
	// Fallback in case a proxy strips the Authorization header
	$alt = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? '';
	if (preg_match('/^[0-9a-f]{64}$/i', trim($alt))) return strtolower(trim($alt));
	return null;
}

/** Creates a new token for the user and returns it in plain text (only time it exists unhashed). */
function apiCreateToken($userId, $device) {
	global $db;
	$token = bin2hex(random_bytes(32));
	$hash = hash('sha256', $token);
	$device = mb_substr(convert_UTF8($device), 0, 100);
	$stmt = $db->prepare('INSERT INTO app_tokens (user_id, token_hash, device, last_used) VALUES (?,?,?,NOW())');
	$stmt->bind_param('iss', $userId, $hash, $device);
	$stmt->execute();
	$stmt->close();
	return $token;
}

function apiRevokeToken($token) {
	global $db;
	$hash = hash('sha256', $token);
	$stmt = $db->prepare('DELETE FROM app_tokens WHERE token_hash = ?');
	$stmt->bind_param('s', $hash);
	$stmt->execute();
	$stmt->close();
}

/**
 * Returns the logged-in user as array(id, email, username), or stops with 401.
 * Users that are not in normal status (banned, locked etc.) are rejected.
 */
function apiRequireUser() {
	global $db;
	$token = apiTokenFromRequest();
	if ($token === null) apiError('Inte inloggad.', 401);

	$hash = hash('sha256', $token);
	$sql = 'SELECT u.id, u.email, u.username, u.status, t.id
		FROM app_tokens t JOIN users u ON u.id = t.user_id
		WHERE t.token_hash = ? AND t.last_used > NOW() - INTERVAL ? DAY';
	$stmt = $db->prepare($sql);
	$maxIdle = APP_TOKEN_MAX_IDLE_DAYS;
	$stmt->bind_param('si', $hash, $maxIdle);
	$stmt->execute();
	$stmt->bind_result($id, $email, $username, $status, $tokenId);
	$found = $stmt->fetch();
	$stmt->close();

	if (!$found) apiError('Inloggningen har gått ut. Logga in igen.', 401);
	if ((int)$status !== \Delight\Auth\Status::NORMAL) apiError('Kontot är spärrat.', 403);

	$stmt = $db->prepare('UPDATE app_tokens SET last_used = NOW() WHERE id = ?');
	$stmt->bind_param('i', $tokenId);
	$stmt->execute();
	$stmt->close();

	return array('id' => $id, 'email' => $email, 'username' => (string)$username);
}

// ---- Login via the browser (PKCE, same idea as OAuth 2.0 for native apps, RFC 7636) ----

const APP_REDIRECT_URI = 'skoterleder://auth';
const APP_CODE_LIFETIME = 300;	// seconds

function base64url($bin) {
	return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

/** Creates a one-time code bound to the app's PKCE challenge. Returns the code in plain text. */
function apiCreateAuthCode($userId, $challenge) {
	global $db;
	$code = bin2hex(random_bytes(32));
	$hash = hash('sha256', $code);
	$expires = time() + APP_CODE_LIFETIME;
	$stmt = $db->prepare('INSERT INTO app_auth_codes (user_id, code_hash, challenge, expires) VALUES (?,?,?,?)');
	$stmt->bind_param('issi', $userId, $hash, $challenge, $expires);
	$stmt->execute();
	$stmt->close();
	return $code;
}

/** Exchanges a code + verifier for a user id. The code is deleted, so it works only once. Returns null on failure. */
function apiRedeemAuthCode($code, $verifier) {
	global $db;
	$hash = hash('sha256', $code);
	$now = time();

	$stmt = $db->prepare('DELETE FROM app_auth_codes WHERE expires < ?');
	$stmt->bind_param('i', $now);
	$stmt->execute();
	$stmt->close();

	$stmt = $db->prepare('SELECT id, user_id, challenge FROM app_auth_codes WHERE code_hash = ?');
	$stmt->bind_param('s', $hash);
	$stmt->execute();
	$stmt->bind_result($id, $userId, $challenge);
	$found = $stmt->fetch();
	$stmt->close();
	if (!$found) return null;

	$stmt = $db->prepare('DELETE FROM app_auth_codes WHERE id = ?');
	$stmt->bind_param('i', $id);
	$stmt->execute();
	$stmt->close();

	if (!hash_equals($challenge, base64url(hash('sha256', $verifier, true)))) return null;
	return (int)$userId;
}
