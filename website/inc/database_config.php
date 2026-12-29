<?php
$realConfig = __DIR__ . '/../../database_config-define.php';
if (!is_file($realConfig)) {
	die('Configuration file missing');
}
require $realConfig;

global $db;
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
try {
	$db = new mysqli(HOST, USER, PASSWORD, DATABASE);
	$db->set_charset("utf8mb4");
} catch (mysqli_sql_exception $e) {
	// Log the real error server-side; don't expose details to visitors
	error_log('Database connection failed: ' . $e->getMessage());
	http_response_code(503);
	die('Unable to connect to database');
}

return;

// ---- Mall för ../../database_config-define.php ----

define("HOST", "localhost");                       // Databasserver
define("USER", "");                                // Databasanvändare
define("PASSWORD", "");                            // Databaslösenord
define("DATABASE", "");                            // Databasnamn
define("SERVERADRESS", "https://test.skoterleder.org/"); // Sajtens adress
define('SECRET_KEY', "");                          // Unik hemlig fras
define('TILESPATH', "");
define('IMGPATH', "");
define('UPLOADPATH', "");
define('CLIENTID', "");
define('CLIENTSECRET', "");
define('REFRESHTOKEN', "");
define('POI_IMPORT_KEY', "");                      // Nyckel för POI-importen
define('ADMIN_EMAIL', "");                         // Admin address, receives copies of outgoing mail
define('GPX_KEY', "");                             // Shared key with gpx.skoterleder.org (inc/trailareas-gpx.php, inc/trailingest.php)
define('TILE_INGEST_KEY', "");                     // Shared key with lm.skoterleder.org for tile statistics (inc/tileingest.php)
?>