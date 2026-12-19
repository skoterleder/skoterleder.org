<?php
// Managers (förvaltare) of a verified trail area, handled by the managers themselves.
//
// GET  ?id=                                  managers and open invitations (managers and moderators only) -> JSON
// POST op=invite, id, email                  invite a colleague by e-mail -> JSON
// POST op=cancel, id, invite_id              withdraw an invitation -> JSON
// POST op=remove, id, user_id                remove a manager (also yourself), never the last one -> JSON
// GET  ?accept=<token>                       page where the invited person accepts
// POST accept=<token>                        accepts: the logged-in account becomes a manager

require_once __DIR__ . '/trailarea-lib.php';

const INVITE_DAYS = 14;
const MAX_OPEN_INVITES = 10;      // per area
const MAX_INVITES_PER_DAY = 20;   // per account

$token = (string)($_REQUEST['accept'] ?? '');
if ($token !== '') {
	acceptPage($token);
}

[$pdo, $auth] = taConnect();
$user = taUser($auth);
if (!$user) taFail('Du behöver vara inloggad.', 401);

try {
	$id = (int)($_REQUEST['id'] ?? 0);
	$area = taLoadArea($pdo, $id);
	if (!$area || (int)$area['status'] !== 1 || $area['type'] !== TA_TYPE_TRAIL) taFail('Området finns inte.', 404);
	if (!taCanManage($pdo, $area, $user)) taFail('Bara områdets förvaltare kan se och ändra vilka som förvaltar det.', 403);

	if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
		taJson(['status' => 'ok', 'managers' => managers($pdo, $id, $user), 'invites' => openInvites($pdo, $id)]);
	}

	requirePost();
	$op = (string)($_POST['op'] ?? '');

	if ($op === 'invite') {
		$email = trim((string)($_POST['email'] ?? ''));
		if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 250) taFail('Fyll i en giltig e-postadress.');

		$stmt = $pdo->prepare('SELECT COUNT(*) FROM trail_area_invites WHERE invited_by = ? AND createtime > NOW() - INTERVAL 1 DAY');
		$stmt->execute([$user['id']]);
		if (!$user['moderator'] && (int)$stmt->fetchColumn() >= MAX_INVITES_PER_DAY) {
			taFail('Du har skickat många inbjudningar idag. Försök igen i morgon.', 429);
		}
		if (count(openInvites($pdo, $id)) >= MAX_OPEN_INVITES) {
			taFail('Det finns redan ' . MAX_OPEN_INVITES . ' inbjudningar som inte är besvarade. Ta bort någon först.');
		}

		$newToken = newRandomHash();
		$pdo->prepare('INSERT INTO trail_area_invites (area_id, email, token, invited_by) VALUES (?, ?, ?, ?)')
			->execute([$id, $email, $newToken, $user['id']]);
		mailInvite($area, $user, $email, $newToken);
		taJson(['status' => 'ok']);
	}

	if ($op === 'cancel') {
		$pdo->prepare('DELETE FROM trail_area_invites WHERE id = ? AND area_id = ? AND accepted_at IS NULL')
			->execute([(int)($_POST['invite_id'] ?? 0), $id]);
		taJson(['status' => 'ok']);
	}

	if ($op === 'remove') {
		$userId = (int)($_POST['user_id'] ?? 0);
		$list = managers($pdo, $id, $user);
		$names = array_column($list, 'name', 'user_id');
		if (!isset($names[$userId])) taFail('Kontot förvaltar inte området.');
		if (count($list) === 1 && !$user['moderator']) {
			taFail('Området måste ha minst en förvaltare. Bjud in någon annan först, eller kontakta en moderator.');
		}
		$pdo->beginTransaction();
		$pdo->prepare('DELETE FROM trail_area_managers WHERE area_id = ? AND user_id = ?')->execute([$id, $userId]);
		taSnapshot($pdo, $id, $user, 'manager', 'Förvaltare borttagen: ' . $names[$userId]);
		$pdo->commit();
		taJson(['status' => 'ok']);
	}

	taFail('Ogiltigt anrop.');
} catch (\PDOException $e) {
	error_log('trailarea-managers: ' . $e->getMessage());
	taFail('Databasfel, försök igen senare.', 500);
}

// The area's managers. Only names are shown, never the accounts' e-mail addresses.
function managers(\PDO $pdo, int $areaId, array $user): array {
	$stmt = $pdo->prepare('SELECT m.user_id, u.username, m.added FROM trail_area_managers m
		LEFT JOIN users u ON u.id = m.user_id WHERE m.area_id = ? ORDER BY m.added');
	$stmt->execute([$areaId]);
	$rows = [];
	foreach ($stmt->fetchAll() as $row) {
		$userId = (int)$row['user_id'];
		$name = trim((string)$row['username']);
		$rows[] = ['user_id' => $userId, 'name' => $name !== '' ? $name : 'Användare ' . $userId,
			'added' => substr((string)$row['added'], 0, 10), 'self' => $userId === $user['id']];
	}
	return $rows;
}

function openInvites(\PDO $pdo, int $areaId): array {
	$stmt = $pdo->prepare('SELECT id, email, createtime FROM trail_area_invites
		WHERE area_id = ? AND accepted_at IS NULL AND createtime > NOW() - INTERVAL ' . INVITE_DAYS . ' DAY ORDER BY id');
	$stmt->execute([$areaId]);
	return array_map(fn($r) => ['id' => (int)$r['id'], 'email' => $r['email'], 'sent' => substr((string)$r['createtime'], 0, 10)],
		$stmt->fetchAll());
}

function mailInvite(array $area, array $user, string $email, string $token): void {
	$link = SERVERADRESS . 'inc/trailarea-managers.php?accept=' . $token;
	$mail = '<html><body>
	<p>Hej!</p>
	<p>' . taEsc($user['name']) . ' har bjudit in dig att förvalta ledområdet <b>' . taEsc($area['name']) . '</b>
	för ' . taEsc($area['org_name']) . ' på skoterleder.org.</p>
	<p>Som förvaltare kan du ändra områdets uppgifter, till exempel beskrivning, ledavgift, länkar och gränserna på kartan.</p>
	<p>Öppna länken inom ' . INVITE_DAYS . ' dagar för att tacka ja: <a href="' . taEsc($link) . '">' . taEsc($link) . '</a></p>
	<p>Har du inget konto på skoterleder.org kan du skapa ett gratis först.</p>
	<p>Känner du inte igen det här kan du bortse från mejlet.</p>
	<p>Med vänliga hälsningar<br><a href="' . taEsc(SERVERADRESS) . '">Skoterleder.org</a></p>
</body></html>';
	sendMail($email, 'Inbjudan att förvalta ' . $area['name'] . ' på skoterleder.org', $mail, false);
}

function acceptPage(string $token): void {
	header('Content-Type: text/html; charset=utf-8');
	header('X-Robots-Tag: noindex');
	[$pdo, $auth] = taConnect();
	$user = taUser($auth);
	$invite = null;
	if (preg_match('/^[0-9a-f]{32}$/', $token) === 1) {
		$stmt = $pdo->prepare('SELECT i.*, i.createtime < NOW() - INTERVAL ' . INVITE_DAYS . ' DAY AS expired
			FROM trail_area_invites i WHERE i.token = ?');
		$stmt->execute([$token]);
		$invite = $stmt->fetch() ?: null;
	}
	$area = $invite ? taLoadArea($pdo, (int)$invite['area_id']) : null;
	$areaUrl = $area ? '/trailarea/' . rawurlencode($area['slug']) : '/';

	if (!$invite || !$area || (int)$area['status'] !== 1) {
		$text = '<p>Inbjudan finns inte längre.</p>';
	} elseif ($invite['accepted_at'] !== null) {
		$text = '<p>Inbjudan är redan använd.</p>';
	} elseif ((int)$invite['expired'] === 1) {
		$text = '<p>Inbjudan är för gammal. Den gäller i ' . INVITE_DAYS . ' dagar. Be den som bjöd in dig att skicka en ny.</p>';
	} elseif (!$user) {
		$text = '<p>Du är inbjuden att förvalta ledområdet <b>' . taEsc($area['name']) . '</b> på skoterleder.org.</p>
			<p><a href="/#!login">Logga in eller skapa ett konto</a> på skoterleder.org först, och öppna sedan länken i mejlet igen.</p>';
	} elseif ($_SERVER['REQUEST_METHOD'] === 'POST') {
		requirePost();
		$pdo->beginTransaction();
		$stmt = $pdo->prepare('UPDATE trail_area_invites SET accepted_at = NOW(), accepted_by = ? WHERE id = ? AND accepted_at IS NULL');
		$stmt->execute([$user['id'], $invite['id']]);
		if ($stmt->rowCount() === 1) {
			$pdo->prepare('INSERT IGNORE INTO trail_area_managers (area_id, user_id, added_by) VALUES (?, ?, ?)')
				->execute([$area['id'], $user['id'], $invite['invited_by']]);
			taSnapshot($pdo, (int)$area['id'], $user, 'manager', 'Ny förvaltare: ' . $user['name']);
		}
		$pdo->commit();
		$text = '<p><b>Klart!</b> Ditt konto förvaltar nu ledområdet <b>' . taEsc($area['name']) . '</b>.
			Gå till <a href="' . taEsc($areaUrl) . '">områdets sida</a> och välj <b>Ändra området</b> för att ändra uppgifterna.</p>';
	} elseif (taIsManager($pdo, (int)$area['id'], $user['id'])) {
		$text = '<p>Ditt konto förvaltar redan <a href="' . taEsc($areaUrl) . '">' . taEsc($area['name']) . '</a>.</p>';
	} else {
		$text = '<p>Du är inbjuden att förvalta ledområdet <b>' . taEsc($area['name']) . '</b> för '
			. taEsc($area['org_name']) . ' på skoterleder.org.</p>
			<p>Tackar du ja kan kontot <b>' . taEsc($user['name']) . '</b> ändra områdets uppgifter och gränser,
			och bjuda in fler. Alla ändringar sparas i en historik som alla kan se.</p>
			<form method="post"><input type="hidden" name="accept" value="' . taEsc($token) . '">
			<button type="submit">Tacka ja</button></form>';
	}

	echo '<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
		<title>Inbjudan till ledområde – Skoterleder.org</title>
		<style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px}
		button{font:inherit;padding:8px 18px;border-radius:6px;border:1px solid #1d3557;background:#1d3557;color:#fff;cursor:pointer}</style>
		</head><body><h1>Ledområde på skoterleder.org</h1>' . $text . '<p><a href="/">Till kartan</a></p></body></html>';
	exit;
}
