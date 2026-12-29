<?php
// Deletes a user account and everything tied to it (used by inc/deleteaccount.php).
//
// Content (markers, comments, GPX tracks) is linked to the account by e-mail address, not user id.
// With $deleteContent the content is deleted; otherwise it stays on the map but the name and
// e-mail address are removed ("anonymised").
//
// Delight's deleteUserById() only removes the row in `users`, so its other tables
// (users_confirmations, users_remembered, users_resets), the app tokens, app login codes
// and the profile row are deleted here.

include_once __DIR__ . '/database_config.php';

const DELETED_USER_NAME = 'Raderad användare';
const DELETED_MARKER_NAME = 'Raderad';	// marker.name is varchar(20)

/**
 * @param \Delight\Auth\Auth $auth  Any Auth instance (used only for its admin interface)
 * @return array Counts of what was deleted or anonymised, for the log and the reply
 */
function deleteAccount(\Delight\Auth\Auth $auth, int $userId, string $email, bool $deleteContent): array {
	global $db;
	$email = trim($email);
	$GLOBALS['accountDeleteFiles'] = array();
	$result = array('markers' => 0, 'comments' => 0, 'tracks' => 0);

	$db->begin_transaction();
	try {
		if ($deleteContent) {
			$result = deleteAccountContent($email);
		} else {
			$result = anonymiseAccountContent($email);
		}

		// Mail logs and the marker verification queue hold the address too
		dbExec('DELETE FROM verify WHERE email = ?', 's', $email);
		dbExec('DELETE FROM messages WHERE email = ?', 's', $email);

		dbExec('DELETE FROM app_tokens WHERE user_id = ?', 'i', $userId);
		dbExec('DELETE FROM app_auth_codes WHERE user_id = ?', 'i', $userId);
		dbExec('DELETE FROM users_profiles WHERE user_id = ?', 'i', $userId);
		dbExec('DELETE FROM users_confirmations WHERE user_id = ?', 'i', $userId);
		dbExec('DELETE FROM users_remembered WHERE user = ?', 'i', $userId);
		dbExec('DELETE FROM users_resets WHERE user = ?', 'i', $userId);

		// Trail areas: manager roles, pending invites and pending claims go; the edit history
		// keeps the change but without the name
		dbExec('DELETE FROM trail_area_managers WHERE user_id = ?', 'i', $userId);
		dbExec('DELETE FROM trail_area_invites WHERE email = ? AND accepted_at IS NULL', 's', $email);
		dbExec('DELETE FROM trail_area_claims WHERE user_id = ? AND status IN (0, 1)', 'i', $userId);
		dbExec('UPDATE trail_area_history SET user_id = NULL, username = ? WHERE user_id = ?', 'si', DELETED_USER_NAME, $userId);

		// Reports about wrong trails: the stretch may still need fixing, but without the sender
		if ($deleteContent) {
			dbExec('DELETE FROM trail_report WHERE email = ? OR user_id = ?', 'si', $email, $userId);
		} else {
			dbExec('UPDATE trail_report SET email = NULL, name = NULL, user_id = NULL WHERE email = ? OR user_id = ?', 'si', $email, $userId);
		}
		dbExec('UPDATE trail_report SET handled_by = NULL WHERE handled_by = ?', 'i', $userId);

		$db->commit();
	} catch (\Throwable $e) {
		$db->rollback();
		$GLOBALS['accountDeleteFiles'] = array();
		throw $e;
	}

	// Image files are removed only once the rows are gone for good
	foreach ($GLOBALS['accountDeleteFiles'] ?? array() as $path) {
		if (is_file($path) && !unlink($path)) {
			error_log('Account delete: could not remove ' . $path);
		}
	}

	// The users_* tables are MyISAM, so they are not covered by the transaction. The account
	// row goes last, so that a failure earlier leaves the account in place and the user can try again.
	$auth->admin()->deleteUserById($userId);

	return $result;
}

function anonymiseAccountContent(string $email): array {
	$result = array();

	// marker.email is nullable; ehash is the e-mail hash used for verification mails
	$result['markers'] = dbExec('UPDATE marker SET email = NULL, ehash = NULL, name = ? WHERE email = ?',
		'ss', DELETED_MARKER_NAME, $email);

	// comment.email and gpxtrack.email are NOT NULL, so an empty string marks "no address".
	// The mail functions skip empty and invalid addresses.
	$result['comments'] = dbExec("UPDATE comment SET email = '', name = ? WHERE email = ?",
		'ss', DELETED_USER_NAME, $email);

	$result['tracks'] = dbExec("UPDATE gpxtrack SET email = '', name = ? WHERE email = ?",
		'ss', DELETED_USER_NAME, $email);

	// The user may also have signed up to add someone else's track to OSM
	dbExec('UPDATE gpxtrack SET perfemail = NULL, perfname = NULL WHERE perfemail = ?', 's', $email);

	return $result;
}

function deleteAccountContent(string $email): array {
	$result = array();
	// Identifiers whose comment count must be recounted afterwards
	$recount = array();

	// ---- Markers, all versions (updates are stored as new rows with orgid) ----
	$markerIds = dbColumn('SELECT id FROM marker WHERE email = ?', 's', $email);
	foreach ($markerIds as $id) {
		deleteCommentsOn((string)$id);
	}
	$result['markers'] = dbExec('DELETE FROM marker WHERE email = ?', 's', $email);

	// ---- GPX tracks with their points, pins and comments ----
	$trackIds = dbColumn('SELECT id FROM gpxtrack WHERE email = ?', 's', $email);
	foreach ($trackIds as $id) {
		deleteCommentsOn($id . '-track');
		dbExec('DELETE FROM gpxpoint WHERE trackid = ?', 'i', $id);
		dbExec('DELETE FROM gpxwaypoint WHERE trackid = ?', 'i', $id);
		dbExec('DELETE FROM gpxtrackgeo WHERE trackid = ?', 'i', $id);
	}
	$result['tracks'] = dbExec('DELETE FROM gpxtrack WHERE email = ?', 's', $email);
	dbExec('UPDATE gpxtrack SET perfemail = NULL, perfname = NULL WHERE perfemail = ?', 's', $email);

	// ---- The user's own comments on other people's markers, tracks and pages ----
	foreach (dbRows('SELECT id, identifier, filename FROM comment WHERE email = ?', 's', $email) as $row) {
		deleteCommentImages((int)$row[0], $row[2]);
		$recount[$row[1]] = true;
	}
	$result['comments'] = dbExec('DELETE FROM comment WHERE email = ?', 's', $email);

	foreach (array_keys($recount) as $identifier) {
		recountCommentsFor((string)$identifier);
	}

	return $result;
}

// Deletes every comment (from anyone) on a marker or track that is being deleted
function deleteCommentsOn(string $identifier): void {
	foreach (dbRows('SELECT id, filename FROM comment WHERE identifier = ?', 's', $identifier) as $row) {
		deleteCommentImages((int)$row[0], $row[1]);
	}
	dbExec('DELETE FROM comment WHERE identifier = ?', 's', $identifier);
}

// Images are saved by postcomment.php as <id>-<width>-<filename> in UPLOADPATH.
// They are only queued here and removed after the commit in deleteAccount().
function deleteCommentImages(int $commentId, ?string $filename): void {
	if ($filename === null || $filename === '' || UPLOADPATH === '') return;
	$filename = basename($filename);
	foreach (array(5000, 600) as $width) {
		$GLOBALS['accountDeleteFiles'][] = rtrim(UPLOADPATH, '/') . '/' . $commentId . '-' . $width . '-' . $filename;
	}
}

// Same as recountComments() in admin/api.php, but for mysqli
function recountCommentsFor(string $identifier): void {
	if (ctype_digit($identifier)) {
		dbExec('UPDATE marker SET comments = (SELECT COUNT(*) FROM comment WHERE identifier = ? AND status = 1) WHERE id = ?',
			'si', $identifier, (int)$identifier);
	} elseif (preg_match('/^(\d+)-track$/', $identifier, $m)) {
		dbExec('UPDATE gpxtrack SET comments = (SELECT COUNT(*) FROM comment WHERE identifier = ? AND status = 1) WHERE id = ?',
			'si', $identifier, (int)$m[1]);
	}
}

// ---- Small mysqli helpers ----

/** Runs a statement and returns the number of affected rows. */
function dbExec(string $sql, string $types, ...$params): int {
	global $db;
	$stmt = $db->prepare($sql);
	$stmt->bind_param($types, ...$params);
	$stmt->execute();
	$rows = $stmt->affected_rows;
	$stmt->close();
	return max(0, $rows);
}

/** Returns all rows as numeric arrays. */
function dbRows(string $sql, string $types, ...$params): array {
	global $db;
	$stmt = $db->prepare($sql);
	$stmt->bind_param($types, ...$params);
	$stmt->execute();
	$rows = $stmt->get_result()->fetch_all(MYSQLI_NUM);
	$stmt->close();
	return $rows;
}

/** Returns the first column of all rows. */
function dbColumn(string $sql, string $types, ...$params): array {
	return array_map(fn($row) => $row[0], dbRows($sql, $types, ...$params));
}
