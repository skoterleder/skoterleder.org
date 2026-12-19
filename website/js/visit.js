// Own visitor statistics (replaces Google Analytics). Sends one small beacon per page view to inc/visit.php.
// No cookies are set; see sql/2026-12-14-visits.sql.
(function () {
	var lastPath = null;
	var lastTime = 0;
	var endpoint = '/inc/visit.php';
	var firstView = true;

	function trackPageview(path) {
		if (path === undefined || path === null) path = window.location.hash;
		path = String(path);
		// Automatic reloads are not visits
		if (path.indexOf('auto-reload/') === 0) return;
		// The page load and the first hash handler often report the same view
		var now = Date.now();
		if (path === lastPath && now - lastTime < 2000) return;
		lastPath = path;
		lastTime = now;

		var data = 'page=' + encodeURIComponent(window.location.pathname) + '&path=' + encodeURIComponent(path);
		// Where the visitor came from is only reported on the first view of a page load
		if (firstView) {
			data += '&first=1&ref=' + encodeURIComponent(document.referrer || '');
			firstView = false;
		}
		try {
			if (navigator.sendBeacon) {
				navigator.sendBeacon(endpoint, new Blob([data], { type: 'application/x-www-form-urlencoded' }));
			} else {
				var xhr = new XMLHttpRequest();
				xhr.open('POST', endpoint, true);
				xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
				xhr.send(data);
			}
		} catch (e) {
			// Statistics must never break the page
		}
	}

	window.trackPageview = trackPageview;

	trackPageview(window.location.hash);
})();
