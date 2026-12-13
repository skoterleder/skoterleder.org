<?php
include_once 'database_config.php';
include_once 'functions.php';
require __DIR__ . '../../vendor/autoload.php';
requirePost();

$pdp_db = new \PDO('mysql:dbname='.DATABASE.';host=localhost;charset=utf8mb4', USER, PASSWORD);
$auth = new \Delight\Auth\Auth($pdp_db);

if (!$auth->isLoggedIn()) {
	echo "error - Du måste vara inloggad för att kommentera.";
	exit;
}

$userEmail = $auth->getEmail();
$userName = $auth->getUsername();

$identifier = "";
$comment = "";
$url = "";
$title = "";
$affected_rows = "";
$action = "";
$type = "";
$sort = 1;

if(isset($_REQUEST['identifier'])) 	$identifier = 	convert_UTF8($_REQUEST["identifier"]);
if(isset($_REQUEST['comment'])) 	$comment = 		convert_UTF8($_REQUEST["comment"]);
if(isset($_REQUEST['url'])) 		$url = 			convert_UTF8($_REQUEST["url"]);
if(isset($_REQUEST['title']))		$title = 		convert_UTF8($_REQUEST["title"]);
if(isset($_REQUEST['sort']))		$sort = 		(int)$_REQUEST["sort"];
if(isset($_REQUEST['type'])) 		$type = 		convert_UTF8($_REQUEST["type"]);

if (!$comment ) {
	echo "error "." - Vänligen fyll i alla fält!";
	exit;
}

// Title and url are built on the server
$identifier = trim($identifier);
switch ($type) {
	case "marker":
		if (!ctype_digit($identifier)) {
			echo "error - Ogiltig markör.";
			exit;
		}
		$markerId = (int)$identifier;
		$stmt = $db->prepare('SELECT title FROM marker WHERE id = ?');
		$stmt->bind_param('i', $markerId);
		$stmt->execute();
		$stmt->bind_result($dbTitle);
		$found = $stmt->fetch();
		$stmt->close();
		if (!$found) {
			echo "error - Markören finns inte.";
			exit;
		}
		$title = "Skoterleder.org - " . $dbTitle;
		$url = SERVERADRESS . "#!marker/" . $markerId . "/";
		break;

	case "track":
		if (!preg_match('/^(\d+)-track$/', $identifier, $m)) {
			echo "error - Ogiltigt spår.";
			exit;
		}
		$trackId = (int)$m[1];
		$stmt = $db->prepare('SELECT trackname FROM gpxtrack WHERE id = ?');
		$stmt->bind_param('i', $trackId);
		$stmt->execute();
		$stmt->bind_result($dbTitle);
		$found = $stmt->fetch();
		$stmt->close();
		if (!$found) {
			echo "error - Spåret finns inte.";
			exit;
		}
		$title = "Skoterleder.org - GPX file " . $dbTitle;
		$url = SERVERADRESS . "gpx/#!track/" . $trackId;
		break;

	case "info":
	case "gpxinfo":
		// Static pages (e.g. "about-markers", "blog/2024-01-04")
		if (!preg_match('#^[A-Za-z0-9/_-]{1,50}$#', $identifier)) {
			echo "error - Ogiltig sida.";
			exit;
		}
		// Title comes from the static page; keep it as plain text only
		$title = trim(strip_tags(html_entity_decode($title, ENT_QUOTES, 'UTF-8')));
		$url = SERVERADRESS . ($type == "gpxinfo" ? "gpx/" : "") . "#!info/" . $identifier;
		break;

	default:
		echo "error - Okänd typ.";
		exit;
}
$title = mb_substr($title, 0, 100);	// Column is varchar(100)

if ($action == "") {
	
	if (isset($_FILES["file"]) && $_FILES["file"]["error"] == 0) {

		if($_FILES['file']['size'] > 4194304 ) { //4 MB (size is also in bytes)
			echo "error - Max 4 MB filstorlek.";
			exit;
		}

		$fileName = preg_replace('/[^A-Za-z0-9._-]/', '_', basename($_FILES["file"]["name"]));
		$imageFileType = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
		$allowedExtensions = array("jpg", "jpeg", "png");

		if ( !in_array($imageFileType, $allowedExtensions) ) {		
			echo "error - använd jpg eller png fil.";
			exit;
		}
	}

	$commentHash = newRandomHash();

	/* Prepare statement */
	$sql='INSERT INTO comment (identifier, sort, comment, url, title, email, name, hash) VALUES (?,?,?,?,?,?,?,?)';
	$stmt = $db->prepare($sql);
	if($stmt === false) {
	  trigger_error('Wrong SQL: ' . $sql . ' Error: ' . $db->error, E_USER_ERROR);
	}
	 
	/* Bind parameters. TYpes: s = string, i = integer, d = double,  b = blob */
	$stmt->bind_param('sissssss',$identifier,$sort,$comment,$url,$title,$userEmail,$userName,$commentHash);

	/* Execute statement */
	$stmt->execute();
	$id = $stmt->insert_id;

	// Upload file and update database.
	if (isset($_FILES["file"]) && $_FILES["file"]["error"] == 0) {
		$tmpName = newRandomHash();	// Eget namn så att $hash (markörens nyckel) inte skrivs över
		$targetDir = UPLOADPATH;
		$fileName = preg_replace('/[^A-Za-z0-9._-]/', '_', basename($_FILES["file"]["name"]));
		$targetTmpFilePath = $targetDir . $tmpName;
		$targetFilePath = $targetDir.$fileName;

		// Move the uploaded file to the specified directory
		if ( move_uploaded_file($_FILES["file"]["tmp_name"], $targetTmpFilePath) ) {

			$maxWidth = 5000;
			resizeImage($targetTmpFilePath,$targetFilePath, $id, $maxWidth);
			$maxWidth = 600;
			resizeImage($targetTmpFilePath,$targetFilePath, $id, $maxWidth);	

			unlink($targetTmpFilePath);

			// Update database.
			$sql='UPDATE comment SET filename=? WHERE id=?';
			$stmt = $db->prepare($sql);

			if($stmt === false) {
			  echo "error";
			  trigger_error('Wrong SQL: ' . $sql . ' Error: ' . $db->error, E_USER_ERROR);
			}
			 
			/* Bind parameters. Types: s = string, i = integer, d = double,  b = blob */
			$stmt->bind_param('si',$fileName,$id);
			$stmt->execute();
			
		} else {
			echo "error - något gick fel i uppladningen av fil.";
		}
	}
	
	$stmt->close();
}

if ( $type == "info" || $type == "gpxinfo" ) {
	// Info/news pages: mail only the others in the thread when someone replies
	newCommentReplyMail($identifier, $sort, $id, $comment, $title, $url);
}

if ( $type == "track" ) {
	newCommentInfoMail($identifier,$comment);

	// Keep the comment count on the track up to date (shown in the app), counted in the database
	$sql='UPDATE gpxtrack SET comments = (SELECT COUNT(*) FROM comment WHERE identifier=? AND status=1), commenttime = now() WHERE id=?';
	$stmt = $db->prepare($sql);
	$stmt->bind_param('si',$identifier,$trackId);
	$stmt->execute();
	$stmt->close();
}

if ( $type == "marker" ) {
	newcommentmail($identifier,$comment);

	// Count the comments in the database instead of trusting a number from the client
	$sql='UPDATE marker SET comments = (SELECT COUNT(*) FROM comment WHERE identifier=? AND status=1), commenttime = now() WHERE id=?';
	$stmt = $db->prepare($sql);
	$stmt->bind_param('si',$identifier,$markerId);
	$stmt->execute();

	$status = $stmt->affected_rows;

	echo "Ok:".$status;

	$stmt->close();
}

function resizeImage($filePath, $targetFilePath, $id, $maxWidth) {
	list($origWidth, $origHeight,$imageType) = getimagesize($filePath);

	$prefix = $id."-".$maxWidth."-";
	if ( $maxWidth > $origWidth ) $maxWidth = $origWidth;

	$ratio = $maxWidth / $origWidth;
	$newWidth = $maxWidth;
	$newHeight = $origHeight * $ratio;
	$newFilePath = pathinfo($targetFilePath, PATHINFO_DIRNAME).'/'.$prefix.pathinfo($targetFilePath, PATHINFO_BASENAME);

	$imageResized = imagecreatetruecolor($newWidth, $newHeight);

	switch ($imageType) {
		case IMAGETYPE_PNG:
			$imageSource = imagecreatefrompng($filePath);
			imagecopyresampled($imageResized, $imageSource, 0, 0, 0, 0, $newWidth, $newHeight, $origWidth, $origHeight);
			imagepng($imageResized, $newFilePath);
			break;

		case IMAGETYPE_JPEG:
			$imageSource = imagecreatefromjpeg($filePath);
			imagecopyresampled($imageResized, $imageSource, 0, 0, 0, 0, $newWidth, $newHeight, $origWidth, $origHeight);
			imagejpeg($imageResized, $newFilePath);
			break;

		default:
			echo "Invalid Image type.";
			exit;
			break;
	}

	imagedestroy($imageResized);
	imagedestroy($imageSource);
}
?>