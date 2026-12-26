<?php
include_once 'database_config.php';
include_once 'functions.php';
requirePost();
require __DIR__ . '../../vendor/autoload.php';

$pdp_db = new \PDO('mysql:dbname='.DATABASE.';host=localhost;charset=utf8mb4', USER, PASSWORD);
$auth = new \Delight\Auth\Auth($pdp_db);
$msg = "Error";

$email = isset($_POST['email']) ? strtolower(trim(convert_UTF8($_POST["email"]))) : "";

switch (resendConfirmationForUnverifiedEmail($auth, $email)) {
	case "ok":
		$msg = "ok";
		break;
	case "verified":
		$msg = "E-postadressen är redan verifierad";
		break;
	case "throttled":
		$msg = "För många förfrågningar - försök igen senare";
		break;
	default:
		$msg = "Ingen tidigare förfrågning hittades som kunde skickas om";
}

$jsonData = array(
	'result' => htmlspecialchars($msg),
);
$json = json_encode($jsonData);
print_r($json);
?>