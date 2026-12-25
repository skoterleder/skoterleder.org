// Page for one trail area (trailarea.php): map, history (restore for moderators), and the "Är detta ert område?" form
var map, areaLayer, versionLayer;

// The history, managers and claim boxes open right under the button that shows them
$(document).ready(function() {
	moveInfo();
	$('#grayout').show();
	$('.info').show();
	$('.content-box').slideDown(500);

	var mapDiv = $("#map");
	if (mapDiv.length) initMap(mapDiv);

	initMarkerList();

	$('.returnLink').click(function() {
		returnToMap();
		return false;
	});

	$('.showHistory').click(function() {
		var box = $('.trailarea-history').insertAfter(this);
		if (box.is(':visible')) {
			box.slideUp(200);
		} else {
			loadHistory();
		}
		return false;
	});

	$('.showManagers').click(function() {
		var box = $('.trailarea-managers').insertAfter(this);
		if (box.is(':visible')) {
			box.slideUp(200);
		} else {
			loadManagers();
			box.slideDown(200);
		}
		return false;
	});

	$('.inviteForm').submit(function() {
		var form = $(this);
		var result = form.find('.inviteResult');
		var email = form.find('[name=email]').val();
		result.text('Skickar...');
		managersPost({op: 'invite', email: email}).done(function() {
			form[0].reset();
			result.text('Inbjudan är skickad till ' + email + '.');
			loadManagers();
		}).fail(function(jqXHR) {
			result.text(errorText(jqXHR));
		});
		return false;
	});

	$('.showClaim').click(function() {
		$('.trailarea-claim').insertAfter(this).slideToggle(200);
		return false;
	});

	$('.claimForm').submit(function() {
		var form = $(this);
		var result = form.find('.claimResult');
		result.text('Skickar...');
		form.find('input[type=submit]').prop('disabled', true);
		$.ajax({
			url: '/inc/trailarea-claim.php',
			method: 'POST',
			dataType: 'json',
			data: form.serialize()
		}).done(function(data) {
			form.find('input, select, textarea').prop('disabled', true);
			result.text('Tack! Vi har skickat en länk till organisationens e-postadress. När den är bekräftad går en moderator igenom förfrågan.');
		}).fail(function(jqXHR) {
			form.find('input[type=submit]').prop('disabled', false);
			result.text(errorText(jqXHR));
		});
		return false;
	});
});

function esc(text) {
	return $('<div>').text(text == null ? '' : String(text)).html();
}

function errorText(jqXHR) {
	var data = jqXHR.responseJSON;
	return (data && data.message) ? data.message : 'Kunde inte ansluta till servern, försök igen senare.';
}

// Same as TA_FEE_TYPES in inc/trailarea-lib.php
var feeTypes = {unknown: 'Vet ej', none: 'Ingen ledavgift', voluntary: 'Frivillig ledavgift / ledstöd',
	required: 'Obligatorisk ledavgift'};

var actionNames = {
	create: 'Skapade området',
	edit: 'Ändrade',
	restore: 'Återställde',
	verify: 'Verifierat av moderator',
	unverify: 'Verifiering borttagen',
	lock: 'Låst av moderator',
	unlock: 'Upplåst av moderator',
	hide: 'Dolt av moderator',
	unhide: 'Visas igen',
	manager: 'Förvaltare'
};

// ---- managers (only shown to the managers of a verified area, and moderators) ----

function managersPost(data) {
	data.id = $('#trailarea').data('id');
	return $.ajax({url: '/inc/trailarea-managers.php', method: 'POST', dataType: 'json', data: data});
}

function loadManagers() {
	var list = $('.managerList');
	list.html('<p>Laddar...</p>');
	$.getJSON('/inc/trailarea-managers.php', {id: $('#trailarea').data('id')}).done(function(data) {
		var html = '<table class="historyTable"><tr><th>Konto</th><th>Sedan</th><th></th></tr>';
		$.each(data.managers, function(i, m) {
			html += '<tr><td>' + esc(m.name) + (m.self ? ' (du)' : '') + '</td><td>' + esc(m.added) + '</td>' +
				'<td><a href="#" class="removeManager" data-user="' + m.user_id + '" data-self="' + (m.self ? 1 : 0) + '">' +
				(m.self ? 'Lämna' : 'Ta bort') + '</a></td></tr>';
		});
		$.each(data.invites, function(i, inv) {
			html += '<tr class="gray"><td>' + esc(inv.email) + ' (inbjuden)</td><td>' + esc(inv.sent) + '</td>' +
				'<td><a href="#" class="cancelInvite" data-invite="' + inv.id + '">Ta bort</a></td></tr>';
		});
		list.html(html + '</table>');
		list.find('.removeManager').click(function() {
			var link = $(this);
			if (link.data('self') && !link.data('confirm')) {
				link.data('confirm', 1).text('Säker? Klicka igen för att lämna');
				return false;
			}
			managersPost({op: 'remove', user_id: link.data('user')}).done(function() {
				if (link.data('self')) window.location.reload(); else loadManagers();
			}).fail(function(jqXHR) {
				$('.inviteResult').text(errorText(jqXHR));
			});
			return false;
		});
		list.find('.cancelInvite').click(function() {
			managersPost({op: 'cancel', invite_id: $(this).data('invite')}).done(loadManagers).fail(function(jqXHR) {
				$('.inviteResult').text(errorText(jqXHR));
			});
			return false;
		});
	}).fail(function(jqXHR) {
		list.html('<p>' + esc(errorText(jqXHR)) + '</p>');
	});
}

function loadHistory() {
	var box = $('.trailarea-history');
	var id = $('#trailarea').data('id');
	box.html('<p>Laddar historik...</p>').slideDown(200);

	$.getJSON('/inc/trailarea-history.php', {id: id}).done(function(data) {
		var html = "<h3>Historik</h3><p class='gray'>Klicka på en rad för att se versionen på kartan.</p><table class='historyTable'>";
		html += "<tr><th>Datum</th><th>Vem</th><th>Vad</th></tr>";
		$.each(data.versions, function(i, v) {
			var what = actionNames[v.action] || v.action;
			if (v.comment) what += ': ' + v.comment;
			html += "<tr class='historyRow' data-index='" + i + "'>";
			html += "<td>" + esc(String(v.createtime).substring(0, 16)) + "</td>";
			html += "<td>" + esc(v.username || '') + "</td>";
			html += "<td>" + esc(what) + "</td>";
			html += "</tr>";
			html += "<tr class='historyDetail hidden' data-index='" + i + "'><td colspan='3'></td></tr>";
		});
		html += "</table>";
		box.html(html);

		box.find('.historyRow').click(function() {
			var i = $(this).data('index');
			var v = data.versions[i];
			var detail = box.find(".historyDetail[data-index='" + i + "']");
			if (detail.is(':visible')) {
				detail.hide();
				showVersion(null);
				return;
			}
			box.find('.historyDetail').hide();
			var d = "<p><b>" + esc(v.name) + "</b> (version " + v.version + ")</p>";
			if (v.description) d += "<p>" + esc(v.description).replace(/\n/g, '<br>') + "</p>";
			if (feeTypes[v.fee_type]) d += "<p><i>Ledavgift:</i> " + esc(feeTypes[v.fee_type]) + "</p>";
			if (v.trail_fee) d += "<p><i>Om ledavgiften:</i> " + esc(v.trail_fee).replace(/\n/g, '<br>') + "</p>";
			if (v.membership) d += "<p><i>Medlemskap:</i> " + esc(v.membership).replace(/\n/g, '<br>') + "</p>";
			$.each([v.link1, v.link2, v.link3], function(k, link) {
				if (link) d += "<p>" + esc(link) + "</p>";
			});
			d += "<p class='gray versionNote'>" + (v.polygon ? "Ytan visas med blått på kartan ovanför." : "Versionen har ingen yta.") + "</p>";
			if (data.canRestore && i > 0 && v.action !== 'hide' && v.action !== 'unhide') {
				d += "<p><a href='#' class='inputbutton restoreVersion'>Återställ till den här versionen</a> <span class='restoreResult'></span></p>";
			}
			detail.find('td').html(d);
			detail.show();
			showVersion(v);

			detail.find('.restoreVersion').click(function() {
				restoreVersion(v, detail.find('.restoreResult'));
				return false;
			});
		});
	}).fail(function(jqXHR) {
		box.html('<p>' + esc(errorText(jqXHR)) + '</p>');
	});
}

// Show an older version's polygon next to the current one
function showVersion(v) {
	if (versionLayer) {
		map.removeLayer(versionLayer);
		versionLayer = null;
	}
	if (!v || !v.polygon) return;
	versionLayer = L.polygon(v.polygon, {fillOpacity: 0.1, color: '#1a5fb4', dashArray: '6,6'}).addTo(map);
	var bounds = versionLayer.getBounds();
	if (areaLayer.getBounds) bounds.extend(areaLayer.getBounds());
	map.fitBounds(bounds);
}

function restoreVersion(v, result) {
	result.text('Återställer...');
	$.ajax({
		url: '/inc/savetrailarea.php',
		method: 'POST',
		dataType: 'json',
		data: {id: $('#trailarea').data('id'), restore: v.id}
	}).done(function() {
		result.text('Klart, laddar om...');
		window.location.reload();
	}).fail(function(jqXHR) {
		result.text(errorText(jqXHR));
	});
}

// The map on trail area, marker and kommun pages
function initMap(mapDiv) {
	map = new L.Map('map', {
		zoomControl: true,
		scrollWheelZoom: false,
		doubleClickZoom: true,
		touchZoom: true
	});

	new L.tileLayer('https://tiles.skoterleder.org/tiles/{z}/{x}/{y}.png', {
		maxZoom: 16,
		maxNativeZoom: 14,
		attribution: '&copy; <a href="http://openstreetmap.org">OpenStreetMap</a> bidragsgivare, Imagery &copy; <a href="http://skoterleder.org">Skoterleder.org</a>, <a href="http://creativecommons.org/licenses/by-sa/2.0/">CC-BY-SA</a>'
	}).addTo(map);

	var latlngs = mapDiv.data("polygon");
	if (latlngs && latlngs.length) {
		// data-outline: only the border, as for a kommun (kommun.php), with its trail areas (data-areas) inside
		var style = mapDiv.data("outline") ? {fill: false, weight: 4, color: '#b32632'} : {fillOpacity: 0.2, color: '#d38356', fillColor: '#dfd743'};
		areaLayer = L.polygon(latlngs, style).addTo(map);
		map.fitBounds(areaLayer.getBounds());
		$.each(mapDiv.data("areas") || [], function(i, a) {
			if (!a.polygon) return;
			L.polygon(a.polygon, {fillOpacity: 0.2, weight: 2, color: '#d38356', fillColor: '#dfd743'})
				.bindPopup('<a href="' + esc(a.url) + '"><b>' + esc(a.name) + '</b></a>').addTo(map);
		});
	} else {
		// A point: the area's centre, or a marker on marker.php (data-icon, data-zoom)
		var options = {};
		if (mapDiv.data("icon")) {
			options.icon = L.icon({iconUrl: mapDiv.data("icon"), iconSize: [20, 20], iconAnchor: [10, 10]});
		}
		areaLayer = L.marker([mapDiv.data("lat"), mapDiv.data("lng")], options).addTo(map);
		map.setView([mapDiv.data("lat"), mapDiv.data("lng")], mapDiv.data("zoom") || 9);
	}

	// Markers inside the area, shown on the map when the visitor ticks the box
	var markerLayer = null;
	$('.showMarkers').prop('checked', false).change(function() {
		if (!markerLayer) {
			markerLayer = L.layerGroup();
			$.each(mapDiv.data('markers') || [], function(i, m) {
				var icon = L.icon({iconUrl: m.icon, iconSize: [20, 20], iconAnchor: [10, 10], popupAnchor: [0, -10]});
				var html = '<a href="/marker/?id=' + m.id + '"><b>' + esc(m.title) + '</b></a>';
				if (m.summary) html += '<br>' + esc(m.summary);
				L.marker([m.lat, m.lng], {icon: icon, title: m.title}).bindPopup(html).addTo(markerLayer);
			});
		}
		if (this.checked) {
			markerLayer.addTo(map);
		} else {
			map.removeLayer(markerLayer);
		}
	});
}

// Marker list (taMarkerList in inc/trailarea-lib.php): the first few are shown, "Visa fler" shows more,
// and the list can be sorted by date (newest first), name or type (newest first within a type).
function initMarkerList() {
	var list = $('ul.trailarea-markers');
	if (!list.length) return;
	var step = parseInt(list.data('first'), 10) || 10;
	var shown = step;
	var more = $('.showMoreMarkers');

	function update() {
		var items = list.children('li:not(.typeHeading)');
		items.each(function(i) { $(this).toggleClass('hidden', i >= shown); });
		// A type heading is shown when the first item of its type is
		list.children('li.typeHeading').each(function() {
			$(this).toggleClass('hidden', $(this).next('li').hasClass('hidden'));
		});
		var left = items.length - shown;
		more.text('Visa fler (' + left + ' till)').parent().toggle(left > 0);
	}

	function byDate(a, b) {
		return String($(b).data('changed')).localeCompare(String($(a).data('changed')));
	}
	var compare = {
		date: byDate,
		name: function(a, b) {
			return String($(a).data('name')).localeCompare(String($(b).data('name')), 'sv');
		},
		type: function(a, b) {
			return ($(a).data('type') - $(b).data('type')) || byDate(a, b);
		}
	};

	$('.markerSort a').click(function() {
		var sort = $(this).data('sort');
		$('.markerSort a').removeClass('selected');
		$(this).addClass('selected');
		list.children('li.typeHeading').remove();
		var items = list.children('li').get().sort(compare[sort]);
		var lastType = null;
		$.each(items, function(i, item) {
			if (sort === 'type' && $(item).data('type') !== lastType) {
				lastType = $(item).data('type');
				$('<li class="typeHeading">').append(
					$('<img alt="" width="20" height="20">').attr('src', '/images/icons/' + $(item).data('icon')),
					$('<span>').text(' ' + $(item).data('typename'))
				).appendTo(list);
			}
			list.append(item);
		});
		update();
		return false;
	});

	more.click(function() {
		shown += step;
		update();
		return false;
	});
}

function returnToMap() {
	var lat = $("#map").data("lat");
	var lng = $("#map").data("lng");
	var mapUrl = lat ? "/#!map/9/" + lat + "/" + lng : "/";
	var fromMap = false;
	try {
		fromMap = new URL(document.referrer).host === window.location.host;
	} catch (e) { }
	// Back to where the visitor came from on the map, if this tab came from there. A page opened in a
	// new tab, from a link or a bookmark has no such history, so go to the area on the map instead.
	if (fromMap && window.history.length > 1) {
		window.history.back();
		// If going back did nothing, go to the map anyway
		var timer = setTimeout(function() { window.location.href = mapUrl; }, 500);
		window.addEventListener('pagehide', function() { clearTimeout(timer); }, {once: true});
	} else {
		window.location.href = mapUrl;
	}
}

function moveInfo() {
	var maxWidth = 570;
	var screenWidth = $(window).width();
	var left = 0;
	var top = 0;
	var divWidth;

	if (maxWidth > screenWidth) maxWidth = screenWidth - 20;

	if (screenWidth < 600) {
		divWidth = screenWidth - 20;
	} else {
		divWidth = maxWidth;
		left = (screenWidth - (divWidth + 20)) / 2;
		top = 15;
	}

	$('.content-box').css({
		position: 'absolute',
		top: top,
		left: left,
		width: divWidth
	});
}
