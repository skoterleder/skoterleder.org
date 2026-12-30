<?php
include_once 'database_config.php';
require_once __DIR__ . '/preview-limits.php';

$zoom   = isset($_GET['zoom'])   ? (int)$_GET['zoom']   : 8;
$lat    = isset($_GET['lat'])    ? (float)$_GET['lat']  : 65;
$lng    = isset($_GET['lng'])    ? (float)$_GET['lng']  : 18;
$height = isset($_GET['height']) ? max(1, (int)$_GET['height']) : 400;
$width  = isset($_GET['width'])  ? max(1, (int)$_GET['width'])  : 660;
$type   = isset($_GET['type'])   ? (string)$_GET['type'] : "";
if (!preg_match('/^(\d{1,3}|l)$/', $type)) $type = "";	// Icon id or "l" only

previewStart($zoom);

$imgUrl1 = SERVERADRESS."image/?zoom=$zoom&lat=$lat&lng=$lng&width=$width&height=$height&.png";
$imgMapLink = SERVERADRESS."#map/$zoom/$lat/$lng";

$printZoomIn = SERVERADRESS."preview-image/?zoom=".($zoom+1)."&lat=$lat&lng=$lng&width=".($width*2)."&height=".($height*2)."&icon=$type";
$printZoomOut = SERVERADRESS."preview-image/?zoom=".($zoom-1)."&lat=$lat&lng=$lng&width=".(int)($width/2)."&height=".(int)($height/2)."&icon=$type";

$BBlink  = "[url=".$imgMapLink."][img]".$imgUrl1."[/img][/url]";
$HTMLlink = '<a href="'.$imgMapLink.'"><img src="'.$imgUrl1.'" width="'.$width.'" height="'.$height.'" alt="Skoterledskarta" border="0" /></a>';

// Escape everything written to HTML. The share fields then show the plain text
// (e.g. the HTML code) for the user to copy.
$imgUrl1 = htmlspecialchars($imgUrl1, ENT_QUOTES, 'UTF-8');
$imgMapLink = htmlspecialchars($imgMapLink, ENT_QUOTES, 'UTF-8');
$printZoomIn = htmlspecialchars($printZoomIn, ENT_QUOTES, 'UTF-8');
$printZoomOut = htmlspecialchars($printZoomOut, ENT_QUOTES, 'UTF-8');
$BBlink = htmlspecialchars($BBlink, ENT_QUOTES, 'UTF-8');
$HTMLlink = htmlspecialchars($HTMLlink, ENT_QUOTES, 'UTF-8');

?>
<!DOCTYPE html>
<html lang="se">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=2.0, user-scalable=yes" />
		<meta name="robots" content="noindex, nofollow" />
		<title>Förhandsgranska bild</title>
		<script src="https://cdnjs.cloudflare.com/ajax/libs/jquery/3.7.1/jquery.min.js"></script>
		<style type="text/css">
			body {
				padding: 0;
				margin: 10px;
				font-family: Georgia, Times New Roman, times-roman, georgia, serif;
				height: 100%;
			}
			html {
				height: 100%;
			}
			.wrap {
				display: inline-block;
				width: 100%;
				height: 100%;
			}
			.button {
				color: black;
				background-color: #D8D8D8;
				border-radius: 4px;
				text-decoration: none;
				margin: 0 7px;
				padding: 3px 14px;
				font-size: 1.1em;
			}
			img {
				margin:8px;
				padding:4px;
				border: solid #D0D0EE 1px;
			}
			input[type="text"] {
				width: 95%
			}
		</style>
		<script>
			$(document).ready(function(){
				$(".shareLinkText").click(function () {
				   $(this).select();
				});
			});
		</script>

			
		</head>
	<body>
		<div class='wrap'>
			<div class='menu'>
				Zoom:<?=$zoom?> &nbsp;&nbsp;&nbsp; <?=previewZoomLinks($printZoomIn, $printZoomOut, $zoom, $width, $height)?> &nbsp;&nbsp;&nbsp;
				(<?=$width?> x <?=$height?> pixel)
				<a href="javascript:window.close()" class='button'>Stäng</a>
			</div>
			<img src="<?=$imgUrl1?>" height="<?=$height?>" width="<?=$width?>" alt="Skoterledskarta" >
			<p>
				Placera gärna kartbilden på din sida! Kartan kommer att uppdateras automatiskt
				när någon ändrar den.
			</p>
			<p>
				Tips, ca 660 pixlar bred bild kan vara lagom för att visa på forum.
				Använd BBCode länken för att få en kartbild som är länka till samma ställe på skoterleder.org kartan.
			</p>
			<h2>Länk till kartbilden:</h2>
			<p>
				<table width="100%">
				<tr><td width="10px">Direktlänk: </td><td><input type='text' value='<?=$imgUrl1?>' class='shareLinkText'></td></tr>
				<tr><td>BBCode:</td><td><input type='text' value='<?=$BBlink?>' class='shareLinkText'></td></tr>
				<tr><td>HTML:</td><td><input type='text' value='<?=$HTMLlink?>' class='shareLinkText'></td></tr>
				</table>
			</p>
			<p>
				Använd gärna följande länk för att länka till kartan: 
			</p>
			<p>
				<a href="<?=$imgMapLink?>"><?=$imgMapLink?></a>
			</p>
		</div>
		<script src="../js/visit.js?v=20261214"></script>
	</body>
</html>








