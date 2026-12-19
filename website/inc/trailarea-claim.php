<?php
// "Är detta ert område?" – an organisation asks to manage a trail area.
//
// POST id, org_name, org_type, org_email, website, message   (logged in) -> JSON
//      Sends a confirmation link to org_email. A moderator then checks that the address belongs to the
//      organisation (for example that it is listed on their website) and approves the request in admin.
// GET  ?confirm=<token>    page with a button that confirms the e-mail address
// POST confirm=<token>     confirms it. The link is valid for CLAIM_LINK_DAYS days.

require_once __DIR__ . '/trailarea-lib.php';

$token = (string)($_REQUEST['confirm'] ?? '');
if ($token !== '') {
	confirmPage($token);
}

requirePost();
[$pdo, $auth] = taConnect();
$user = taUser($auth);
if (!$user) taFail('Du behöver vara inloggad för att skicka en förfrågan.', 401);

$id = (int)($_POST['id'] ?? 0);
$orgName = taCleanText($_POST['org_name'] ?? '', 150);
$orgType = (string)($_POST['org_type'] ?? '');
$orgEmail = trim((string)($_POST['org_email'] ?? ''));
$website = taCleanUrl($_POST['website'] ?? '');
$message = taCleanText($_POST['message'] ?? '', 2000);

if ($orgName === '') taFail('Fyll i organisationens namn.');
if (!isset(TA_ORG_TYPES[$orgType])) taFail('Välj vilken typ av organisation det är.');
if (!filter_var($orgEmail, FILTER_VALIDATE_EMAIL) || strlen($orgEmail) > 250) taFail('Fyll i en giltig e-postadress.');
if ($website === false) taFail('Webbadressen är inte giltig.');

try {
	$area = taLoadArea($pdo, $id);
	if (!$area || (int)$area['status'] !== 1 || $area['type'] !== TA_TYPE_TRAIL) taFail('Området finns inte.', 404);
	if ((int)$area['verified'] === 1) taFail('Området förvaltas redan av ' . $area['org_name'] . '. Kontakta en moderator om det är fel.');

	$stmt = $pdo->prepare('SELECT COUNT(*) FROM trail_area_claims WHERE user_id = ? AND createtime > NOW() - INTERVAL 1 DAY');
	$stmt->execute([$user['id']]);
	if ((int)$stmt->fetchColumn() >= 5) taFail('Du har skickat många förfrågningar idag. Försök igen i morgon.', 429);

	// An unconfirmed request whose link has expired doesn't block a new one
	$stmt = $pdo->prepare('SELECT 1 FROM trail_area_claims WHERE area_id = ? AND user_id = ?
		AND (status = 1 OR (status = 0 AND createtime > NOW() - INTERVAL ' . CLAIM_LINK_DAYS . ' DAY))');
	$stmt->execute([$id, $user['id']]);
	if ($stmt->fetchColumn()) taFail('Du har redan en förfrågan för området som väntar på en moderator.');

	$newToken = newRandomHash();
	$stmt = $pdo->prepare('INSERT INTO trail_area_claims (area_id, user_id, org_name, org_type, org_email, website, message, token)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
	$stmt->execute([$id, $user['id'], $orgName, $orgType, $orgEmail, $website !== '' ? $website : null, $message, $newToken]);
} catch (\PDOException $e) {
	error_log('trailarea-claim: ' . $e->getMessage());
	taFail('Databasfel, försök igen senare.', 500);
}

$link = SERVERADRESS . 'inc/trailarea-claim.php?confirm=' . $newToken;
$mail = '<html><body>
	<p>Hej!</p>
	<p>' . taEsc($user['name']) . ' har på skoterleder.org angett att <b>' . taEsc($orgName) . '</b> förvaltar
	ledområdet <b>' . taEsc($area['name']) . '</b>, och att den här e-postadressen hör till organisationen.</p>
	<p>Stämmer det? Bekräfta i så fall adressen här inom ' . CLAIM_LINK_DAYS . ' dagar: <a href="' . taEsc($link) . '">' . taEsc($link) . '</a></p>
	<p>När adressen är bekräftad kontrollerar en moderator att den hör till organisationen, till exempel att den
	står på er webbsida. Därefter kan bara organisationens konton ändra områdets uppgifter.</p>
	<p>Känner du inte igen det här kan du bortse från mejlet.</p>
	<p>Med vänliga hälsningar<br><a href="' . taEsc(SERVERADRESS) . '">Skoterleder.org</a></p>
</body></html>';
sendMail($orgEmail, 'Bekräfta att ' . $orgName . ' förvaltar ' . $area['name'], $mail, false);

taJson(['status' => 'ok']);

function confirmPage(string $token): void {
	header('Content-Type: text/html; charset=utf-8');
	header('X-Robots-Tag: noindex');
	$valid = preg_match('/^[0-9a-f]{32}$/', $token) === 1;
	[$pdo] = taConnect();
	$claim = null;
	if ($valid) {
		$stmt = $pdo->prepare('SELECT c.id, c.status, c.org_name, c.area_id, t.name AS area_name, t.slug,
			c.createtime < NOW() - INTERVAL ' . CLAIM_LINK_DAYS . ' DAY AS expired
			FROM trail_area_claims c JOIN trail_areas t ON t.id = c.area_id WHERE c.token = ?');
		$stmt->execute([$token]);
		$claim = $stmt->fetch() ?: null;
	}

	$text = '';
	$after = '';
	$showArea = false;
	if (!$claim) {
		$text = '<p>Länken är ogiltig eller för gammal.</p>';
	} elseif ((int)$claim['status'] === 0 && (int)$claim['expired'] === 1) {
		$text = '<p>Länken är för gammal. Den gäller i ' . CLAIM_LINK_DAYS . ' dagar. Skicka en ny förfrågan från ledområdets sida.</p>';
		$showArea = true;
	} elseif ($_SERVER['REQUEST_METHOD'] === 'POST') {
		requirePost();
		if ((int)$claim['status'] === 0) {
			$pdo->prepare('UPDATE trail_area_claims SET status = 1, confirmed_at = NOW() WHERE id = ? AND status = 0')->execute([$claim['id']]);
			$admin = '<html><body><p>' . taEsc($claim['org_name']) . ' har bekräftat sin e-postadress för ledområdet '
				. taEsc($claim['area_name']) . '. Förfrågan väntar under Att hantera i admin.</p>'
				. '<p><a href="' . taEsc(SERVERADRESS . 'admin/#hantera') . '">Öppna admin</a></p></body></html>';
			sendMail('', 'Ledområde att verifiera: ' . $claim['area_name'], $admin, false);
		}
		$text = '<p><b>Tack! E-postadressen är bekräftad.</b> En moderator går igenom förfrågan och hör av sig med ett mejl
			till kontot som skickade den.</p>';
		$after = afterApproval();
		$showArea = true;
	} elseif ((int)$claim['status'] >= 2) {
		$text = '<p>Förfrågan är redan hanterad av en moderator.</p>';
		$showArea = true;
	} elseif ((int)$claim['status'] === 1) {
		$text = '<p>E-postadressen är redan bekräftad. En moderator går igenom förfrågan.</p>';
		$after = afterApproval();
		$showArea = true;
	} else {
		$text = '<p>Någon har angett att <b>' . taEsc($claim['org_name']) . '</b> förvaltar ledområdet <b>'
			. taEsc($claim['area_name']) . '</b> på skoterleder.org, och att den här e-postadressen hör till organisationen.
			Stämmer det kan du bekräfta det här.</p>
			<form method="post"><input type="hidden" name="confirm" value="' . taEsc($token) . '">
			<button type="submit">Bekräfta</button></form>';
		$after = afterApproval();
		$showArea = true;
	}

	// The area on a map, view only
	$mapHtml = '';
	if ($showArea && ($area = taLoadArea($pdo, (int)$claim['area_id']))) {
		$polygon = taPolygonLatLngs($area['polygon_json']);
		$mapHtml = '<h2>' . taEsc($area['name']) . '</h2>
			<div id="map" data-polygon="' . taEsc(json_encode($polygon)) . '" data-lat="' . (float)$area['lat'] . '" data-lng="' . (float)$area['lng'] . '"></div>
			<p class="gray">Området som det ser ut nu. <a href="/trailarea/' . taEsc(rawurlencode($area['slug'])) . '">Visa ledområdets sida</a></p>
			<script src="/plugins/leaflet.1.7.1/leaflet.js"></script>
			<script>
			(function() {
				var div = document.getElementById("map");
				var latlngs = JSON.parse(div.dataset.polygon || "null");
				var map = L.map(div, {scrollWheelZoom: false});
				L.tileLayer("https://tiles.skoterleder.org/tiles/{z}/{x}/{y}.png", {maxZoom: 16, maxNativeZoom: 14,
					attribution: "&copy; <a href=\"https://openstreetmap.org\">OpenStreetMap</a> bidragsgivare, Imagery &copy; Skoterleder.org"}).addTo(map);
				if (latlngs && latlngs.length) {
					var area = L.polygon(latlngs, {fillOpacity: 0.2, color: "#d38356", fillColor: "#dfd743", weight: 2}).addTo(map);
					map.fitBounds(area.getBounds());
				} else {
					var pos = [parseFloat(div.dataset.lat), parseFloat(div.dataset.lng)];
					L.marker(pos).addTo(map);
					map.setView(pos, 9);
				}
			})();
			</script>';
	}

	echo '<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
		<title>Bekräfta ledområde – Skoterleder.org</title>
		<link rel="stylesheet" href="/plugins/leaflet.1.7.1/leaflet.css">
		<style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px}
		h2{font-size:1.2em;margin:24px 0 8px}
		ul{padding-left:20px}
		.gray{color:#666;font-size:.9em}
		#map{height:340px;border-radius:6px}
		button{font:inherit;padding:8px 18px;border-radius:6px;border:1px solid #1d3557;background:#1d3557;color:#fff;cursor:pointer}</style>
		</head><body><h1>Ledområde på skoterleder.org</h1>' . $text . $mapHtml . $after . '<p><a href="/">Till kartan</a></p></body></html>';
	exit;
}

// What the organisation can do once a moderator has approved the request
function afterApproval(): string {
	return '<h2>När förfrågan är godkänd</h2>
		<ul>
			<li>Kontot som skickade förfrågan blir förvaltare av området. Bara ni och skoterleder.org:s moderatorer kan då ändra det.</li>
			<li>Logga in på skoterleder.org, gå till ledområdets sida och välj <b>Ändra området</b>. Där kan ni ändra namn,
				beskrivning, ledavgift och medlemskap, länkar och områdets gränser på kartan.</li>
			<li>Ni kan själva bjuda in fler konton, till exempel andra i styrelsen, under <b>Förvaltare</b> på områdets sida.</li>
			<li>Alla ändringar sparas i en historik som alla kan se.</li>
		</ul>
		<p class="gray">Lederna på kartan ritas in av frivilliga i OpenStreetMap. Saknas eller är en led fel kan ni rätta den där,
			läs mer under <b>Förbättra kartan</b> i informationen på skoterleder.org.</p>';
}
