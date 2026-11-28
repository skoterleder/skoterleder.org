<?php
include_once 'database_config.php';

// Limits (memory_limit is 128M; a truecolor image uses ~4-5 bytes per pixel)
const MAX_SIDE   = 4000;		// Max width/height in pixels
const MAX_PIXELS = 10000000;	// Max width*height (10 megapixels)

// Validate and type all input
$zoom   = isset($_GET['zoom'])   ? (int)$_GET['zoom']     : 0;
$lat    = isset($_GET['lat'])    ? (float)$_GET['lat']    : 0.0;
$lng    = isset($_GET['lng'])    ? (float)$_GET['lng']    : 0.0;
$height = isset($_GET['height']) ? (int)$_GET['height']   : 0;
$width  = isset($_GET['width'])  ? (int)$_GET['width']    : 0;
$icon   = isset($_GET['icon'])   ? (string)$_GET['icon']  : "";

if ($zoom < 4 || $zoom > 16) {
	http_response_code(400);
	exit;
}
if ($width < 1 || $height < 1 || $width > MAX_SIDE || $height > MAX_SIDE || $width * $height > MAX_PIXELS) {
	http_response_code(400);
	exit;
}
if ($lat < -85 || $lat > 85 || $lng < -180 || $lng > 180) {
	http_response_code(400);
	exit;
}

// Icons from http://mapicons.nicolasmollet.com/
$icons[1] = '../images/icons/snowmobile-green.png';
$icons[2] = '../images/icons/information.png';
$icons[3] = '../images/icons/treedown.png';
$icons[4] = '../images/icons/caution.png';
$icons[5] = '../images/icons/fixmap.png';
$icons[6] = '../images/icons/parking.png';
$icons[7] = '../images/icons/coffee.png';
$icons[500] = '../images/icons/fuel.png';
$icons[501] = '../images/icons/shelter.png';
$icons[502] = '../images/icons/wildernesshut.png';
$icons['l'] = '../images/icons/map22-1.png';

// Only known icons are allowed
if (!isset($icons[$icon])) $icon = "";

header('Content-Type: image/png');
// Let browsers (and Cloudflare, if a cache rule is set) cache the image for a day
header('Cache-Control: public, max-age=86400');

$x = (($lng + 180) / 360) * pow(2, $zoom);
$y = (1 - log(tan(deg2rad($lat)) + 1 / cos(deg2rad($lat))) / pi()) /2 * pow(2, $zoom);

$xStart = $x - ($width/2/256);
$yStart = $y - ($height/2/256);
$xEnd = $x + ($width/2/256);
$yEnd = $y + ($height/2/256);

$yoffset = floor(($yStart-floor($yStart)) * 256);
$xoffset = floor(($xStart-floor($xStart)) * 256);

$mapImage = imagecreatetruecolor($width, $height);
$row=0;
$firstrow=0;
$firstrowInv=1;

for ($yy = floor($yStart); $yy < $yEnd; $yy++) {
	$col=0;
	$firstcol=0;
	$firstcolInv=1;
	for ($xx = floor($xStart); $xx < $xEnd; $xx++) {
		$tile = "";
		$tileFile = TILESPATH.$zoom.'/'.(int)$xx.'/'.(int)$yy.'.png';
		if (file_exists($tileFile)) $tile = imagecreatefrompng($tileFile);
		if ($tile) {
			imagecopy($mapImage, $tile, ($col*256-$xoffset)*$firstcol, ($row*256-$yoffset)*$firstrow, $xoffset*$firstcolInv, $yoffset*$firstrowInv, 256, 256);
			imagedestroy($tile);	// Free memory for each tile
		}
		$col++;
		$firstcolInv=0;
		$firstcol=1;
	}
	$firstrow=1;
	$firstrowInv=0;
	$row++;
}

if ($icon !== "") {
	list($iconWidth, $iconHeight) = getimagesize($icons[$icon]);
	$iconImage = imagecreatefrompng($icons[$icon]);
	imagecopy($mapImage, $iconImage, (int)(($width/2) - ($iconWidth/2)), (int)(($height/2) - $iconHeight), 0, 0, $iconWidth, $iconHeight);
	imagedestroy($iconImage);
}

$textcolor = imagecolorallocate($mapImage, 140, 140, 150);

$textSize= 5;
if ($width < 650) $textSize= 4;
if ($width < 500) $textSize= 3;
// Write the string at the bottom left
imagestring($mapImage, $textSize, 20, $height-20, 'Skoterleder.org (c) OpenStreetMaps bidragsgivare', $textcolor);

imagepng($mapImage);
imagedestroy($mapImage);
?>
