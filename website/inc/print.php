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
		<style type="text/css">
			body {padding: 0;	margin: 0; height: 100%;
				font-family: Georgia, Times New Roman, times-roman, georgia, serif;}
			html { height: 100%;}
			.wrap { display: inline-block; width: 100%;	height: 100%;}
			.button { color: black;	background-color: #D8D8D8; border-radius: 4px;
				text-decoration: none; margin: 0 7px; padding: 3px 14px; font-size: 1.1em; }
			@media screen {
				body {margin: 10px;}
				img { margin:8px 0 0 4px; padding:4px; border: solid #D0D0EE 1px;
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
				Zoom: <?=$zoom?> &nbsp;&nbsp;&nbsp; <?=previewZoomLinks($printZoomIn, $printZoomOut, $zoom, $width, $height)?> &nbsp;&nbsp;&nbsp;
				(<?=$width?> x <?=$height?> pixel)
				<a href="javascript:window.close()" class='button'>Stäng</a>
				<a href="javascript:window.print()" class='button'>Skriv ut</a>
			</div>
			<img src="<?=$imgUrl1?>" >
		</div>
		<script src="../js/visit.js?v=20261214"></script>
	</body>
</html>
