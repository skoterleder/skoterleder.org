<?php
// Page for one marker: /marker/?id=<id>  (nginx: location /marker/ -> inc/marker.php)
// The same page for visitors, Google and link previews. The map keeps its own marker box (#!marker/<id>/show);
// this page links there with "Visa på kartan".
require_once __DIR__ . '/kommun-lib.php';

$id = isset($_GET['id']) ? (int)$_GET['id'] : 0;

[$pdo] = taConnect();
$stmt = $pdo->prepare('SELECT status, title, description, name, createtime, updatetime, lat, lng, type, municipality, county
	FROM marker WHERE id = ?');
$stmt->execute([$id]);
$marker = $stmt->fetch();

// Removed and expired markers (status other than 1) are not shown, as on the map
if (!$marker || (int)$marker['status'] !== 1 || $marker['lat'] === null) {
	http_response_code(404);
	echo '404 - Markören hittades inte.';
	exit;
}

$lat = (float)$marker['lat'];
$lng = (float)$marker['lng'];
$type = (int)$marker['type'];
$typeInfo = TA_MARKER_TYPES[$type] ?? ['question.png', 'Markör'];
$title = trim((string)$marker['title']) ?: $typeInfo[1];
$description = trim((string)$marker['description']);
$municipality = trim((string)$marker['municipality']);
$county = trim((string)$marker['county']);
$pageUrl = SERVERADRESS . 'marker/?id=' . $id;
$mapUrl = SERVERADRESS . '#!marker/' . $id . '/show';

// Trail areas the marker is inside, smallest first.
// Add 'freeride' (and its wording) once friåkningsområden get their own pages.
$stmt = $pdo->prepare("SELECT name, slug FROM trail_areas
	WHERE status = 1 AND type = '" . TA_TYPE_TRAIL . "' AND polygon IS NOT NULL AND ST_Contains(polygon, POINT(?, ?))
	ORDER BY ST_Area(polygon)");
$stmt->execute([$lng, $lat]);
$areaLinks = [];
foreach ($stmt->fetchAll() as $area) {
	$areaLinks[] = '<a href="' . taEsc(SERVERADRESS . 'trailarea/' . rawurlencode($area['slug'])) . '">' . taEsc($area['name']) . '</a>';
}

// Kommun from the borders in the kommun table, with a link to its page. The Nominatim text above is the fallback.
$kommuner = kommunAt($pdo, $lat, $lng);
if (!$municipality && $kommuner) $municipality = $kommuner[0]['name'];

$stmt = $pdo->prepare('SELECT createtime, name, comment FROM comment WHERE identifier = ? AND status = 1 ORDER BY sort, id');
$stmt->execute([(string)$id]);
$comments = $stmt->fetchAll();

// Title with the place, so search results say where the marker is
$pageTitle = $title . ($municipality ? ' – ' . $municipality : '') . ' | Skoterleder.org';
$metaDescription = $description !== '' ? $description : $typeInfo[1] . ($municipality ? ' i ' . $municipality : '') . '.';
$metaDescription = preg_replace('/\s+/u', ' ', $metaDescription);
if (mb_strlen($metaDescription) > 200) $metaDescription = rtrim(mb_substr($metaDescription, 0, 197)) . '…';

$width = 500;
$height = 500;
$iconType = isset(TA_MARKER_TYPES[$type]) ? $type : "";
$ogImages = [markerOgImage(12, $lat, $lng, $height, $width, $iconType), markerOgImage(11, $lat, $lng, $height, $width, $iconType)];

// Link preview image as an absolute URL. tileImage() draws the image on every call, and this page is now
// seen by every visitor, so an image made in the last day is reused (same file name as tileImage() gives it).
function markerOgImage(int $zoom, float $lat, float $lng, int $height, int $width, $icon): string {
	$filename = $zoom . "-" . $lat . "-" . $lng . "-" . $height . "-" . $width . "-" . $icon . ".png";
	$file = IMGPATH . $filename;
	$path = (is_file($file) && filemtime($file) > time() - 86400) ? '/img/' . $filename : tileImage($zoom, $lat, $lng, $height, $width, $icon);
	return rtrim(SERVERADRESS, '/') . $path;
}
?>
<!DOCTYPE html>
<html lang="sv">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<title><?= taEsc($pageTitle) ?></title>
		<meta name="description" content="<?= taEsc($metaDescription) ?>" />
		<link rel="canonical" href="<?= taEsc($pageUrl) ?>" />
		<meta property="og:title" content="<?= taEsc($title) ?> | Skoterleder.org" />
		<meta property="og:type" content="website" />
		<meta property="og:url" content="<?= taEsc($pageUrl) ?>" />
		<?php foreach ($ogImages as $img): ?>
		<meta property="og:image" content="<?= taEsc($img) ?>" />
		<meta property="og:image:width" content="<?= $width ?>" />
		<meta property="og:image:height" content="<?= $height ?>" />
		<?php endforeach; ?>
		<meta property="og:site_name" content="Skoterleder.org" />
		<meta property="og:locale" content="sv_SE" />
		<meta property="og:description" content="<?= taEsc($metaDescription) ?>" />

		<link rel="stylesheet" href="/plugins/leaflet.1.7.1/leaflet.css" />
		<link rel="stylesheet" href="/css/skoterleder.css?v=20261221" />
		<script src="/plugins/leaflet.1.7.1/leaflet.js"></script>
		<script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js"></script>
	</head>
	<body>
		<div id="main-info" class="content-box">
			<div class="info">
				<div class="header">
					<h1><?= taEsc($title) ?></h1>
				</div>
				<div class="collapsdata about trailinfo markerinfo">
					<p class="markerType"><img src="/images/icons/<?= $typeInfo[0] ?>" alt="" width="20" height="20">
						<?= taEsc($typeInfo[1]) ?></p>

					<?php if ($description !== ''): ?>
						<p><?= nl2br(taEsc($description)) ?></p>
					<?php endif; ?>

					<p class="gray">Skapad av <?= taEsc($marker['name']) ?> <?= taEsc(substr((string)$marker['createtime'], 0, 10)) ?><?php
						if ($marker['updatetime']) echo ', ändrad ' . taEsc(substr((string)$marker['updatetime'], 0, 10)); ?>.</p>

					<div id="map" style="height: 300px;" data-lat="<?= $lat ?>" data-lng="<?= $lng ?>" data-zoom="12"
						data-icon="/images/icons/<?= $typeInfo[0] ?>" data-polygon="null"></div>
					<div class="trailarea-actions" style="margin-top: 10px;">
						<a href="<?= taEsc($mapUrl) ?>" class="biglink">Visa på kartan</a>
					</div>

					<?php if ($kommuner): ?>
						<p style="margin-top: 10px;">Markören finns i <?= implode(' eller ', array_map('kommunLink', $kommuner)) ?>
							i <?= taEsc($kommuner[0]['lan_name']) ?>.</p>
					<?php elseif ($municipality): ?>
						<p style="margin-top: 10px;">Markören finns i <?= taEsc($municipality) ?><?= $county ? ' i ' . taEsc($county) : '' ?>.</p>
					<?php endif; ?>
					<?php if ($areaLinks):
						$last = array_pop($areaLinks); ?>
						<p>Markören finns inom <?= $areaLinks ? 'ledområdena ' . implode(', ', $areaLinks) . ' och ' . $last : 'ledområdet ' . $last ?>.</p>
					<?php endif; ?>

					<h3><?= count($comments) === 1 ? '1 kommentar' : count($comments) . ' kommentarer' ?></h3>
					<?php foreach ($comments as $c): ?>
						<p class="gray"><?= taEsc($c['name']) ?>, <?= taEsc(substr((string)$c['createtime'], 0, 10)) ?></p>
						<p class="commettxt"><?= nl2br(taEsc($c['comment'])) ?></p>
					<?php endforeach; ?>

					<p class="gray">Markörer skapas av användare på skoterleder.org. Felaktigheter kan förekomma.</p>

				</div>
			</div>
		</div>
		<div id="grayout"></div>
		<script src="/js/trail.js?v=20261221"></script>
		<script src="/js/visit.js?v=20261214"></script>
	</body>
</html>
