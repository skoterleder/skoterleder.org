<?php
include_once 'database_config.php';
require_once __DIR__ . '/preview-limits.php';

$zoom   = isset($_GET['zoom'])   ? (int)$_GET['zoom']   : 8;
$lat    = isset($_GET['lat'])    ? (float)$_GET['lat']  : 65;
$lng    = isset($_GET['lng'])    ? (float)$_GET['lng']  : 18;
$height = isset($_GET['height']) ? max(1, (int)$_GET['height']) : 600;
$width  = isset($_GET['width'])  ? max(1, (int)$_GET['width'])  : 800;

previewStart($zoom);

$imgUrl1 = SERVERADRESS."image/?zoom=$zoom&lat=$lat&lng=$lng&height=$height&width=$width";

$printZoomIn = SERVERADRESS."print/?zoom=".($zoom+1)."&lat=$lat&lng=$lng&height=".($height*2)."&width=".($width*2);
$printZoomOut = SERVERADRESS."print/?zoom=".($zoom-1)."&lat=$lat&lng=$lng&height=".(int)($height/2)."&width=".(int)($width/2);

$page_size = "landscape";
if ($width/$height < 1) $page_size = "portrait";

// Escape urls for HTML output
$imgUrl1 = htmlspecialchars($imgUrl1, ENT_QUOTES, 'UTF-8');
$printZoomIn = htmlspecialchars($printZoomIn, ENT_QUOTES, 'UTF-8');
$printZoomOut = htmlspecialchars($printZoomOut, ENT_QUOTES, 'UTF-8');

?>
<!DOCTYPE html>
<html lang="se">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=2.0, user-scalable=yes" />
		<meta name="robots" content="noindex, nofollow" />
		<title>Förhandsgranska utskrift</title>
		<link rel="stylesheet" href="/css/skoterleder.css?v=20261230" />
		<style type="text/css">
			body {padding: 0;	margin: 0; height: 100%;
				background: #fff;}
			html { height: 100%;}
			.wrap { display: inline-block; width: 100%;	height: 100%;}
			.menu { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
			.menu .btn { margin: 0; }
			@media screen {
				body {margin: 10px;}
				img { margin:8px 0 0 4px; border: 1px solid var(--line);
					max-height:92%; max-width:95%; }
			}
			@media print {
				@page {size:<?=$page_size ?>;}
				.wrap { display:block; }
				.menu, .dontprint{ display:none;}
				img { height:99%; }
			}
		</style>
		</head>
	<body>
		<div class='wrap'>
			<div class='menu'>
				<span>Zoom: <?=$zoom?></span>
				<span><?=previewZoomLinks($printZoomIn, $printZoomOut, $zoom, $width, $height)?></span>
				<span><?=$width?> x <?=$height?> pixlar</span>
				<a href="javascript:window.print()" class='btn primary'>Skriv ut</a>
				<a href="javascript:window.close()" class='btn secondary'>Stäng</a>
			</div>
			<img src="<?=$imgUrl1?>" >
		</div>
		<script src="../js/visit.js?v=20261214"></script>
	</body>
</html>
