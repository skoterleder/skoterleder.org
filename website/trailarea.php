<?php
// Public page for one trail area (Ledområde): /trailarea/<slug>  (nginx: try_files ... /trailarea.php)
require_once __DIR__ . '/inc/kommun-lib.php';

$parts = explode('/', trim(parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '', '/'));
$slug = $parts[1] ?? '';

[$pdo, $auth] = taConnect();
$user = taUser($auth);

$stmt = $pdo->prepare('SELECT id FROM trail_areas WHERE slug = ? AND type = ?');
$stmt->execute([$slug, TA_TYPE_TRAIL]);
$areaId = (int)$stmt->fetchColumn();
$area = $areaId ? taLoadArea($pdo, $areaId) : null;

if (!$area || ((int)$area['status'] !== 1 && !($user['moderator'] ?? false))) {
	http_response_code(404);
	echo '404 - Sidan hittades inte.';
	exit;
}

$id = (int)$area['id'];
$name = $area['name'];
$lat = (float)$area['lat'];
$lng = (float)$area['lng'];
$state = taEditState($area);
$canEdit = taCanEdit($pdo, $area, taEditor($auth));
// Managers of a verified area invite and remove colleagues themselves
$canManage = (int)$area['verified'] === 1 && taCanManage($pdo, $area, $user);
$polygon = taPolygonLatLngs($area['polygon_json']);

$width = 540;
$height = 130;
$imgUrl = tileImage(10, $lat, $lng, $height, $width);
$imgOG = taOgImages($area, $polygon);
$ogTitle = $name . ' – ledområde på skoterleder.org';
$ogDescription = taOgDescription($area);
$pageUrl = rtrim(SERVERADRESS, '/') . '/trailarea/' . rawurlencode($area['slug']);

function linkName(string $url): string {
	$host = strtolower((string)parse_url($url, PHP_URL_HOST));
	if (str_ends_with($host, 'facebook.com')) return 'Facebook';
	if (str_ends_with($host, 'instagram.com')) return 'Instagram';
	if (str_ends_with($host, 'youtube.com') || $host === 'youtu.be') return 'Youtube';
	return preg_replace('/^www\./', '', $host) ?: 'Webbsida';
}

// Only http(s) links from the database are shown; older rows may hold anything
$links = [];
foreach (['link1', 'link2', 'link3', 'youtube', 'otherweb'] as $key) {
	$url = taCleanUrl($area[$key] ?? '');
	if ($url) $links[] = $url;
}

$updated = $area['updated'] ?: $area['createtime'];
$markers = taMarkersInArea($pdo, $id, $polygon);
$kommuner = kommunForArea($pdo, $id);
// Markers for the area map (shown when the visitor ticks "Visa markörer på kartan")
$mapMarkers = [];
foreach ($markers as $i => $m) {
	$mt = TA_MARKER_TYPES[(int)$m['type']] ?? ['question.png', 'Markör'];
	$markers[$i]['icon'] = $mt;
	$markers[$i]['name'] = trim((string)$m['title']) ?: $mt[1];
	$markers[$i]['summary'] = taMarkerSummary($m['description'], $markers[$i]['name']);
	$mapMarkers[] = ['id' => (int)$m['id'], 'lat' => (float)$m['lat'], 'lng' => (float)$m['lng'],
		'icon' => '/images/icons/' . $mt[0], 'title' => $markers[$i]['name'], 'summary' => $markers[$i]['summary']];
}
?>
<!DOCTYPE html>
<html lang="sv">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<title>Skoterleder.org - <?= taEsc($name) ?></title>
		<meta property="og:title" content="<?= taEsc($ogTitle) ?>" />
		<meta property="og:type" content="website" />
		<meta property="og:url" content="<?= taEsc($pageUrl) ?>" />
		<?php foreach ($imgOG as $img): ?>
		<meta property="og:image" content="<?= taEsc($img) ?>" />
		<meta property="og:image:width" content="<?= TA_OG_WIDTH ?>" />
		<meta property="og:image:height" content="<?= TA_OG_HEIGHT ?>" />
		<meta property="og:image:alt" content="Karta över ledområdet <?= taEsc($name) ?>" />
		<?php endforeach; ?>
		<meta property="og:site_name" content="Skoterleder.org" />
		<meta property="og:locale" content="sv_SE" />
		<meta property="og:description" content="<?= taEsc($ogDescription) ?>" />
		<meta name="Description" content="<?= taEsc($ogDescription) ?>" />
		<link rel="canonical" href="<?= taEsc($pageUrl) ?>" />

		<link rel="stylesheet" href="/plugins/leaflet.1.7.1/leaflet.css" />
		<link rel="stylesheet" href="/css/skoterleder.css?v=20261221b" />
		<script src="/plugins/leaflet.1.7.1/leaflet.js"></script>
		<script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js"></script>
		<link rel="stylesheet" href="//maxcdn.bootstrapcdn.com/font-awesome/4.5.0/css/font-awesome.min.css">
	</head>
	<body>
		<div id="main-info" class="content-box">
			<div class="info">
				<div class="header">
					<h1><?= taEsc($name) ?></h1>
				</div>
				<div class="collapsdata about trailinfo" id="trailarea" data-id="<?= $id ?>" data-slug="<?= taEsc($area['slug']) ?>"
					data-can-edit="<?= $canEdit ? 1 : 0 ?>" data-logged-in="<?= $user ? 1 : 0 ?>">
					<p><img class="centerImg" src="<?= taEsc($imgUrl) ?>" alt=""></p>

					<?php if ((int)$area['status'] !== 1): ?>
						<p class="trailarea-state locked">Området är dolt och syns bara för moderatorer.</p>
					<?php endif; ?>
					<?php if ($state === 'verified'): ?>
						<p class="trailarea-state verified"><i class="fa fa-check-circle"></i>
							Uppgifterna förvaltas av <b><?= taEsc($area['org_name']) ?></b><?php
							$type = TA_ORG_TYPES[$area['org_type'] ?? ''] ?? '';
							if ($type) echo ' (' . taEsc(mb_strtolower($type)) . ')'; ?>.</p>
					<?php elseif ($state === 'locked'): ?>
						<p class="trailarea-state locked"><i class="fa fa-lock"></i> Området är låst av en moderator.</p>
					<?php else: ?>
						<p class="trailarea-state open">Uppgifterna är inlagda av användare på skoterleder.org.
							Alla inloggade kan rätta och komplettera dem.</p>
					<?php endif; ?>

					<?php if (trim((string)$area['description']) !== ''): ?>
						<h3>Information:</h3>
						<p><?= nl2br(taEsc($area['description'])) ?></p>
					<?php endif; ?>

					<?php if ($area['km']): ?>
						<p>Inom området finns ca <?= (int)$area['km'] ?> km leder inritade på kartan. Felaktigheter kan förekomma.</p>
					<?php endif; ?>

					<?php
					$feeType = isset(TA_FEE_TYPES[$area['fee_type'] ?? '']) ? $area['fee_type'] : 'unknown';
					$feeText = trim((string)$area['trail_fee']);
					$membership = trim((string)$area['membership']);
					?>
					<h3>Ledavgift:</h3>
					<p class="trailarea-fee fee-<?= $feeType ?>"><?= $feeType === 'unknown' ? 'Okänt om det finns en ledavgift.' : taEsc(TA_FEE_TYPES[$feeType]) ?></p>
					<?php if (($feeType !== 'unknown' || $feeText !== '' || $membership !== '') && $state !== 'verified'): ?>
						<p class="trailarea-warning"><i class="fa fa-exclamation-triangle"></i> Uppgifterna är inte bekräftade av
							organisationen. Kontrollera betalningsuppgifter på deras egen webbplats innan du betalar.</p>
					<?php endif; ?>
					<?php if ($feeText !== ''): ?>
						<p><?= nl2br(taEsc($feeText)) ?></p>
					<?php endif; ?>

					<?php if ($membership !== ''): ?>
						<h3>Medlemskap:</h3>
						<p><?= nl2br(taEsc($membership)) ?></p>
					<?php endif; ?>

					<?php if ($links): ?>
						<h3>Länkar:</h3>
						<ul>
							<?php foreach ($links as $url): ?>
								<li><a href="<?= taEsc($url) ?>" rel="noopener nofollow" target="_blank"><?= taEsc(linkName($url)) ?></a></li>
							<?php endforeach; ?>
						</ul>
					<?php endif; ?>

					<?php if ($polygon): ?>
						<p><a href="<?= taEsc(taGpxUrl($id, $area['slug'])) ?>">Ladda ner GPX fil över lederna i området</a><br>
							</p>
						<h3>Område:</h3>
					<?php endif; ?>
					<div id="map" style="height: <?= $polygon ? 400 : 250 ?>px;" data-lat="<?= $lat ?>" data-lng="<?= $lng ?>"
						data-polygon="<?= taEsc(json_encode($polygon)) ?>" data-markers="<?= taEsc(json_encode($mapMarkers)) ?>"></div>

					<?php if ($kommuner): ?>
						<p style="margin-top: 10px;">Området ligger i <?php
							$kLinks = array_map('kommunLink', $kommuner);
							$last = array_pop($kLinks);
							echo $kLinks ? implode(', ', $kLinks) . ' och ' . $last : $last; ?>.</p>
					<?php endif; ?>
					<p class="gray" style="margin-top: 10px;">Senast ändrad <?= taEsc(substr((string)$updated, 0, 10)) ?>.</p>

					<?php if ($markers): ?>
						<h3>Markörer i området:</h3>
						<p class="gray">Markörerna skapas av användare på skoterleder.org och har ingen koppling till
							<?= taEsc($name) ?>.</p>
						<?= taMarkerList($markers) ?>
						<p class="markerToggle"><label><input type="checkbox" class="showMarkers">
							Visa markörer på kartan (<?= count($mapMarkers) ?>)</label></p>
					<?php endif; ?>

					<p>OBS! Uppgifterna om området är skrivna av användare på skoterleder.org, och lederna är inritade av
						frivilliga i OpenStreetMap. Felaktigheter kan förekomma. Kontrollera avgifter och betalningsuppgifter
					på organisationens egen webbplats.</p>
					
					<div class="trailarea-actions">
						<?php if ($canEdit): ?>
							<a href="/#!trailarea/<?= $id ?>/edit" class="biglink">Ändra området</a>
						<?php elseif (!$user && $state === 'open'): ?>
							<a href="/#!login" class="biglink">Logga in för att ändra området</a>
						<?php endif; ?>
						<?php if ($canManage): ?>
							<a href="#" class="biglink showManagers">Förvaltare</a>
						<?php endif; ?>
						<a href="#" class="biglink showHistory">Visa historik</a>
						<?php if ($state !== 'verified'): ?>
							<a href="#" class="biglink showClaim">Är detta ert område?</a>
						<?php endif; ?>
						<?php if ($user['moderator'] ?? false): ?>
							<a href="/admin/#ledomraden" class="biglink">Moderera i admin</a>
						<?php endif; ?>
					</div>

					<?php if ($canManage): ?>
						<div class="trailarea-managers hidden">
							<h3>Förvaltare</h3>
							<p>De här kontona kan ändra området. Bjud in kollegor, till exempel andra i styrelsen,
								så får de ett mejl med en länk. Den gäller i två veckor.</p>
							<div class="managerList"></div>
							<form class="inviteForm">
								<p>E-postadress<br><input type="email" name="email" maxlength="250" required>
									<input type="submit" class="inputbutton" value="Bjud in"></p>
								<p class="inviteResult"></p>
							</form>
						</div>
					<?php endif; ?>

					<div class="trailarea-history hidden"></div>

					<?php if ($state !== 'verified'): ?>
						<div class="trailarea-claim hidden">
							<h3>Är detta ert område?</h3>
							<p>Förvaltar ni lederna i området, till exempel som skoterklubb, kommun eller länsstyrelse?
								Då kan ni ta över uppgifterna, så att bara era konton kan ändra dem.</p>
							<?php if (!$user): ?>
								<p><a href="/#!login">Logga in</a> först. Kontot du loggar in med blir ett av de konton som får ändra området.</p>
							<?php else: ?>
								<p>Vi skickar en länk till organisationens e-postadress. Använd en adress som står på er webbsida,
									så att en moderator kan se att den hör till er.</p>
								<form class="claimForm">
									<input type="hidden" name="id" value="<?= $id ?>">
									<p>Organisationens namn<br><input type="text" name="org_name" maxlength="150" required></p>
									<p>Typ<br><select name="org_type" required>
										<option value="">Välj…</option>
										<?php foreach (TA_ORG_TYPES as $value => $label): ?>
											<option value="<?= $value ?>"><?= taEsc($label) ?></option>
										<?php endforeach; ?>
									</select></p>
									<p>Organisationens e-postadress<br><input type="email" name="org_email" maxlength="250" required></p>
									<p>Webbsida där adressen står<br><input type="text" name="website" maxlength="250"></p>
									<p>Meddelande till moderatorn (frivilligt)<br><textarea name="message" rows="3" maxlength="2000"></textarea></p>
									<p><input type="submit" class="inputbutton" value="Skicka"></p>
									<p class="claimResult"></p>
								</form>
							<?php endif; ?>
						</div>
					<?php endif; ?>
					<a href="#" class="biglink returnLink">Åter till kartan</a>
				</div>
			</div>
		</div>
		<div id="grayout" class="returnLink"></div>
		<script src="/js/trail.js?v=20261221b"></script>
		<script src="/js/visit.js?v=20261214"></script>
	</body>
</html>
