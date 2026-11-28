<?php
$realConfig = __DIR__ . '/../../database_config-define.php';
if (!is_file($realConfig)) {
    die('Konfigurationsfil saknas: database_config.php');
}
require $realConfig;

global $db;
$db = new mysqli(HOST, USER, PASSWORD, DATABASE);
if ($db->connect_errno > 0) {
    die('Unable to connect to database [' . $db->connect_error . ']');
}
$db->set_charset("utf8");

return;

// ---- Mall för ../../database_config-define.php ----

define("HOST", "localhost");                       // Databasserver
define("USER", "");                                // Databasanvändare
define("PASSWORD", "");                            // Databaslösenord
define("DATABASE", "");                            // Databasnamn
define("SERVERADRESS", "https://skoterleder.org/"); // Sajtens adress
define('SECRET_KEY', "");                          // Unik hemlig fras
define('TILESPATH', "");
define('IMGPATH', "");
define('UPLOADPATH', "");
define('CLIENTID', "");
define('CLIENTSECRET', "");
define('REFRESHTOKEN', "");
define('LM_CLIENT_ID', "");
define('CLIENT_SECRET', "");
?>