// Trail areas (Ledområden) on the map page: the list in the info page, the map layer and the
// create/edit form. Uses L.AreaEditor (js/area-editor.js) for the polygon.
var TrailArea = (function() {
	'use strict';

	var overlay = L.layerGroup();
	var highlight = null;
	var form = null; // the area being created or changed, while the form is open

	var style = {fillOpacity: 0.2, color: '#d38356', fillColor: '#dfd743', weight: 2};
	var othersStyle = {fillOpacity: 0.04, color: '#5a6b8c', fillColor: '#5a6b8c', weight: 2, dashArray: '6,5', interactive: false};

	// Same as TA_FEE_TYPES in inc/trailarea-lib.php
	var FEE_TYPES = {unknown: 'Vet ej', none: 'Ingen ledavgift', voluntary: 'Frivillig ledavgift / ledstöd',
		required: 'Obligatorisk ledavgift'};

	function feeText(type) {
		return type && type !== 'unknown' && FEE_TYPES[type] ? FEE_TYPES[type] : '';
	}

	function esc(text) {
		return $('<div>').text(text == null ? '' : String(text)).html();
	}

	function errorText(jqXHR) {
		var data = jqXHR && jqXHR.responseJSON;
		return (data && data.message) ? data.message : 'Kunde inte ansluta till servern, försök igen senare.';
	}

	function areaUrl(slug) {
		return 'trailarea/' + encodeURIComponent(slug);
	}

	// ---- list of areas, in the info page ----

	function list() {
		var box = $('.trailareaslist');
		var c = map.getCenter();
		box.html("<p>Laddar... <img src='images/ajax-loader.gif' width='16' height='16'></p>");

		// The nearest areas to the map centre, with distance
		$.getJSON('inc/trailareas.php', {lat: c.lat.toFixed(5), lng: c.lng.toFixed(5)}).done(function(data) {
			box.html(data.areas.length ? listTable(data.areas) : "<p>Inga ledområden är inlagda ännu.</p>");
		}).fail(function(jqXHR) {
			box.html('<p>' + esc(errorText(jqXHR)) + '</p>');
		});

		$.getJSON('inc/trailareas.php', {me: 1}).done(function(data) {
			$('.newTrailArea').toggle(data.canCreate);
			$('.newTrailAreaLogin').toggle(!data.canCreate);
		});
	}

	function listTable(rows) {
		var html = "<table class='trailareaTable'><tr><th>Namn</th><th>Avstånd</th><th>Ledlängd</th></tr>";
		$.each(rows, function(i, r) {
			html += "<tr><td><a href='#' class='zoomTrailArea' data-id='" + r.id + "' title='Visa på kartan'>" + esc(r.name) + "</a>";
			if (r.org_name) html += " <i class='fa fa-check-circle verifiedIcon' title='Förvaltas av " + esc(r.org_name) + "'></i>";
			html += "</td><td>" + (r.inside ? 'Här' : r.distance_km < 1 ? '&lt; 1 km' : Math.round(r.distance_km) + ' km') + "</td>";
			html += "<td>" + (r.km ? r.km + ' km' : '') + "</td></tr>";
		});
		return html + "</table><p class='gray trailareaNote'>Ledlängd är de leder som är inritade på kartan inom området. " +
			"Avstånd räknas från kartans mitt till områdets markör, och Här betyder att kartans mitt ligger inne i området.</p>";
	}

	// Close the info page, turn on the area layer and show one area with its popup
	function zoomTo(id) {
		$.getJSON('inc/trailareas.php', {id: id}).done(function(data) {
			var a = data.area;
			closeContenBox();
			$('.info').hide();
			clearHighlight();
			hideIntro();
			if (!map.hasLayer(overlay)) map.addLayer(overlay);
			if (a.polygon) {
				var bounds = L.polygon(a.polygon).getBounds();
				map.fitBounds(bounds);
				L.popup().setLatLng(bounds.getCenter()).setContent(popupHtml(a)).openOn(map);
			} else {
				highlight = L.marker([a.lat, a.lng], {icon: iconType['l']}).addTo(map);
				map.setView([a.lat, a.lng], 9);
				highlight.bindPopup(popupHtml(a)).openPopup();
				highlight.on('popupclose', clearHighlight);
			}
		}).fail(function(jqXHR) {
			showAlert(esc(errorText(jqXHR)));
		});
	}

	function clearHighlight() {
		if (highlight) {
			var layer = highlight;
			highlight = null;
			map.removeLayer(layer);
		}
	}

	function popupHtml(a) {
		var html = "<b>" + esc(a.name) + "</b>";
		if (a.km) html += "<br>ca " + a.km + " km inritade leder";
		if (feeText(a.fee_type)) html += "<br>" + esc(feeText(a.fee_type));
		if (a.org_name) html += "<br><span class='gray'>Förvaltas av " + esc(a.org_name) + "</span>";
		html += "<br><a href='" + areaUrl(a.slug) + "'>Visa information</a>";
		return html;
	}

	// ---- map layer "Visa ledområden" ----

	// All areas with a polygon, fetched once per page and shared by the layer, the area button and the
	// form's background, so moving the map doesn't ask the server. Reloaded after a save.
	var layerAreas = []; // {area, latlngs, km2, bounds}
	var areasRequest = null;

	function getAreas(reload) {
		if (areasRequest && !reload) return areasRequest;
		areasRequest = $.getJSON('inc/trailareas.php').then(function(data) {
			layerAreas = $.map(data.areas, function(a) {
				return {area: a, latlngs: a.polygon, bounds: L.latLngBounds(a.polygon),
					km2: L.AreaEditor.areaKm2(L.polygon(a.polygon).getLatLngs()[0])};
			});
			return layerAreas;
		});
		areasRequest.fail(function() { areasRequest = null; });
		return areasRequest;
	}

	// The areas a point is in, smallest first, so a club's area comes before a county that covers it
	function areasAt(latlng) {
		return $.grep(layerAreas, function(entry) {
			return entry.bounds.contains(latlng) && pointInPolygon(latlng, entry.latlngs);
		}).sort(function(x, y) { return x.km2 - y.km2; });
	}

	function loadLayer() {
		getAreas().done(function(entries) {
			overlay.clearLayers();
			$.each(entries, function(i, entry) {
				L.polygon(entry.latlngs, style).on('click', function(e) {
					showAreasAt(e.latlng, entry.area);
				}).addTo(overlay);
			});
		});
	}

	// Areas can overlap, e.g. a club inside a larger area. A click shows every area under it,
	// smallest first, so the areas underneath can be reached too.
	function showAreasAt(latlng, clicked) {
		var hits = areasAt(latlng);
		if (!hits.length) hits = [{area: clicked, km2: 0}];
		var html = $.map(hits, function(entry) {
			return "<div class='trailareaPopupItem'>" + popupHtml(entry.area) + "</div>";
		}).join('');
		L.popup().setLatLng(latlng).setContent(html).openOn(map);
	}

	// Ray casting; latlngs is [[lat, lng], ...]
	function pointInPolygon(latlng, latlngs) {
		var x = latlng.lng, y = latlng.lat, inside = false;
		for (var i = 0, j = latlngs.length - 1; i < latlngs.length; j = i++) {
			var xi = latlngs[i][1], yi = latlngs[i][0], xj = latlngs[j][1], yj = latlngs[j][0];
			if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
		}
		return inside;
	}

	// ---- on the map: intro banner at the top, area button at the bottom ----

	var INTRO_KEY = 'trailareaIntroDone';
	var LAYER_COOKIE = 'trailareaLayer';
	var BUTTON_MIN_ZOOM = 9;
	var intro = null, areaButton = null, insideTimer = null, layersControl = null;

	function storageGet(key) {
		try { return window.localStorage.getItem(key); } catch (e) { return null; }
	}

	function storageSet(key, value) {
		try { window.localStorage.setItem(key, value); } catch (e) { }
	}

	function showIntro() {
		if (storageGet(INTRO_KEY) || map.hasLayer(overlay)) return;
		intro = L.DomUtil.create('div', 'trailareaIntro', map.getContainer());
		intro.innerHTML = "<span class='trailareaIntroText'>Nytt: visa ledområden på kartan</span>" +
			"<span class='trailareaIntroClose' title='Stäng'>&times;</span>";
		L.DomEvent.disableClickPropagation(intro);
		L.DomEvent.disableScrollPropagation(intro);
		$(intro).find('.trailareaIntroText').on('click', function() {
			map.addLayer(overlay);
			hideIntro();
			// Open the layer chooser, so the user sees where the layer is turned on and off
			if (layersControl) layersControl.expand();
		});
		$(intro).find('.trailareaIntroClose').on('click', hideIntro);
		fitBetweenControls(intro, 'top');
	}

	// Place a box in the free space between the left and right map controls (top or bottom row),
	// so it never hides them. The text wraps when the space is narrow, as on phones.
	function fitBetweenControls(box, row) {
		if (!box) return;
		var mapRect = map.getContainer().getBoundingClientRect();
		var left = 10, right = mapRect.width - 10;
		// On a phone the top row is full, so css/map.css puts the banner below it
		var phone = mapRect.width < PANEL_BREAKPOINT;
		if (row === 'top' && !phone) {
			$(map.getContainer()).find('.mapActions').each(function() {
				left = Math.max(left, this.getBoundingClientRect().right - mapRect.left + 8);
			});
		}
		if (row === 'bottom' || !phone) $(map.getContainer()).find('.leaflet-' + row + '.leaflet-right .leaflet-control:visible').each(function() {
			var rect = this.getBoundingClientRect();
			// Skip the attribution line and wide notices, which lie below or over everything anyway
			if ($(this).hasClass('leaflet-control-attribution') || rect.width > mapRect.width / 2) return;
			right = Math.min(right, rect.left - mapRect.left - 8);
		});
		var width = Math.max(120, right - left);
		box.style.maxWidth = width + 'px';
		box.style.left = (left + width / 2) + 'px';
	}

	function fitBoxes() {
		fitBetweenControls(intro, 'top');
		if (areaButton && areaButton.style.display !== 'none') fitBetweenControls(areaButton, 'bottom');
	}

	function hideIntro() {
		storageSet(INTRO_KEY, '1');
		if (intro) {
			$(intro).remove();
			intro = null;
		}
	}

	function createAreaButton() {
		areaButton = L.DomUtil.create('a', 'trailareaButton', map.getContainer());
		areaButton.style.display = 'none';
		L.DomEvent.disableClickPropagation(areaButton);
		L.DomEvent.disableScrollPropagation(areaButton);
	}

	// When the map centre is inside an area and the map is zoomed in, show a button to its page
	function checkInside() {
		clearTimeout(insideTimer);
		if (map.getZoom() < BUTTON_MIN_ZOOM || form) {
			areaButton.style.display = 'none';
			return;
		}
		insideTimer = setTimeout(function() {
			getAreas().done(function() {
				var hits = areasAt(map.getCenter());
				if (!hits.length || map.getZoom() < BUTTON_MIN_ZOOM || form) {
					areaButton.style.display = 'none';
					return;
				}
				var area = hits[0].area;
				areaButton.href = areaUrl(area.slug);
				areaButton.title = 'Information om ledområdet';
				$(areaButton).html(svgIcon('area') + "<span><span class='trailareaButtonLabel'>Ledområde: </span>" + esc(area.name) + '</span>' + svgIcon('next'))
					.attr('aria-label', 'Ledområde: ' + area.name);
				areaButton.style.display = '';
				fitBetweenControls(areaButton, 'bottom');
			});
		}, 200);
	}

	function init(control) {
		layersControl = control;
		$(window).on('resize', fitBoxes);
		map.on('overlayadd', function(e) {
			if (e.layer === overlay) {
				loadLayer();
				hideIntro();
				createCookie(LAYER_COOKIE, '1', 365);
				// Count it in the visitor statistics (admin "Mest visade sidor")
				if (window.trackPageview) trackPageview('overlayadd/ledomraden');
			}
		});
		map.on('overlayremove', function(e) {
			if (e.layer === overlay) eraseCookie(LAYER_COOKIE);
		});
		// Turn the layer on again if it was on at the last visit. The layers control isn't on the map
		// yet, so no overlayadd event comes: load the areas here.
		if (readCookie(LAYER_COOKIE) === '1') {
			map.addLayer(overlay);
			loadLayer();
		}

		createAreaButton();
		map.on('moveend', checkInside);
		checkInside();
		// After skoterleder.js has added all map controls, so the free space can be measured
		setTimeout(showIntro, 300);

		$(document).on('click', '.gettrailarea', function() {
			list();
		});
		$(document).on('click', '.newTrailArea', function() {
			startCreate();
			return false;
		});
		$(document).on('click', '.zoomTrailArea', function() {
			zoomTo($(this).data('id'));
			return false;
		});
		$(document).on('click', '.editTrailArea', function() {
			map.closePopup();
			startEdit($(this).data('id'));
			return false;
		});
	}

	// ---- create and edit ----

	function requireLogin(callback) {
		$.getJSON('inc/trailareas.php', {me: 1}).done(function(data) {
			if (data.canCreate) {
				callback();
			} else {
				showAlert('Du behöver vara inloggad för att lägga till eller ändra ledområden.');
				showUserPage();
			}
		});
	}

	function startCreate() {
		requireLogin(function() {
			var c = map.getCenter();
			open({id: 0, version: 0, name: '', description: '', fee_type: 'unknown', trail_fee: '', membership: '', link1: '', link2: '', link3: '',
				lat: c.lat, lng: c.lng, polygon: null});
		});
	}

	function startEdit(id) {
		requireLogin(function() {
			$.getJSON('inc/trailareas.php', {id: id}).done(function(data) {
				var a = data.area;
				if (!a.canEdit) {
					if (a.state === 'verified') {
						showAlert('Området förvaltas av ' + esc(a.org_name) + ' och kan bara ändras av dem.');
					} else {
						showAlert('Området är låst och kan inte ändras just nu.');
					}
					return;
				}
				open(a);
			}).fail(function(jqXHR) {
				showAlert(esc(errorText(jqXHR)));
			});
		});
	}

	function open(area) {
		close();
		clearHighlight();
		map.closePopup();
		Measure.stop();
		form = {
			area: area,
			values: $.extend({}, area),
			editor: new L.AreaEditor(map, style),
			marker: L.marker([area.lat, area.lng], {draggable: true, icon: iconType['l'], zIndexOffset: 2000}).addTo(map),
			preview: null,
			others: L.layerGroup().addTo(map),
			hadOverlay: map.hasLayer(overlay)
		};
		// The clickable layer would get in the way of drawing; show the other areas as a background instead
		if (form.hadOverlay) map.removeLayer(overlay);
		showOthers(form);
		form.marker.dragging.disable();
		form.editor.on('change', areaChanged);
		areaButton.style.display = 'none';
		showPreview();
		newHash(area.id ? '#!trailarea/' + area.id + '/edit' : '#!trailarea/new');
		if (area.polygon) map.fitBounds(L.polygon(area.polygon).getBounds());
		else map.setView([area.lat, area.lng], Math.max(map.getZoom(), 8));
		stepInfo();
	}

	function close() {
		if (!form) return;
		form.editor.stop();
		map.removeLayer(form.marker);
		if (form.preview) map.removeLayer(form.preview);
		map.removeLayer(form.others);
		if (form.hadOverlay) map.addLayer(overlay);
		$("#shareBox").empty().hide();
		form = null;
		checkInside();
	}

	// All other areas, not clickable, with their names, so it's easy to see where they are
	// while drawing. Clicks go through to the map and the editor.
	function showOthers(current) {
		getAreas().done(function(entries) {
			if (form !== current) return; // the form was closed or reopened meanwhile
			$.each(entries, function(i, entry) {
				var a = entry.area;
				if (a.id === current.area.id) return;
				L.polygon(a.polygon, othersStyle).bindTooltip(esc(a.name), {permanent: true, direction: 'center',
					className: 'trailareaOtherName', interactive: false}).addTo(current.others).bringToBack();
			});
		});
	}

	function abort() {
		close();
		showInfo("about-trail-areas", "");
	}

	// The saved polygon, shown while the form is on another step
	function showPreview() {
		if (form.preview) map.removeLayer(form.preview);
		form.preview = form.values.polygon ? L.polygon(form.values.polygon, $.extend({}, style, {interactive: false})).addTo(map) : null;
	}

	function title() {
		return form.area.id ? 'Ändra ledområde' : 'Nytt ledområde';
	}

	// Steps 1 and 4 use the info box; steps 2 and 3 a small box on the map, so the map can be used
	function showContentBox(html) {
		$("#shareBox").empty().hide();
		hidebox('#showMarkerBox');
		$('.info').hide();
		$(".dynamic-text").empty().append(html).show();
		moveInfo();
		$('.content-box').css('height', '');
		$('#grayout').show();
		$('.content-box').slideDown(300);
	}

	function showMapBox(html) {
		$('.content-box').hide();
		$('#grayout').hide();
		$('.dynamic-text').empty();
		$("#shareBox").empty().append($("<div class='trailareaBox'>").append(html)).show();
	}

	function stepInfo() {
		var v = form.values;
		var html = $("<form class='trailareaForm' action='#'>" +
			"<div class='header'><h2>" + title() + "</h2></div>" +
			"<p class='gray'>Steg 1 av 4: Uppgifter</p>" +
			"<p>Namn på ledområdet<br><input type='text' name='name' maxlength='100'></p>" +
			"<p>Beskrivning/information<br><textarea name='description' rows='6' maxlength='5000'></textarea></p>" +
			"<p>Ledavgift<br>" + $.map(FEE_TYPES, function(label, key) {
				return "<label class='feeChoice'><input type='radio' name='fee_type' value='" + key + "'> " + label + "</label>";
			}).join('') + "</p>" +
			"<p>Om ledavgiften<br><span class='gray'>Till exempel pris, vad den gäller och var man betalar.</span><br>" +
			"<textarea name='trail_fee' rows='3' maxlength='2000'></textarea></p>" +
			"<p>Medlemskap<br><span class='gray'>Till exempel medlemsavgift och vad medlemskapet ger.</span><br>" +
			"<textarea name='membership' rows='3' maxlength='2000'></textarea></p>" +
			"<p>Webbsida, länk 1<br><input type='text' name='link1' maxlength='250' placeholder='https://'></p>" +
			"<p>Webbsida, länk 2<br><input type='text' name='link2' maxlength='250'></p>" +
			"<p>Webbsida, länk 3<br><input type='text' name='link3' maxlength='250'></p>" +
			"<p class='alerttext taError'></p>" +
			"<p class='floatRight'><input type='button' value='Avbryt' class='inputbutton taAbort'> " +
			"<input type='submit' value='Nästa' class='inputbutton'></p><div class='clearboth'></div></form>");
		$.each(['name', 'description', 'trail_fee', 'membership', 'link1', 'link2', 'link3'], function(i, key) {
			html.find("[name='" + key + "']").val(v[key] || '');
		});
		html.find("[name='fee_type'][value='" + (FEE_TYPES[v.fee_type] ? v.fee_type : 'unknown') + "']").prop('checked', true);
		showContentBox(html);
		html.find('.taAbort').click(function() { abort(); return false; });
		html.submit(function() {
			$.each(['name', 'description', 'trail_fee', 'membership', 'link1', 'link2', 'link3'], function(i, key) {
				v[key] = $.trim(html.find("[name='" + key + "']").val());
			});
			v.fee_type = html.find("[name='fee_type']:checked").val() || 'unknown';
			if (!v.name) {
				html.find('.taError').text('Området måste ha ett namn.');
				return false;
			}
			stepPosition();
			return false;
		});
	}

	function stepPosition() {
		var box = $("<div><h3>Steg 2 av 4: Position</h3>" +
			"<p>Dra markören till områdets mitt, till exempel centralorten.</p>" +
			"<p class='boxButtons'><input type='button' value='Avbryt' class='inputbutton taAbort'> " +
			"<input type='button' value='Föregående' class='inputbutton taPrev'> " +
			"<input type='button' value='Nästa' class='inputbutton taNext'></p></div>");
		showMapBox(box);
		form.marker.dragging.enable();
		var leave = function() {
			form.marker.dragging.disable();
			var ll = form.marker.getLatLng();
			form.values.lat = ll.lat;
			form.values.lng = ll.lng;
		};
		box.find('.taPrev').click(function() { leave(); stepInfo(); });
		box.find('.taNext').click(function() { leave(); stepArea(); });
		box.find('.taAbort').click(function() { abort(); });
	}

	function stepArea() {
		var box = $("<div><h3>Steg 3 av 4: Område</h3>" +
			"<p class='taHelp'></p><p class='taAreaInfo'></p>" +
			"<p><input type='button' value='Ångra' class='inputbutton taUndo'> " +
			"<input type='button' value='Rita om' class='inputbutton taRedraw'> " +
			"<input type='button' value='Utan yta' class='inputbutton taNoArea'></p>" +
			"<p class='boxButtons'><input type='button' value='Avbryt' class='inputbutton taAbort'> " +
			"<input type='button' value='Föregående' class='inputbutton taPrev'> " +
			"<input type='button' value='Nästa' class='inputbutton taNext'></p></div>");
		showMapBox(box);
		if (form.preview) map.removeLayer(form.preview);
		form.preview = null;

		if (form.values.polygon) form.editor.edit(form.values.polygon);
		else form.editor.draw();

		var leave = function() {
			form.editor.finish();
			if (form.editor.isClosed()) {
				form.values.polygon = $.map(form.editor.getLatLngs(), function(ll) { return [[ll.lat, ll.lng]]; });
			}
			form.editor.stop();
			showPreview();
		};
		box.find('.taUndo').click(function() { form.editor.undo(); });
		box.find('.taRedraw').click(function() { form.editor.draw(); });
		box.find('.taNoArea').click(function() {
			form.editor.stop();
			form.values.polygon = null;
			showPreview();
			stepPreview();
		});
		box.find('.taPrev').click(function() { leave(); stepPosition(); });
		box.find('.taNext').click(function() {
			form.editor.finish();
			if (!form.editor.isClosed()) {
				box.find('.taAreaInfo').html("<span class='alerttext'>Ytan är inte klar. Sätt ut minst tre hörn och klicka på det första för att stänga den, eller välj Utan yta.</span>");
				return;
			}
			if (!form.editor.isValid()) return;
			leave();
			stepPreview();
		});
		box.find('.taAbort').click(function() { abort(); });
	}

	function areaChanged(e) {
		if (!form) return;
		var box = $('#shareBox');
		box.find('.taUndo').prop('disabled', !e.canUndo);
		box.find('.taNoArea').val(form.values.polygon ? 'Ta bort ytan' : 'Utan yta');
		if (!e.closed) {
			box.find('.taHelp').text(e.count < 3
				? 'Klicka på kartan för att sätta ut hörnen. Du kan flytta kartan mellan klicken.'
				: 'Klicka på det första hörnet (eller dubbelklicka) för att stänga ytan.');
			box.find('.taAreaInfo').text(e.count ? e.count + ' hörn' : '');
			return;
		}
		box.find('.taHelp').text('Dra i hörnen för att flytta dem. Dra eller klicka i en ljus punkt för att lägga till ett hörn. ' +
			'Klicka på ett hörn för att ta bort det. Dra i mitten för att flytta hela ytan.');
		var info = e.count + ' hörn, ' + formatArea(e.areaKm2);
		if (e.selfIntersects) info += "<br><span class='alerttext'>Kanterna korsar varandra. Flytta hörnen så att de inte gör det.</span>";
		box.find('.taAreaInfo').html(info);
	}

	function formatArea(km2) {
		return (km2 < 10 ? km2.toFixed(1) : Math.round(km2)).toString().replace('.', ',') + ' km²';
	}

	function stepPreview() {
		var v = form.values;
		var html = "<div class='header'><h2>" + title() + "</h2></div>" +
			"<p class='gray'>Steg 4 av 4: Granska och spara</p>" +
			"<div class='trailareaPreview'>" +
			"<p><b>" + esc(v.name) + "</b></p>";
		if (v.description) html += "<p>" + esc(v.description).replace(/\n/g, '<br>') + "</p>";
		html += "<p><i>Ledavgift:</i> " + esc(FEE_TYPES[v.fee_type] || FEE_TYPES.unknown) + "</p>";
		if (v.trail_fee) html += "<p><i>Om ledavgiften:</i> " + esc(v.trail_fee).replace(/\n/g, '<br>') + "</p>";
		if (v.membership) html += "<p><i>Medlemskap:</i> " + esc(v.membership).replace(/\n/g, '<br>') + "</p>";
		$.each([v.link1, v.link2, v.link3], function(i, link) {
			if (link) html += "<p>" + esc(link) + "</p>";
		});
		html += "<p><i>Yta:</i> " + (v.polygon
			? v.polygon.length + " hörn, " + formatArea(L.AreaEditor.areaKm2($.map(v.polygon, function(p) { return L.latLng(p[0], p[1]); })))
			: "ingen") + "</p></div>";
		html += "<p>Vad har du ändrat? (visas i historiken, frivilligt)<br><input type='text' class='taComment' maxlength='250'></p>";
		html += "<p class='alerttext taError'></p>";
		html += "<p class='floatRight'><input type='button' value='Avbryt' class='inputbutton taAbort'> " +
			"<input type='button' value='Föregående' class='inputbutton taPrev'> " +
			"<input type='button' value='Spara' class='inputbutton savebutton taSave'></p><div class='clearboth'></div>";
		var box = $("<div>").html(html);
		showContentBox(box);
		box.find('.taAbort').click(function() { abort(); });
		box.find('.taPrev').click(function() { stepArea(); });
		box.find('.taSave').click(function() {
			var button = $(this).prop('disabled', true);
			box.find('.taError').text('Sparar...');
			save(box.find('.taComment').val(), function(message) {
				button.prop('disabled', false);
				box.find('.taError').text(message);
			});
		});
	}

	function save(comment, onError) {
		var v = form.values;
		$.ajax({
			url: 'inc/savetrailarea.php',
			method: 'POST',
			dataType: 'json',
			data: {
				id: form.area.id || '',
				version: form.area.version || '',
				name: v.name,
				description: v.description,
				fee_type: v.fee_type,
				trail_fee: v.trail_fee,
				membership: v.membership,
				link1: v.link1,
				link2: v.link2,
				link3: v.link3,
				lat: v.lat,
				lng: v.lng,
				polygon: v.polygon ? JSON.stringify(v.polygon) : '',
				comment: comment
			}
		}).done(function(data) {
			close();
			showAlert(data.unchanged ? 'Inget var ändrat.' : 'Sparat');
			getAreas(true).done(function() {
				if (map.hasLayer(overlay)) loadLayer();
				checkInside();
			});
			setTimeout(function() { showInfo("about-trail-areas", ""); }, 800);
		}).fail(function(jqXHR) {
			onError(errorText(jqXHR));
		});
	}

	// #!trailarea/new and #!trailarea/<id>/edit
	function route(parts) {
		if (parts[1] === 'new') startCreate();
		else if (/^\d+$/.test(parts[1] || '') && parts[2] === 'edit') startEdit(parts[1]);
	}

	return {
		overlay: overlay,
		init: init,
		list: list,
		fitBoxes: fitBoxes,
		show: function() {
			map.addLayer(overlay);
			hideIntro();
		},
		route: route,
		startCreate: startCreate,
		startEdit: startEdit,
		close: close,
		isEditing: function() { return form !== null; }
	};
})();
