<?php
include_once 'database_config.php';
include_once 'functions.php';
requirePost();
require __DIR__ . '../../vendor/autoload.php';

$pdp_db = new \PDO('mysql:dbname='.DATABASE.';host=localhost;charset=utf8mb4', USER, PASSWORD);
$auth = new \Delight\Auth\Auth($pdp_db);

$selector	= isset($_POST['selector']) ? trim(convert_UTF8($_POST["selector"])) : "";
$token		= isset($_POST['token']) ? trim(convert_UTF8($_POST["token"])) : "";
$msg = "Error";

try {
	$auth->confirmEmailAndSignIn($selector, $token);
	// Email address has been verified
	$msg = "ok";
}
catch (\Delight\Auth\InvalidSelectorTokenPairException $e) {
	$msg = "Länken är ogiltig eller redan använd. Logga in för att se om kontot redan är verifierat, annars kan du skicka ett nytt verifieringsmail därifrån.";
}
catch (\Delight\Auth\TokenExpiredException $e) {
	$msg = "Länken har gått ut (den gäller i 24 timmar). Logga in för att skicka ett nytt verifieringsmail.";
}
catch (\Delight\Auth\UserAlreadyExistsException $e) {
	$msg = "E-postadressen finns redan";
}
catch (\Delight\Auth\TooManyRequestsException $e) {
	$msg = "För många förfrågningar - försök igen senare";
}
catch (\Throwable $e) {
	// Anything else (e.g. sign-in after confirmation or a database error) used to
	// break the JSON response, so the user only saw "Kan ej ansluta". Log it instead.
	error_log('verifyemail.php: ' . get_class($e) . ': ' . $e->getMessage() . ' (selector ' . $selector . ')');
	$msg = "Ett fel uppstod vid verifieringen. Kontakta info@skoterleder.org om det kvarstår.";
}

$jsonData = array(
	'result' => htmlspecialchars($msg),
);

$json = json_encode($jsonData);
print_r($json);
?>