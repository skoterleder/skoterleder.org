<?php
include_once 'database_config.php';
include_once 'functions.php';
requirePost();

$id		= convert_UTF8($_POST["id"] ?? '');
$hash	= convert_UTF8($_POST["hash"] ?? '');
$description = convert_UTF8($_POST["description"] ?? '');


$sql='UPDATE comment SET flag = 1, flagmessage = ? WHERE id=? AND LEFT(hash,8)=?';
$stmt = $db->prepare($sql);

if($stmt === false) {
  echo "error";
  trigger_error('Wrong SQL: ' . $sql . ' Error: ' . $db->error, E_USER_ERROR);
}
 
/* Bind parameters. Types: s = string, i = integer, d = double,  b = blob */
$stmt->bind_param('sis',$description,$id,$hash);
$stmt->execute();

$status = $stmt->affected_rows;

echo "Ok:".$status;

$stmt->close();

flagCommentMail($id,$hash,$description);

?>