<?php
// POST email, password, deletecontent (0/1), confirm ("RADERA") -> {"result": "ok" | error text}
// Called from radera-konto.html. The password is always asked for, so the page works both
// logged in and logged out (e.g. opened from the app or from the link in Google Play).
include_once __DIR__ . '/apiauth.php';	// database, functions.php, Delight with the visitor's real IP
include_once __DIR__ . '/accountdelete.php';
requirePost();

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function reply($msg) {
	echo json_encode(array('result' => $msg), JSON_UNESCAPED_UNICODE);
	exit;
}

$email = strtolower(trim(convert_UTF8($_POST['email'] ?? '')));
$password = convert_UTF8($_POST['password'] ?? '');
$deleteContent = ($_POST['deletecontent'] ?? '') === '1';
$confirm = trim((string)($_POST['confirm'] ?? ''));

if ($email === '' || $password === '') reply('Fyll i e-post och lösenord.');
if (mb_strtoupper($confirm) !== 'RADERA') reply('Skriv RADERA i rutan för att bekräfta.');

$auth = apiDelightAuth();

// Check the password through Delight, so the usual throttling of login attempts applies.
// EmailNotVerifiedException is only thrown after the password has been accepted, so
// accounts that were never confirmed can be deleted too.
$verified = true;
try {
	$auth->login($email, $password);
}
catch (\Delight\Auth\InvalidEmailException $e) { reply('Fel e-post eller lösenord.'); }
catch (\Delight\Auth\InvalidPasswordException $e) { reply('Fel e-post eller lösenord.'); }
catch (\Delight\Auth\EmailNotVerifiedException $e) { $verified = false; }
catch (\Delight\Auth\TooManyRequestsException $e) { reply('För många försök. Vänta en stund och försök igen.'); }
catch (\Delight\Auth\AuthError $e) {
	error_log('Account delete: login failed: ' . $e->getMessage());
	reply('Något gick fel på servern. Försök igen senare.');
}

try {
	if ($verified) {
		$userId = (int)$auth->getUserId();
		$userEmail = (string)$auth->getEmail();
	} else {
		$stmt = $db->prepare('SELECT id, email FROM users WHERE email = ?');
		$stmt->bind_param('s', $email);
		$stmt->execute();
		$stmt->bind_result($userId, $userEmail);
		$found = $stmt->fetch();
		$stmt->close();
		if (!$found) reply('Fel e-post eller lösenord.');
		$userId = (int)$userId;
	}

	$counts = deleteAccount($auth, $userId, $userEmail, $deleteContent);
} catch (\Throwable $e) {
	error_log('Account delete failed for user ' . ($userId ?? '?') . ': ' . $e->getMessage());
	reply('Något gick fel på servern, kontot är inte raderat. Försök igen senare.');
}

error_log(sprintf('Account deleted: user %d, %s content (markers %d, comments %d, tracks %d)',
	$userId, $deleteContent ? 'deleted' : 'anonymised', $counts['markers'], $counts['comments'], $counts['tracks']));

try {
	$auth->logOut();
	$auth->destroySession();
} catch (\Throwable $e) {
	// The account is already gone; a leftover session is harmless
}

reply('ok');
