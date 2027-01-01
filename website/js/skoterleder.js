var map;
var version;
var newVersion;
var newVersionFlag;
var reloadFlag;
var lastActiveTime;
var lastVersionCheckTime;
var expires;
var markers;
var poiIcons;
var poiIconsLoaded = false;
var dataCache = [];
var icon = [];
var iconType = [];
var marker = [];
var iconSize;
var baseLayer;
var popup;
var timeout = new Date().getTime() + 1*60*1000; //add 1 minutes;
var paperRatio = 1.45;
var rectangle;
var swHandel;
var neHandel;
var seHandel;
var nwHandel;
var centerHandel;
var link_marker;
var lastHash;
var olat;
var olng;
var touchDev, userEmail, $userName;
var selectedPolygon, jsonPolygon, polygonLayer, area;
var maxArea = 300;


// Unique user id, only used for statistics
var uid = 'xxxxxxxxxxxxxxxx'.replace(/[x]/g, function(c) {
    var r = Math.random()*16|0, v = c == 'x' ? r : (r&0x3|0x8);
    return v.toString(16);
});
	
$(document).ready(function() {
	
	$.ajaxSetup({ cache: false });
	swedishTimeago();
	checkForUppdates();
	// tap: false, or Leaflet 1.7.1 sends every click twice in Safari, so a button that turns something on turns it off again
	map = new L.Map('map', {center: new L.LatLng(64, 16), zoom: 6, zoomControl: false, tap: false});
	watchPanels();
	
	touchDev = false;
	if( /Android|webOS|iPhone|iPad|iPod|BlackBerry/i.test(navigator.userAgent) ) {
		touchDev = true;
	}

	moveAlertbox();
	getUser();
	
	// Buttons on the map. Their clicks are handled further down, by class name
	var userButton = L.Control.extend({
		options: {
				position: 'topright'
		},
		onAdd: function (map) {
				var container = L.DomUtil.create('div', 'leaflet-bar' );
				container.innerHTML = '<a href="#" class="openUserPage mapButton" title="Min sida" aria-label="Min sida">' + svgIcon('user') + '<span>Min sida</span></a>';
				return container;
		}
	});
	// Not a Leaflet control: on phones the menu button is at the top and the two others at the bottom
	function addMapActions() {
		var container = L.DomUtil.create('div', 'mapActions', map.getContainer());
		container.innerHTML = '<a href="#" class="showInfo mapButton primary">' + svgIcon('menu') + '<span>Meny</span></a> \
			<div class="mapActionsHelp"> \
			<a href="#" class="addMarker mapButton">' + svgIcon('addmarker') + '<span>Ny markör</span></a> \
			<a href="#" class="trailReport mapButton" title="Rapportera en led som ska ändras">' + svgIcon('warning') + '<span>Felaktig led</span></a> \
			</div>';
		L.DomEvent.disableClickPropagation(container);
		L.DomEvent.disableScrollPropagation(container);
	}
	// Which markers to show, in the same box as the map layers
	function addMarkerFilter(layersControl) {
		var list = $(layersControl.getContainer()).find('.leaflet-control-layers-list');
		list.prepend('<h3>Karta</h3>');
		list.find('.leaflet-control-layers-separator').after('<h3>Visa på kartan</h3>');
		list.append(' \
			<h3>Markörer</h3> \
			<div class="markerFilter"> \
			<label> \
				<input type="radio" id="showAllMarkers" name="querySelector" checked="checked"> \
				<span> Alla markörer</span> \
			</label> \
			<label> \
				<input type="radio" id="showNewMarkes" name="querySelector"> \
				<span> Nya och ändrade markörer</span> \
			</label> \
			<label> \
				<input type="radio" id="removeAllMarkers" name="querySelector"> \
				<span> Inga markörer</span> \
			</label> \
			</div>');
		$(layersControl.getContainer()).find('.leaflet-control-layers-toggle')
			.attr({title: 'Kartlager', 'aria-label': 'Kartlager'}).addClass('mapButton').html(svgIcon('layers') + '<span>Kartlager</span>');
	}
	var addShareButton = L.Control.extend({
		options: {
				position: 'bottomright'
		},
		onAdd: function (map) {
			var container = L.DomUtil.create('div', 
				'leaflet-control-share leaflet-bar leaflet-control shareMap');
				
			container.innerHTML += '<a href="#" class="leaflet-bar-part leaflet-bar-part-single" title="Dela/Spara kartbild">' + svgIcon('share') + '</a>';
			return container;
		}
	});
	var addPrintButton = L.Control.extend({
		options: {
				position: 'bottomright'
		},
		onAdd: function (map) {
			var container = L.DomUtil.create('div', 
				'leaflet-control-print leaflet-bar leaflet-control printMap');
				
			container.innerHTML += '<a href="#" class="leaflet-bar-part leaflet-bar-part-single" title="Skriv ut kartan">' + svgIcon('print') + '</a>';
			return container;
		}
	});
	function addLocateControl() {
		// add location control to global name space for testing only
		// on a production site, omit the "lc = "!
		lc = L.control.locate({
			position: 'bottomright',
			follow: true,
			onLocationError: function(err) {showAlert("Kunde inte hitta din position<br><p class='textlinkmini'>"+err.message+"</p>");console.log(err);},
			strings: {
				title: "Visa var jag är",  // title of the locate control
				popup: "Du är inom ca {distance} {unit} från denna punkt.",  // text to appear if user clicks on circle
			},
			locateOptions: {
				maxZoom: 14,
				enableHighAccuracy: true,
				watch:true,
			},
			// range circle
			circleStyle: {
				color: '#F9B8D2',
				fillColor: '#F9B8D2',
				fillOpacity: 0.40,
				opacity: 0.7
	        },
			// inner marker
			markerStyle: {
				color: '#CC0000',
				fillColor: '#CC0000',
			},
		}).addTo(map);
		$(lc.getContainer()).find('a').html(svgIcon('locate'));
	}

	var skoterleder = new L.tileLayer('https://tiles.skoterleder.org/tiles/{z}/{x}/{y}.png', {
		maxZoom: 16,
		maxNativeZoom: 14,
		attribution: '&copy; <a href="http://openstreetmap.org">OpenStreetMap</a> bidragsgivare, Imagery &copy; <a href="http://skoterleder.org">Skoterleder.org</a>, <a href="http://creativecommons.org/licenses/by-sa/2.0/">CC-BY-SA</a>'
	});
	var topografisk = new L.tileLayer('https://lm.skoterleder.org/topo/{z}/{x}/{y}.png', {
		maxZoom: 16,
		maxNativeZoom: 17,
		attribution: '&copy; <a href="https://www.lantmateriet.se/">Lantmäteriet</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.sv">CC BY 4.0</a>'
	});	
    var bingLayer = new L.tileLayer.azureMaps({
		authOptions: {authType: 'subscriptionKey', clientId: b_clientId, subscriptionKey: b_subscriptionKey},
		tilesetId: 'microsoft.imagery'
	});
	var osm = new L.tileLayer('http://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
		maxZoom: 16,
		attribution: '© <a href="http://openstreetmap.org">OpenStreetMap</a> bidragsgivare, <a href="http://creativecommons.org/licenses/by-sa/2.0/">CC-BY-SA</a>'
	});
	var overl = new L.tileLayer('https://overl.skoterleder.org/tiles/{z}/{x}/{y}.png', {
		maxZoom: 16,
		maxNativeZoom: 16,
		attribution: '&copy; <a href="http://openstreetmap.org">OpenStreetMap</a> bidragsgivare, Imagery &copy; <a href="http://skoterleder.org">Skoterleder.org</a>, <a href="http://creativecommons.org/licenses/by-sa/2.0/">CC-BY-SA</a>'
	});
	var info = new L.tileLayer('https://overl.skoterleder.org/info/{z}/{x}/{y}.png', {
		maxZoom: 16,
		maxNativeZoom: 16,
		attribution: '&copy; <a href="http://openstreetmap.org">OpenStreetMap</a> bidragsgivare, Imagery &copy; <a href="http://skoterleder.org">Skoterleder.org</a>, <a href="http://creativecommons.org/licenses/by-sa/2.0/">CC-BY-SA</a>'
	});

	var ggl = new L.gridLayer.googleMutant({type:'roadmap'});
	var ggh = new L.gridLayer.googleMutant({type:'hybrid'});
	var ggt = new L.gridLayer.googleMutant({type:'terrain'});

	map.addLayer(skoterleder);
	var layersControl = new L.Control.Layers( {
				'Skoterleder.org':skoterleder, 
				'Topografisk':topografisk, 
				//'Bing Maps':bingLayer,
				'Open Street Map':osm, 
				'Google Road':ggl, 'Google Satelit':ggh, 'Google Terräng':ggt},
				{'Visa skoterleder':overl, 'Visa information':info, 'Visa ledområden':TrailArea.overlay }
			);
	TrailArea.init(layersControl);

	addMapActions();
	TrailReport.init();
	map.addControl(new userButton());
	map.addControl(layersControl);
	addMarkerFilter(layersControl);
	// The first one ends up at the bottom
	map.addControl(L.control.zoom({position: 'bottomright', zoomInTitle: 'Zooma in', zoomOutTitle: 'Zooma ut'}));
	addLocateControl();
	map.addControl(new addShareButton());
	map.addControl(new addPrintButton());
	Measure.init();
	BackButton.init();

	// Icons from http://mapicons.nicolasmollet.com/
	icon[1] = 'images/icons/snowmobile-green.png';
	icon[2] = 'images/icons/information.png';
	icon[3] = 'images/icons/treedown.png';
	icon[4] = 'images/icons/caution.png';
	icon[5] = 'images/icons/fixmap.png';
	icon[6] = 'images/icons/parking.png';
	icon[7] = 'images/icons/coffee.png';
	icon[500] = 'images/icons/fuel.png';
	icon[501] = 'images/icons/shelter.png';
	icon[502] = 'images/icons/wildernesshut.png';
	
	iconType[0] = L.icon({
		iconUrl: 'images/icons/question.png',
		iconSize:	 [32, 37], // size of the icon
		iconAnchor:   [16, 37], // point of the icon which will correspond to marker's location
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});
	iconType[1] = L.icon({
		iconUrl: 'images/icons/snowmobile-green.png',
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});
	iconType[2] = L.icon({
		iconUrl: 'images/icons/information.png',
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});
	iconType[3] = L.icon({
		iconUrl: 'images/icons/treedown.png',
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});
	iconType[4] = L.icon({
		iconUrl: 'images/icons/caution.png',
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});
	iconType[5] = L.icon({
		iconUrl: 'images/icons/fixmap.png',
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});
	iconType[6] = L.icon({
		iconUrl: 'images/icons/parking.png',
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});
	iconType[7] = L.icon({
		iconUrl: 'images/icons/coffee.png',
		popupAnchor:  [0, -33] // point from which the popup should open relative to the iconAnchor
	});

	iconType[500] = L.icon({
		iconUrl: 'images/icons/fuel.png',
		iconSize:	 [20, 20], // size of the icon
		iconAnchor:   [10, 10], // point of the icon which will correspond to marker's location
	});
	iconType[501] = L.icon({
		iconUrl: 'images/icons/shelter.png',
		iconSize:	 [20, 20], // size of the icon
		iconAnchor:   [10, 10], // point of the icon which will correspond to marker's location
	});
	iconType[502] = L.icon({
		iconUrl: 'images/icons/wildernesshut.png',
		iconSize:	 [20, 20], // size of the icon
		iconAnchor:   [10, 10], // point of the icon which will correspond to marker's location
	});
	
	iconType['move'] = L.icon({
		iconUrl: 'images/icons/move.png',
		iconSize:	 [35, 35], // size of the icon
		iconAnchor:   [17, 17], // point of the icon which will correspond to marker's location
		popupAnchor:  [17, 0] // point from which the popup should open relative to the iconAnchor
	});
	iconType['corner'] = L.icon({
		iconUrl: 'images/icons/corner.png',
		iconSize:	 [14, 14], // size of the icon
		iconAnchor:   [7, 7], // point of the icon which will correspond to marker's location
		popupAnchor:  [7, 0] // point from which the popup should open relative to the iconAnchor
	});	
	iconType['l'] = L.icon({
		iconUrl: 'images/icons/map22-1.png',
		iconSize:	 [22, 33], // size of the icon
		iconAnchor:   [11, 33], // point of the icon which will correspond to marker's location
		popupAnchor:  [11, -33] // point from which the popup should open relative to the iconAnchor
	});

	// Laddar alla markörer med lite fördröjning.
	setTimeout(function() {	
		loadmarkers();
	}, 1000);
	
	if (window.location.hash) {
		hashControll();
	}
	

	if ( readCookie("ack") != "ok" ) {
		showAlertMap(" \
		Välkommen! Kartan uppdateras av användarna och felaktigheter kan förekomma.<br /> \
		Lokala regler och lagar ska följas.	Respektera skyltning av leder och andra förbud.<br /> \
		Webbsidan använder kakor (cookies). \
		");
	}
	
	// Fix map size after return to map page
	$( document ).on("pageshow", "#mapPage", function() {
		map.invalidateSize(false);
	});
	
	map.on('startfollowing', function() {
		map.on('dragstart', lc.stopFollowing);
	}).on('stopfollowing', function() {
		map.off('dragstart', lc.stopFollowing);
	});

	map.on('dragend', function(e) {
		updateMapHash(); 
	});
	map.on('zoomend', function(e) {
		updateMapHash();
		dispalyMarkers();
	});
	map.on('popupopen', function() {
		$('body').addClass('popup-open');
	});
	map.on('popupclose', function(e) {
		$('body').removeClass('popup-open');
		updateMapHash(); 
	});

	map.on('baselayerchange', function(e) {
		baseLayer = "";
		if (e.name === "Topografisk" ) baseLayer = "lt";
		if (e.name === "Bing Maps" ) baseLayer = "bs";
		if (e.name === "Open Street Map" ) baseLayer = "o";
		if (e.name === "Google Road" ) baseLayer = "gr";
		if (e.name === "Google Satelit" ) baseLayer = "gs";
		if (e.name === "Google Terräng" ) baseLayer = "gt";
		
		setTimeout(function() {	
			if (e.name === "Skoterleder.org" ) {
				map.removeLayer(overl);
			} else {
				map.addLayer(overl);
			}
			layersControl._update();
		}, 200);

		updateMapHash();
		trackPageview('baselayerchange/'+baseLayer);
	});

	function updateMapHash(){
		var zoom = map.getZoom();
		var latlng = map.getCenter();
		var lat = latlng.lat.toFixed(4);
		var lng = latlng.lng.toFixed(4);
		var layer = "";
		if (baseLayer) var layer = "/" + baseLayer
		
		// The map can be moved beside the open menu; keep the link to what is open
		if (!$(".info").is(":visible")) newHash("#!map/" + zoom + "/" + lat + "/" + lng + layer)

		if(new Date().getTime() > timeout) {
			timeout = new Date().getTime() + 1*60*1000; //add 15 minutes;
			// console.log("New time");
			trackPageview(window.location.hash);
		}
		if (zoom > 7) savelocation(latlng);
	}

	function openMarkerPopup(a,show) {
		var title;
		var description;

		if (a > 0) {  // a kan vara både ett id eller ett objekt ifrån en markör. 
			var id=a;
			var linkin = true;
		} else {
			var id = a.layer.options.id;
			popup = L.popup( {offset: new L.Point(0, -27)})
				.setLatLng(a.latlng)
				.setContent("Laddar &nbsp;&nbsp;<img src='images/ajax-loader.gif'  width='16' height='16'>")
				.openOn(map);	
		}

		newHash("#!marker/"+id); 

		var loadtime = 0;
		if (typeof dataCache[id] != 'undefined') loadtime = dataCache[id].loadtime;
		
		if (loadtime > (new Date().getTime() - 60*1000)) {
			// Using cached data for 1 minute.
			dispalyMarker(id,dataCache[id],linkin,show);
		} else {
			$.getJSON('inc/getmarker.php?id='+id, function(data) {
				data.loadtime = new Date().getTime(); 
				dataCache[id] = data;

				dispalyMarker(id,data,linkin,show);
			})
			.fail(function(jqXHR, textStatus, errorThrown){ /* assign handler */
				//alert(jqXHR.responseText);
				//alert(textStatus);
				popup.setContent("Laddar &nbsp;&nbsp;<img src='images/ajax-loader.gif'  width='16' height='16'><br>" + jqXHR.responseText + " " + textStatus + " " + errorThrown)
			});	
		}
	}

	function dispalyMarker(id,data,linkin,show) {
		if (data.title === "error") {
			return false
		}

		var title = data.title;
		var description = data.description;
		var name = data.name;
		var showtime = data.createtime;
		var updatetime = data.updatetime;
		var latlng = data.latlng;
		var comments = data.comments;
		var popupWidth = Math.min(300, $(window).width() - 56);
		var hedline = "Skapad"
		if (updatetime) {	// if marker is change
			hedline = "Ändrad"
			showtime = updatetime;
		}
		var created = jQuery.timeago(showtime);			
		
		document.title = "Skoterleder.org - " + title;
		trackPageview(window.location.hash);
		
		var container = $('<div />');
		
		container.on('click', '.okLink', function() {
			loadMarkerPanel(id);
			return false;
			});
		container.on('click', '.linkZoom', function() {
			map.setView(latlng,11)
			newHash("#!marker/"+id); 
			return false;
		});	

		if (!linkin) map.removeLayer(popup); 	// Removing "laddar" popup

		var inactivText =""
		if (data.status != "1") inactivText ="<p class='alerttext'>Denna markör är inte aktiv och syns inte på kartan</p>";
		
		description = zParse.BBCodeToHtml(description);
		
		var when = hedline + " " + created;
		if ( data.name == "Import" ) when = "Importerad från OSM" + (updatetime ? ", ändrad " + created : "");

		container.addClass("markerPopup").html( inactivText + " \
			<h2>"+title+"</h2> \
			<p>"+description.replace(/\r?\n/g, '<br>')+"</p> \
			<p class='meta'>" + when + "</p> \
			<p class='meta'><span>" + svgIcon('comment') + countText(comments, "kommentar", "kommentarer") + "</span> \
			<span>" + svgIcon('eye') + "Visad " + countText(data.count, "gång", "gånger") + "</span></p> \
			<div class='popupButtons'> \
			<a href='#!marker/"+id+"/show' class='okLink btn primary'>Mer information</a> \
			<a href='#!marker/"+id+"' class='linkZoom btn secondary'>" + svgIcon('zoom') + "Zooma</a> \
			</div> \
			");
		
		var y=-27;
		if (data.type > 499 ) y=0;
		
		popup = L.popup( {offset: new L.Point(0, y),minWidth: popupWidth, maxWidth: popupWidth})
		.setLatLng(latlng)
		.setContent(container[0])
		.openOn(map);		

		if (linkin) map.setView(latlng,11);

		if (show === "show") {
			loadMarkerPanel(id);
		} else {
			newHash("#!marker/"+id); 
		}
		

	}

	function loadMarkerPanel(id){
		hideContentBox();
		$("#showMarkerBox").html(panelHeader("Markör")).append("<div class='panelBody'><p>Laddar...</p></div>");
		
		var loadtime = 0;
		if (typeof dataCache[id] != 'undefined') loadtime = dataCache[id].loadtime;
		
		if (loadtime > (new Date().getTime() - 60*1000)) {
			// Using cached data for 1 minute.
			dispalyMarkerPanel(id,dataCache[id]);
		} else {
			$.getJSON('inc/getmarker.php?id='+id, function(data) {
				data.loadtime = new Date().getTime();
				dataCache[id] = data;
				dispalyMarkerPanel(id,data);
			})
			.fail(function(jqXHR, textStatus, errorThrown){ /* assign handler */
					alert(jqXHR.responseText);
					alert(textStatus);
			});		
		}
		
		showbox('#showMarkerBox');
		
	}

	function dispalyMarkerPanel(id,data) {
		var changeMarkerLink = "";
		var shareUrl = serverUrl + "marker/?id=" + id;
		newHash("#!marker/"+ id + "/show","new");
		document.title = "Skoterleder.org - " + data.title;
		trackPageview(window.location.hash);

		$("#showMarkerBox").html(panelHeader("Markör"));

		var div = $("<div>").addClass("panelBody").appendTo("#showMarkerBox");
		
		$("#showMarkerBox .panelClose").click(closeMarkerBox);
		
		function closeMarkerBox() {
			hidebox('#showMarkerBox');
			document.title = "Skoterleder.org - Snöskoterkarta!"
			updateMapHash();
			setTimeout(function(){$("#showMarkerBox").empty()}, 700);
			return false;
		}

		div.on('click', '.changeMarkerLink', function() {
			closeMarkerBox();
			showUserPage(id);
			return false;
		});
		div.on('click', '.markerFlag', function() {
			$("#displayInfo").empty();
			$("#displayInfo").append(" \
			<h3>Flagga denna markör som olämplig</h3> \
			<p>Använd denna funktion bara när inehållet är kränkande eller på annat sätt olämpligt.</p> \
			<form action='#' id='flagMarker'> \
			<p><textarea id='flagDesc' name='description' rows='5'>Kort motivering</textarea></p> \
			<p class='boxButtons'><input type='button' value='Avbryt' class='close inputbutton'> \
			<input type='submit' value='Skicka' class='inputbutton'></p> \
			<input type='hidden' name='hash' value='" + data.hash + "'> \
			<input type='hidden' name='id' value='" + id + "'></form> \
			");
			
			if (readCookie("email")) $("#nemail").val(readCookie("email"));
			$("#displayInfo").slideDown();

			$("#flagMarker").submit(function(form) {
				$("#displayInfo").append("<h4>Skickar...</h4>");

				$.ajax({
					type: "POST",
					url: "inc/flag.php",
					data: $("#flagMarker").serialize(), // serializes the form's elements.
					success: function(data)
					{
						$("#displayInfo").append("<h3>Skaparen av markören och administratör meddelad</h3>");
						setTimeout(function() {	
							$("#displayInfo").slideUp( "slow", function() {
								$("#displayInfo").empty();
							});
						}, 2500);
						return false;
					},
					error: function(data){
						$("#displayInfo").append("<b>Kopplingsfel eller liknande, försök igen senare!</b>");
						// $(".error").html("Kopplingsfel eller liknande, försök igen senare!");
						return false;
					}
				});
				return false;
			});
			return false;
		});

		div.on('click', '.close', function() {
			$("#displayInfo").slideUp( "slow", function() {
				$("#displayInfo").empty();
			});
			return false;
		});
		div.on('click', '#nemail', function() {
			if ($("#nemail").val() === "Din e-post adress") $("#nemail").val("");
		});
		div.on('click', '#flagDesc', function() {
			if ($("#flagDesc").val() === "Kort motivering") $("#flagDesc").val("");
		});
		div.on('click', '.showShareLink', function() {
			$(".shareLink").toggle().find("input").select();
			return false;
		});
		div.on('click', '.zoomMarker', function() {
			map.setView(data.latlng, 13);
			// The panel covers the map on a phone
			if ($(window).width() < PANEL_BREAKPOINT) closeMarkerBox();
			return false;
		});
		
		data.description = zParse.BBCodeToHtml(data.description); 

		if (data.status != "1") {
			$("<p>").addClass("alerttext").html("Denna markör är inte aktiv och syns inte på kartan").appendTo(div);
		}
		var type = icon[data.type] ? data.type : 1;
		$(div).append("<div class='markerTitle'><img src='" + icon[type] + "' alt=''><div><h2>" + data.title + "</h2> \
			<p class='meta'>" + markerTypes[type] + "</p></div></div>");
		$("<p>").html(data.description.replace(/\r?\n/g, '<br>')).appendTo(div);
		if ( data.description == "" && data.type > 499 ) {
			$("<p>").addClass("gray").text("Denna markör är importerad från OSM, komplettera gärna med mer information. Alla kan ändra denna markör/text.").appendTo(div);
		}

		// Who may change it: 2 moderator, 1 owner, 0 somebody else, -1 not logged in
		if ( data.isUsers == 2 ) changeMarkerLink = "<a href='#' class='changeMarkerLink btn secondary'>" + svgIcon('edit') + "Administrera</a>";
		if ( data.isUsers == 1 ) changeMarkerLink = "<a href='#' class='changeMarkerLink btn secondary'>" + svgIcon('edit') + "Ändra markören</a>";
		if ( data.changeable ) changeMarkerLink = "<a href='#' class='changeLink btn secondary'>" + svgIcon('edit') + "Ändra markören</a>";

		$(div).append(" \
		<p class='meta created'>" + (data.name == "Import" ? "Importerad från OSM" : "Skapad av " + data.name) + ", " + data.createtime.substr(0, 10) +
			(data.updatetime ? "<br>Ändrad " + data.updatetime.substr(0, 10) : "") + "</p> \
		<div class='buttonRow'> \
			<a href='#' class='zoomMarker btn secondary'>" + svgIcon('zoom') + "Zooma</a> \
			<a href='#' class='showShareLink btn secondary'>" + svgIcon('share') + "Dela</a> \
		</div> \
		<p class='shareLink' style='display: none'><label>Länk till markören \
			<input type='text' readonly value='" + shareUrl + "' class='shareLinkText'></label></p> \
		" + changeMarkerLink + " \
		<p class='nodinfo'></p> \
		<a href='#' class='markerFlag textLink'>" + svgIcon('flag') + "Flagga som olämplig</a> \
		<div id='displayInfo'></div> \
		"
		); 
		if ( data.node ) {
			$(".nodinfo").append("<a href='https://www.openstreetmap.org/node/"+data.node+"' target='_blank'>Visa nod "+data.node+" på OSM</a>");			
		}
		
		div.on('click', '.changeLink', function() {
			changeMarker(id);
			return false;
		});

		$("<div>").attr("id","disqus_thread").appendTo(div);

		$( "#showMarkerBox" ).data( "markerid", id);
		$( "#showMarkerBox" ).data( "hash", data.hash);
	
		loadDisqus(id,data.title,'marker');
	}

	function changeMarker(id, hash) { 
		if (!hash) hash = "";
		saveButtonText = "Spara";
		var message = "";
		
		hideContentBox();
		$("#showMarkerBox").html(panelHeader("Ändra markör")).append("<div class='panelBody'><p>Laddar...</p></div>");
		
		trackPageview('#changeMarker/'+id);
		
		$.getJSON('inc/getmarker.php?id='+id, function(data) { 

			$("#showMarkerBox").html(panelHeader("Ändra markör"));
			$("#showMarkerBox .panelClose").click(function() {
				hidebox('#showMarkerBox');
				updateMapHash();
			});
		
			// console.log(data);
			map.setView(data.latlng,11);
			// data.description = data.description.replace(/<br ?\/?>/g, "");
			document.title = "Skoterleder.org - Ändra - " + data.title;
			newHash("#!marker/"+ id + "/change/" + hash,"new"); 
			
			var div = $("<div>").addClass("panelBody").appendTo("#showMarkerBox");
			
			if (data.status === "0") {
				saveButtonText = "Spara och aktivera";
				$("<p>").addClass("alerttext").html("Markör inte aktiverad").appendTo(div);
			}
			if (data.status === "-1") {
				saveButtonText = "Spara och återaktivera";
				message = "<p>OBS! Överväg att skapa ny \
								markör i stället för att återaktivera en gamla om \
								ämnet inte är den samma. </p>"
				$("<p>").addClass("alerttext").html("Markören är inte aktiv").appendTo(div);
			}
			
			var form = " \
			<form action='#' id ='changeMarkerForm'> \
			<label for='ctitle'>Rubrik</label> \
			<input type='text' name='title' id='ctitle'> \
			<label for='cdescription'>Beskrivning</label> \
			<textarea name='description' id='cdescription' rows='6'></textarea> \
			<input type='hidden' name='id' id='cid' value='" + id + "'> \
			<input type='hidden' name='hash' id:'chash' value='" + hash + "'> \
			<input type='hidden' name='action' value='change' >\
			<input id='ctype' type='hidden' name='type' value='"+data.type+"'> \
			" + message +"\
			<input type='submit' value='" + saveButtonText + "' class='inputbutton floatRight'> \
			";
			$(form).appendTo(div);
			
			$("#ctitle").val(decodeEntities(data.title));
			$("#cdescription").val(decodeEntities(data.description).replace(/(\r\n|\r|\n)/g, '\r\n'));
			
			$("<div>").addClass("clearboth").appendTo(div);
			$("<p>").addClass("error").appendTo(div);
			$("<p>").addClass("narrow").html("Skapad av: " + data.name).appendTo(div);
			$("<p>").addClass("narrow").html("Skapad den: " + data.createtime).appendTo(div);
			
			if (data.updatetime) $("<p>").addClass("narrow").html("Senast ändrad: " + data.updatetime).appendTo(div);
			if (data.commenttime) $("<p>").addClass("narrow").html("Senaste kommentar: " + data.commenttime).appendTo(div);
		

			$("<p>").addClass("linkButtonLong closeMarkerBox").html("<a href='#' class='closeMarkerBox'>Stäng</a>").appendTo(div);
			
			if (data.status === "1" && !data.changeable) $("<p>").addClass("linkButtonLong removeMarkerButton").text("Inaktivera markör").appendTo(div);
			
			$("<p>").addClass("linkButtonLong showCommentsButton").text(commentLinkText(data.comments)).appendTo(div);
			
			$('<div>', {id: 'disqus_thread'}).appendTo(div);
			
			if ( data.type < 499 ) {
				$('#cdescription').after(" \
				<img src='images/icons/snowmobile-green.png' class='selectIconType icon-1' type='1' title='Information om skoterled'> \
				<img src='images/icons/information.png' class='selectIconType icon-2' type='2' title='Allmän information'> \
				<img src='images/icons/treedown.png' class='selectIconType icon-3' type='3' title='Blockerad skoterled'> \
				<img src='images/icons/caution.png' class='selectIconType icon-4' type='4' title='Varning, fara!'> \
				<img src='images/icons/fixmap.png' class='selectIconType icon-5' type='5' title='Rapportera kartfel'> \
				<img src='images/icons/parking.png' class='selectIconType icon-6' type='6' title='Skoterparkering'> \
				<img src='images/icons/coffee.png' class='selectIconType icon-7' type='7' title='Servering för skoteråkare'> \
				<img src='images/icons/shelter.png' class='selectIconType poiIcons  icon-501' type='501' title='Vindskydd eller liknande'> \
				<img src='images/icons/fuel.png' class='selectIconType poiIcons  icon-500' type='500' title='Bensinstation tillgänglig med skoter'> \
				");
				$('.icon-'+data.type).addClass("iconSelected");
			}
			
			div.on('click', '.selectIconType', function() {
				$('.selectIconType').removeClass( "iconSelected" )
				$(this).addClass( "iconSelected" );
				
				// $(".iconText").html($(this).attr("title"));
				$("#ctype").val($(this).attr("type"));
			});
			
			div.on('click', '.closeMarkerBox', function() {
				hidebox('#showMarkerBox');
				updateMapHash();
				return false;
				});
			div.on('click', '.removeMarkerButton', function() {
					if (confirm('Inaktivera markören?')) {
						ajaxUpdateMarker(id,hash,"remove");
					} else {
						return false;
					}
				
				});				
			div.on('click', '.showCommentsButton', function() {
				loadDisqus(id,data.title,'marker');
				$('.showCommentsButton').hide();
				$("<p>").addClass("linkButtonLong closeMarkerBox").html("<a href='#' class='closeMarkerBox'>Stäng</a>").appendTo(div);
				});	

			if (data.status != "1") {				//Show marker for none active markers
				tmpMarker = L.marker(data.latlng, {
						opacity: 0.3,
						}).addTo(map).bindPopup("Markörens placering").setIcon(iconType[data.type]);
			}

			
			$("#changeMarkerForm").submit(function(form) {
				$(".error").css('color', '');
				$(".error").html("Sparar... <img src='images/ajax-loader.gif' width='16' height='16'>");
				
				$.ajax({
					type: "POST",
					url: "inc/updatemarker.php",
					data: $("#changeMarkerForm").serialize(), // serializes the form's elements.
					success: function(data)
					{
						// console.log(data);
						if (data.substr(0,5) === "error") {
							$(".error").html(data);
							$(".error").css('color', 'red');
							console.log("Save Error");
							console.log("data");
							
						} else {
							$(".error").html("Sparat!");
							showAlert("Markör Sparad!");
							hidebox('#showMarkerBox'); // or hashControll();
							loadmarkers();
							dataCache[id] = 'undefined';
							trackPageview('#marker/'+id+'/saved'); //#changeMarker/17
						}
					},
					error: function(data){
						$(".error").html("Kopplingsfel eller liknande, försök igen senare!");
					}
				});

				return false; // avoid to execute the actual submit of the form.
			});
				
			
			
			
			
			

		})
		.fail(function(jqXHR, textStatus, errorThrown){ /* assign handler */
				alert(jqXHR.responseText);
				alert(textStatus);
		});		
		
		showbox('#showMarkerBox');
	}

	function ajaxUpdateMarker(id, hash,action) {

		$.ajax({
			type: "POST",
			url: "inc/updatemarker.php",
			data: { id: id, hash: hash, action: action },
			success: function(data)
			{
				// console.log(data);
				if (data === "Ok:1") {
					if (action === "activate") {
						openMarkerPopup(id);					
						showAlert("Markör aktiverad");
					}
					if (action === "remove") {
						showAlert("Markör inaktiverad");
						// hashControll();
						hidebox('#showMarkerBox');
						loadmarkers();
					}
					if (action === "uptodate") {
						openMarkerPopup(id);
						showAlert("Markören bekräftad");
						hidebox('#showMarkerBox');
					}
				} else if(data === "Ok:0") {  // Markören är troligen redan aktiverad.
					if (action === "activate") openMarkerPopup(id); 
				} else {
					//$(".error").html(data);
					showAlert("Error " + data);					
				} 
			},
			error: function(data){
				showAlert("Kopplingsfel eller liknande, försök igen senare!"); 
			}
		});
	}
	
	window.addNewMarker = function addNewMarker() {
		Measure.stop();
		hideContentBox();
		hidebox('#showMarkerBox');
		if (typeof addMarker != 'undefined') {
			if (addMarker._icon) { // There is already a icon on screen, move it to new center of map
				addMarker.setLatLng(map.getCenter());
				
				coordinate = addMarker.getLatLng();
				$("#lat").val(coordinate.lat);
				$("#lng").val(coordinate.lng);
				
				return false;
			}
		}

		$.ajax({
			dataType: "json",
			url: "inc/getuser.php",
			success: function(data)
				{
					userEmail = data.userEmail;
					userName  = data.userName;
					
					if (userEmail) {
						container.html("\
							<p>Flytta markören till rätt plats och klicka sedan på ok för att fylla på med mera information.</p>\
							<p>Tänk på att alla kan se markörer som du skapar och det ska vara av allmänt intresse.\
							<div class='popupButtons'><a href='#' class='okLink btn primary'>OK</a> <a href='#' class='cancelLink btn secondary'>Avbryt</a></div>\
						");
					} else {
						container.html("\
							<p>För att kunna skapa markörer behöver du vara inloggad på sidan.</p>\
							<div class='popupButtons'><a href='#' class='loginLink btn primary'>Logga in</a> <a href='#' class='cancelLink btn secondary'>Avbryt</a></div>\
						");
					}
					return;
				},
				error: function(data){
					console.log("GetUser error:" + data);
					return false;
				}
			});


		
		if (readCookie("name")  && !$("#name").val())  $("#name").val(readCookie("name"));
		
		var container = $('<div />');
		container.html("<p>Kontaktar servern för att kunna skapa markören. Vänligen vänta, eller kontrollera att du är ansluten till Internet.</p>");

		container.on('click', '.okLink', function() {
			showbox('#newMarkerBox');
			trackPageview('#newmarker');
		});
		container.on('click', '.cancelLink', function() {
			map.removeLayer(addMarker);
			hidebox('#newMarkerBox');
		});
		container.on('click', '.loginLink', function() {
			//map.removeLayer(addMarker)
			//hidebox('#newMarkerBox');
			showUserPage("newMarker");
		});

		addMarker = L.marker(map.getCenter(), {
			draggable:true,
			opacity: 0.8,
			}).addTo(map).bindPopup(container[0],{minWidth: 240, maxWidth: 240}).setIcon(iconType[0]);
			
		coordinate = addMarker.getLatLng();
		$("#lat").val(coordinate.lat);
		$("#lng").val(coordinate.lng);
		
		setTimeout( function()  {	// Delay the pop up to make it work...
				addMarker.openPopup();
			}, 100);
			
		addMarker.on('dragend', function(e){
			coordinate = addMarker.getLatLng();
			$("#lat").val(coordinate.lat);
			$("#lng").val(coordinate.lng);
		});
	}

	function myMarkers(ehash) {
		$("#listBox").empty();
		$("#listBox").show();
		
		$("<p>").text("Laddar...").appendTo("#listBox");
		
		$.getJSON('inc/data.php?ehash='+ehash, function(data) {
		
			var avatarlink  = "<img src='https://www.gravatar.com/avatar/" + data.md5 + "?d=retro&s=50.jpg' class='floatLeft'>";
			
			document.title = "Skoterleder.org - Mina markörer";
			
			$("#listBox").html(panelHeader("Mina markörer"));
			$("#listBox .panelClose").click(function() {
				$("#listBox").empty();
				$("#listBox").hide();
			});

			var div = $("<div>").addClass("panelBody").appendTo("#listBox");
			
			div.on('click', '.zoomToClick', function() {
				var latlng = [];
				latlng[0] = $(this).data('lat');
				latlng[1] = $(this).data('lng');
				map.setView(latlng,11);
				return false;
			});
			div.on('click', '.editClick', function() {
				changeMarker($(this).data('id'));	// Ändring kräver inloggning som ägare
				return false;
			});
			div.on('click', '.showClick', function() {
				loadMarkerPanel($(this).data('id'));
				return false;
			});
			

			for(var i=0;i<data.marker.length;i++){
				var point = data.marker[i];
			
				var dim="";
				if (point.properties.status != "1") dim=" dim ";
				$("<p>").html("<img src='" + icon[point.icon] + "' class='floatLeft " + dim + "'>"+point.properties.title).appendTo(div);
				$("<p>").addClass("narrow").html("<img src='images/icons/comment.png' title='Kommentarer' class='iconImg'> "
					+point.properties.comments + 
					" <a href='#' class='zoomToClick textlink' title='Zooma in kartan där markören är'" +
					" data-lat='" + point.coordinates[0] + "' " + 
					" data-lng='" + point.coordinates[1] + "' " +
					">Zoom</a>" +
					" <a href='#' class='editClick textlink' title='Ändra på markören' " +
					" data-id='" + point.properties.id + "' " +
					">Ändra</a>" +
					" <a href='#' class='showClick textlink' title='Visa markören' " +
					" data-id='" + point.properties.id + "' " + 
					">Mer information</a>" 


					).appendTo(div);
				$("<div>").addClass("clearboth line").appendTo(div);
			}			
			
			
			
			$("<p>").addClass("narrow").html("<a href='#mymarkers/" + ehash + "'>Länk</a> till denna lista. " + 
			"Den som har länken kan se listan, men för att ändra måste du vara inloggad.").appendTo(div);
	
			
		})
		.fail(function(jqXHR, textStatus, errorThrown){ /* assign handler */
				alert(jqXHR.responseText);
				alert(textStatus);
		});		
		
		
		// showbox('#showMarkerBox');
		
	}
	
	window.loadmarkers = function loadmarkers(q) {
		if (!q) q = "";
		
		$.getJSON('inc/data.php?q='+q, function(points) {
			marker.length = 0
			for(var i=0;i<points.marker.length;i++){
				marker[i] = points.marker[i];
			}
			iconSize = "";
			dispalyMarkers();
		})
		.fail(function(jqXHR, textStatus, errorThrown){ /* assign handler */
				showAlert("Error loading marker");
				console.log(jqXHR.responseText);
				console.log(textStatus);
		});
	}
	
	function dispalyMarkers() {
		if ( marker.length === 0 ) return;  // Markers not loaded
		if ( $('#removeAllMarkers').is(":checked") ) return;

		var zoom = map.getZoom();
		var size = 0;

		if ( zoom < 8 ) {
			if ( markers ) 	map.removeLayer(markers);
			iconSize = "";
			return;
		}
		if ( zoom > 9 && iconSize != "large" ) { size = 100; iconSize = "large"; }
		if ( zoom === 9 && iconSize != "medium" ) { size = 80; iconSize = "medium"; }
		if ( zoom < 9 && iconSize != "smal" ) { size = 70; iconSize = "smal"; }
		if ( size === 0 ) return;
		
		if ( markers ) map.removeLayer(markers);
		markers = new L.MarkerClusterGroup({ maxClusterRadius: 70 });
		
		if ( !poiIconsLoaded ) poiIcons = new L.MarkerClusterGroup({ maxClusterRadius: 20 });
		
		var x=32, y=37;
		var z = size / 100;
		for (var i=1; i < 8; i++) {
			iconType[i].options.iconSize = [x * z, y * z]; // size of the icon
			iconType[i].options.iconAnchor = [x*z/2, y * z]; // point of the icon which will correspond to marker's location
		}
		
		for (var i=0; i < marker.length; i++) {
			var point = marker[i];
			if ( point.icon < 499 ) {
				markers.addLayer(new L.marker(point.coordinates, point.properties).setIcon(iconType[point.icon]));
			} else if ( !poiIconsLoaded ) { // Only runs first time
				poiIcons.addLayer(new L.marker(point.coordinates, point.properties).setIcon(iconType[point.icon]));
			}
		}

		map.addLayer(markers);
		markers.on('click', function (a) { openMarkerPopup(a); });	

		if ( !poiIconsLoaded ) {
			poiIcons.on('click', function (a) {  
				openMarkerPopup(a);
			});
			poiIconsLoaded = true;
		}
		
		if ( zoom <= 9 && map.hasLayer(poiIcons) ) map.removeLayer(poiIcons);
		if ( zoom > 9 && !map.hasLayer(poiIcons) ) map.addLayer(poiIcons);
	}
	
	$("#addMarkerForm").submit(function(form) {

		var name = $("#name").val();
		createCookie("name",name,30);
		
		$(".error").css('color', 'green');
		$(".error").css('color', '');
		$(".error").html("Sparar... <img src='images/ajax-loader.gif' width='16' height='16'>");
		
		$.ajax({
			type: "POST",
			url: "inc/savemarker.php",
			data: $("#addMarkerForm").serialize(), // serializes the form's elements.
			success: function(data)
			{
				if (data.substr(0,5) === "error") {
					$(".error").html(data);
					$(".error").css('color', 'red');
					console.log("Save Error");
					
				} else {
					
					$(".error").html(""); 		// Clears all field after success save.
					$("#title").val("");
					$("#description").val("");
					hidebox('#newMarkerBox');

					var latlng = [$("#lat").val(),$("#lng").val()];
					
					loadmarkers();
					var zoom = map.getZoom();
					if ( zoom > 12 ) zoom = 12;
					map.setView(latlng,12);
					map.removeLayer(addMarker)
					
					showAlert("Din nya markör är nu sparad och visas för alla.");
				}
			},
			error: function(data){
				$(".error").html("Kopplingsfel eller liknande, försök igen senare!");
			}
		});

		return false;
	});

	function initSelectBox(type){
		Measure.stop();
		hideContentBox();
		hidebox('#showMarkerBox');
		// console.log($("#shareBox").has( "div" ).length);
		if ($("#shareBox").has( "div" ).length) return // menu already there.
		
		var div = $("<div>").addClass("").appendTo("#shareBox");
		
		if (type === "print") {
			$(div).append(" \
			<h2>Utskrift</h2> \
			<p>Välja format:</p> \
			<label> \
				<input type='radio' name='ratio' class='changeRatio' value='landscape' checked> Liggande \
			</label> \
			<label> \
				<input type='radio' name='ratio' class='changeRatio' value='portrait'> Stående \
			</label> \
			<label> \
				<input type='radio' name='ratio' value='free'> Fritt \
			</label> \
			<p class='linkButtonLong preview' data-action ='print'> \
				<a href='#' class='preview closeMarkerBox' data-action ='print'>Förhandsgranska</a> \
			</p> \
			<p class='linkButtonLong abort'><a href='#' class='abort closeMarkerBox'>Avbryt</a></p> \
			"
			); 
			
			createSelectArea();
		}
		if (type === "share") {
			var shareUrl = shareMapUrl();
			var screenSize = map.getSize();
			
			$(div).append(" \
			<h2>Dela:</h2> \
			<p>Länk:</p> \
			<p><label for='link_marker'><input id='link_marker' type='checkbox'>Lägg till markör</label></p> \
			<p><input type='text' value='" + shareUrl +"' class='shareLinkText'></p> \
			<div class='divider-share'></div> \
			<h2>Bild:</h2> \
			<p><label for='image_filter'><input id='image_filter' type='checkbox'> \
			Ange anpassade dimensioner</label></p> \
			<p>Storlek på bild: \
				<i class='imgWidth'>" + screenSize.x + "</i> x \
				<i class='imgHight'>" + screenSize.y + "</i> pix\
			</p> \
			<p class='linkButtonLong preview' data-action='share'> \
				<a href='#' class='preview closeMarkerBox' data-action='share'>Förhandsgranska bild</a> \
			</p> \
			<p class='linkButtonLong abort'><a href='#' class='abort closeMarkerBox'>Avbryt</a></p> \
			"
			);
			
			div.on('click','#image_filter', function(e){
				createSelectArea();

				if (!$("#image_filter").is(":checked")) {
					var screenSize = map.getSize();
					$(".imgWidth").text(screenSize.x);
					$(".imgHight").text(screenSize.y);
				}
			});

			div.on('click','#link_marker', function() {
				if ($('#link_marker').is(':checked')) {
					var center = map.getCenter();
					link_marker = L.marker(center,{draggable:true,opacity: 1}).setIcon(iconType['l']).addTo(map);

					link_marker.on('dragend', function(e){
						var center = link_marker.getLatLng();
						map.panTo(center);
						updateShareLinks();
					});
				} else {
					map.removeLayer(link_marker);
				}
				updateShareLinks();
				
			});
			map.on('drag', function(e){
				moveLinkMarker();
			});
			map.on('zoomend', function(e){
				moveLinkMarker();
				updateShareLinks();
			});
			map.on('dragend', function(e){
				updateShareLinks();
			});
			$(".shareLinkText").click(function () {
			   $(this).select();
			});
		}
		
		$("#shareBox").slideDown();
		
		div.on('click', '.preview', function() {
			var zoom = map.getZoom();
			if (typeof rectangle != 'undefined') {
				bounds = rectangle.getBounds();
			} else {
				bounds = map.getBounds();
			}
			var center = L.latLngBounds(bounds).getCenter();  // toFixed(4)
			var lat = center.lat.toFixed(3);
			var lng = center.lng.toFixed(3);
			swPix = map.latLngToLayerPoint(L.latLngBounds(bounds).getSouthWest());
			nePix = map.latLngToLayerPoint(L.latLngBounds(bounds).getNorthEast());	
			width = nePix.x - swPix.x;
			height = swPix.y - nePix.y;

			if ($(".preview").data("action") === "print") {
				w=window.open(serverUrl + 'print/?zoom='+zoom+'&lat='+lat+'&lng='+lng+'&width='+width+'&height='+height);
			}			
			if ($(".preview").data("action") === "share") {
				w=window.open(serverUrl + 'preview-image/?zoom='+zoom+'&lat='+lat+'&lng='+lng+'&width='+width+'&height='+height);
			}
			return false;
		});
		div.on('click', '.abort', function() {
			$("#shareBox").empty();
			$("#shareBox").hide();

			removeSelectArea();
			if (typeof link_marker != 'undefined') map.removeLayer(link_marker);
			return false;
		});	
		div.on('click', '.changeRatio', function() {
			c = map.latLngToLayerPoint( centerHandel.getLatLng());
			bounds = rectangle.getBounds();
			ne = map.latLngToLayerPoint(L.latLngBounds(bounds).getNorthEast());
			sw = map.latLngToLayerPoint(L.latLngBounds(bounds).getSouthWest());
			x = ne.x - sw.x;
			y = sw.y - ne.y;
			
			// console.log("cpx:"+c.x+":"+c.y); 
			var selectedFormat = $("input[type='radio'][name='ratio']:checked").val();
			if (selectedFormat === "portrait") x = y / paperRatio;
			if (selectedFormat === "landscape") x = y / (1/paperRatio);
			// console.log(selectedFormat);
			
			if (x/y > paperRatio) {
				//y = screenSize.y -120;
				//x = y * paperRatio;
			} else {
				//x = screenSize.x -150;
			//	y = x / paperRatio;
			}
			newSw = map.layerPointToLatLng([c.x-(x/2) , c.y+(y/2)]);
			newNe = map.layerPointToLatLng([c.x+(x/2) , c.y-(y/2)]);
		
			rectangle.setBounds([newSw,newNe]);
			moveHandels();
		});
	}
	function printRatio(x,y) {
		var selectedFormat = $("input[type='radio'][name='ratio']:checked").val();
		if (selectedFormat === "landscape") y = x / paperRatio;
		if (selectedFormat === "portrait") y = x / (1/paperRatio);
		return y;
	}	

	function moveHandels() {
		bounds = rectangle.getBounds();
		sw = L.latLngBounds(bounds).getSouthWest();
		ne = L.latLngBounds(bounds).getNorthEast();
		se = L.latLngBounds(bounds).getSouthEast();
		nw = L.latLngBounds(bounds).getNorthWest();
		
		centerHandel.setLatLng(bounds.getCenter());
		swHandel.setLatLng(sw);
		neHandel.setLatLng(ne);
		seHandel.setLatLng(se);
		nwHandel.setLatLng(nw);
		
		updateDisplayDimension();
	}
	
	function updateDisplayDimension() {
		if ($("#image_filter").prop( "checked", true ) && typeof rectangle != 'undefined' ) {
			var bounds = rectangle.getBounds();
			var ne = map.latLngToLayerPoint(L.latLngBounds(bounds).getNorthEast());
			var sw = map.latLngToLayerPoint(L.latLngBounds(bounds).getSouthWest());
			var x = ne.x - sw.x;
			var y = sw.y - ne.y;
			
			$(".imgWidth").text(x);
			$(".imgHight").text(y);
		}
	}

	function moveLinkMarker() {
		if ($('#link_marker').is(':checked')) {
			var center = map.getCenter();
			link_marker.setLatLng(center);
		}
	}

	function updateShareLinks() {
		var shareUrl = shareMapUrl();
		$('.shareLinkText').val(shareUrl);
	}

	function shareMapUrl(){
		var zoom = map.getZoom();
		var center = map.getCenter();
		var icon = "";
		if ($('#link_marker').is(':checked')) {
			icon = "&icon=l";
		}
		return serverUrl + 'map/?zoom='+zoom+'&lat='+center.lat.toFixed(4)+'&lng='+center.lng.toFixed(4)+icon;
	}

	function removeSelectArea() {
		if (typeof rectangle != 'undefined') {
			map.removeLayer(rectangle);
			map.removeLayer(swHandel);
			map.removeLayer(neHandel);
			map.removeLayer(seHandel);
			map.removeLayer(nwHandel);
			map.removeLayer(centerHandel);
			
			rectangle = undefined;
		}	
	}

	function createSelectArea(){
		if (typeof rectangle != 'undefined') {
			removeSelectArea();
			return;
		}
		
		screenSize = map.getSize();
		center = map.getCenter();

		if (screenSize.x / screenSize.y > paperRatio) {
			y = screenSize.y -120;
			x = y * paperRatio;
		} else {
			x = screenSize.x -150;
			y = x / paperRatio;
		}
		c = map.latLngToLayerPoint( center );
		sw = map.layerPointToLatLng([c.x-(x/2) , c.y+(y/2)]);
		ne = map.layerPointToLatLng([c.x+(x/2) , c.y-(y/2)]);
	
		rectangle = L.rectangle([sw,ne], {color: "#444444", weight: 3, fill:true, fillColor:"#D2D6C6",fillOpacity:0.4}).addTo(map);

		swHandel = L.marker(center, 
			{draggable:true,opacity: 1}).setIcon(iconType['corner']).addTo(map);
		neHandel = L.marker(center, 
			{draggable:true,opacity: 1}).setIcon(iconType['corner']).addTo(map);
		seHandel = L.marker(center, 
			{draggable:true,opacity: 1}).setIcon(iconType['corner']).addTo(map);
		nwHandel = L.marker(center, 
			{draggable:true,opacity: 1}).setIcon(iconType['corner']).addTo(map);
			
		centerHandel = L.marker(center, 
			{draggable:true,opacity: 0.6,title: "Dra för att flytta området",}).setIcon(iconType['move']).addTo(map);

		moveHandels();
		
		centerHandel.on('drag', function(e){
			latlng = centerHandel.getLatLng();
			bounds = rectangle.getBounds();
			center = L.latLngBounds(bounds).getCenter();
			
			sw = L.latLngBounds(bounds).getSouthWest();
			ne = L.latLngBounds(bounds).getNorthEast();		
			
			var newSw = {};
			newSw.lat = sw.lat + latlng.lat - center.lat;
			newSw.lng = sw.lng + latlng.lng - center.lng;

			var newNe = {};
			newNe.lat = ne.lat + latlng.lat - center.lat;
			newNe.lng = ne.lng + latlng.lng - center.lng;
			
			rectangle.setBounds([newSw,newNe]);
			moveHandels();
		});

		swHandel.on('drag', function(e){
			latlng = swHandel.getLatLng();
			bounds = rectangle.getBounds();
			ne = L.latLngBounds(bounds).getNorthEast();
		
			swPix = map.latLngToLayerPoint(latlng);
			nePix = map.latLngToLayerPoint(ne);
		
			xPix = nePix.x - swPix.x;
			yPix = swPix.y - nePix.y;
			yPix = printRatio(xPix,yPix);

			newSw = map.layerPointToLatLng([swPix.x , nePix.y + yPix]);
			ne = map.layerPointToLatLng(nePix);
		
			rectangle.setBounds([newSw,ne]);
			moveHandels();
		});
		seHandel.on('drag', function(e){
			latlng = seHandel.getLatLng();
			bounds = rectangle.getBounds();
			nw = L.latLngBounds(bounds).getNorthWest();
		
			sePix = map.latLngToLayerPoint(latlng);
			nwPix = map.latLngToLayerPoint(nw);
		
			xPix = sePix.x - nwPix.x;
			yPix = sePix.y - nwPix.y;
			yPix = printRatio(xPix,yPix);

			newSe = map.layerPointToLatLng([sePix.x , nwPix.y + yPix]);
			ne = map.layerPointToLatLng(nwPix);
		
			rectangle.setBounds([newSe,ne]);
			moveHandels();
		});
		nwHandel.on('drag', function(e){
			latlng = nwHandel.getLatLng();
			bounds = rectangle.getBounds();
			se = L.latLngBounds(bounds).getSouthEast();
		
			nwPix = map.latLngToLayerPoint(latlng);
			sePix = map.latLngToLayerPoint(se);
		
			xPix = sePix.x - nwPix.x;
			yPix = sePix.y - nwPix.y;
			yPix = printRatio(xPix,yPix);

			newNw = map.layerPointToLatLng([nwPix.x , sePix.y - yPix]);
			se = map.layerPointToLatLng(sePix);
		
			rectangle.setBounds([newNw,se]);
			moveHandels();
		});
		neHandel.on('drag', function(e){
			latlng = neHandel.getLatLng();
			bounds = rectangle.getBounds();
			sw = L.latLngBounds(bounds).getSouthWest();
		
			nePix = map.latLngToLayerPoint(latlng);
			swPix = map.latLngToLayerPoint(sw);
		
			xPix = nePix.x - swPix.x;
			yPix = swPix.y - nePix.y;
			yPix = printRatio(xPix,yPix);

			newNe = map.layerPointToLatLng([nePix.x , swPix.y - yPix]);
			sw = map.layerPointToLatLng(swPix);
		
			rectangle.setBounds([sw,newNe]);
			moveHandels();
		});
	}

	function hashControll(){
		if (window.location.hash.substr(0,5) == "#zoom") convertOldHash();

		var hash = window.location.hash.substring(1); //Puts hash in variable, and removes the # character
		var hashValues = hash.split('/');
		
		if (typeof hashValues[2] === 'undefined') hashValues[2] = "";
		
		// console.log(hashValues);
		//  #marker/75/activate/8b625551a7fccbac44eb1991ac3ddae0
		
		if (hashValues[0] === "mymarkers") {   // Opens from from Disqus
			myMarkers(hashValues[1]);
		}
		
		if (hashValues[0] === "marker" || hashValues[0] === "!marker") {
			if (hashValues[2] === "show" || hashValues[2].indexOf('comment') > 0 ){
				openMarkerPopup(hashValues[1],"show");
			
			}else if (hashValues[2] === "change" || hashValues[2] === "remove") {
				changeMarker(hashValues[1],hashValues[3]);
			
			} else if (hashValues[2] === "activate")  {
				ajaxUpdateMarker(hashValues[1],hashValues[3],hashValues[2]);

			} else if (hashValues[2] === "uptodate")  {
				ajaxUpdateMarker(hashValues[1],hashValues[3],hashValues[2]);

			} else {
				openMarkerPopup(hashValues[1]);
			}
		}
		if (hashValues[0] === "map" || hashValues[0] === "!map") {
			// #map/9/63.4530/17.3172/o
			//	0	1 2		  3		  4
			map.setView([hashValues[2],hashValues[3]],hashValues[1]);
			
			if (hashValues[4] === "l") {
				var center = map.getCenter();
				x = L.marker(center).setIcon(iconType['l']).addTo(map);
			}
		}
		if (hashValues[0] === "info" || hashValues[0] === "!info") {
			showInfo(hashValues[1],hashValues[2]);
		}
		if (hashValues[0] === "trailarea" || hashValues[0] === "!trailarea") {
			TrailArea.route(hashValues);
		}
		if (hashValues[0] === "!trailreport") {
			TrailReport.start();
		}
		if (hashValues[0] === "!mypage" || hashValues[0] === "!login") {
			setTimeout(function() {	
				showUserPage(hashValues[1]+"/"+hashValues[2]);
			}, 300);
		}
		if (hashValues[0] === "confirmemail") {
			confirmemail(hashValues[1],hashValues[2]);
		}
		if (hashValues[0] === "resetpassword") {
			verifyResetPassword(hashValues[1],hashValues[2]);
		}
	}

	function hideInfo() {
		$('.content-box').hide();
		$('#grayout').hide(10);
		$('.info').hide();
		document.title = "Skoterleder.org - Snöskoterkarta!"
		updateMapHash();
		if ($('#disqus_thread').length) $('#disqus_thread').remove();
	}
	
	$(window).resize(function(){
		moveAlertbox();
	});


	$('.selectIconType').click(function() {
		$('.selectIconType').removeClass( "iconSelected" )
		$(this).addClass( "iconSelected" );
		
		$(".iconText").html($(this).attr("title"));
		$("#type").val($(this).attr("type"));
	});

	$('.addMarker').click(function(){
		addNewMarker();
		return false;
	});

	$('.close').click(function() {
		hidebox('#newMarkerBox');
		document.title = "Skoterleder.org - Snöskoterkarta!"
		updateMapHash();
	});	

	$("#alertMap").click(function() {
		$('#alertMap').hide(1);
		createCookie("ack", "ok", 14)
	});
	
	$(".alertOk").click(function() {
		$('#alert').hide(1);
		if (reloadFlag) window.location.reload();
	});

	$(".showInfo").click(function() {
		showInfo();
		return false;
	});	

	$('.openUserPage').click(function(){
		showUserPage();
		return false;
	});

	$('.saveGPX').click(function(){
		startSaveGPX();
		return false;
	});
	
	$("#grayout").click(function() {
		var toclose = $("#grayout").attr("close");
		$('.'+toclose).hide();
		$('#grayout').hide();
		$('.info').hide();
		$('.dynamic-text').hide();
		document.title = "Skoterleder.org - Snöskoterkarta!"
		updateMapHash();
		if ($('#disqus_thread').length) $('#disqus_thread').remove();
	});	

	$(document).on('click', '.infoClose', hideInfo);
	// On a phone the map is seen beside the menu; a tap there only closes the menu
	document.addEventListener('click', function(e) {
		if ($(window).width() >= PANEL_BREAKPOINT || !$('.menu').is(':visible') || $(e.target).closest('#main-info, #alert, #alertMap').length) return;
		// Not the click that opened the menu, or one made by a script
		if (!e.isTrusted) return;
		e.preventDefault();
		e.stopPropagation();
		hideInfo();
	}, true);
	$(".menuBack").click(function() {
		openSection();
	});
	$(".menu a[data-section]").click(function() {
		openSection($(this).data("section"));
		return false;
	});

	$(".showTrailAreas").click(function() {
		hideInfo();
		TrailArea.show();
		return false;
	});
	$(".measureMap").click(function() {
		hideInfo();
		Measure.start();
		return false;
	});
	$(".openOsm, .editOsm").click(function() {
		var edit = $(this).hasClass("editOsm");
		var center = map.getCenter();
		var zoom = map.getZoom();
		if (edit && zoom < 13) zoom = 13;
		window.open("https://www.openstreetmap.org/" + (edit ? "edit" : "") + "#map=" + zoom + "/" + center.lat.toFixed(5) + "/" + center.lng.toFixed(5), "_blank");
		return false;
	});

	$('.showComments').click(function() {
		var id = $(this).data( "id");
		var title = $(this).data( "title");
		if ($('#disqus_thread').length) $('#disqus_thread').remove();  // Remove old div

		$('.showComments').show();
		$(this).hide();
		
		$("<div id='disqus_thread'>").insertAfter(this);
		loadDisqus(id,title,'info');
		return false;
	});	
	
	$('#showNewMarkes').click(function() {
		loadmarkers("new");
		trackPageview('#New-markers');
	});
	$('#removeAllMarkers').click(function() {
		if (markers) map.removeLayer(markers);
		trackPageview('#Remove-markers');
	});
	$('#showAllMarkers').click(function() {
		loadmarkers();
		trackPageview('#All-markers');
	});
	 
	$(".printMap").click( function() {
		initSelectBox("print");
		return false;
	});
	$(".shareMap").click( function() {
		initSelectBox("share");
		return false;
	});
	
    $(window).focus(function() {
		if ((lastVersionCheckTime + 30*60*1000) < new Date().getTime()) {
			// Limit version check to 30 minut
			getVersion();
		}
		checkForReload();
    });
});

function newHash(hash){
	lastHash = hash;
	lastActiveTime = new Date().getTime();
	try {
		// Keeps the state that js/back-button.js has saved in the entry
		history.replaceState(history.state, '', lastHash);
	} catch (e) { // Safari allows a limited number of these in a short time
	}
}

function checkForUppdates(){
	getVersion();

	setTimeout(function() {	
		checkForUppdates();
	}, 1*60*60*1000);  //1 hour
}

function getVersion(){
	if (!newVersionFlag) {
		$.getJSON('js/version.json', function(json) {
			var oldVersion = version;
			version = json.version;	
			expires = json.expires;
			if (!version) version = newVersion;
			if (oldVersion !== undefined && compareVersions(version, oldVersion) > 0) newVersionFlag = true;
			lastVersionCheckTime = new Date().getTime();
			checkForReload();
		});
	}
}
// Compares versions part by part, so "4.10" is newer than "4.2". Write the version as a string in
// js/version.json ("4.10"); a JSON number 4.10 would be read as 4.1. Returns >0 if a is newer.
function compareVersions(a, b) {
	var pa = String(a).split('.'), pb = String(b).split('.');
	for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
		var diff = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
		if (diff !== 0) return diff;
	}
	return 0;
}

function checkForReload(){
	if (newVersionFlag) {
		if ((lastActiveTime + 10*60*1000) < new Date().getTime()) {
			// If user inactive for the last 10 min, reload page
			trackPageview("auto-reload/"+window.location.hash);
			setTimeout(function() {	
				window.location.reload();
			}, 500);  //0.5 sec delay to make time for analytics
			return;
		}
		if (new Date(expires) < new Date().getTime()) {
			// When expire time passed, displays message: 
			showAlert("Sidan uppdaterad, vänligen ladda om sidan.");
			reloadFlag = true;
			trackPageview("reload/"+window.location.hash);
			return;
		}
	}
}

// ---- Panels: the menu (#main-info), a marker (#showMarkerBox) and a new marker (#newMarkerBox) ----
//
// Beside the map on a computer and over the whole screen on a phone, see css/map.css.

var PANEL_BREAKPOINT = 760; // same width as in css/map.css

// Same as the titles of the marker types in the form for a new marker
var markerTypes = {1: 'Information om skoterled', 2: 'Allmän information', 3: 'Blockerad skoterled', 4: 'Varning, fara!',
	5: 'Rapportera kartfel', 6: 'Skoterparkering', 7: 'Servering för skoteråkare', 500: 'Bensinstation tillgänglig med skoter',
	501: 'Vindskydd eller liknande', 502: 'Stuga tillgänglig med skoter'};

// An icon from the list at the top of index.html
function svgIcon(name) {
	return '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
}

function countText(count, one, many) {
	return count + " " + (count == 1 ? one : many);
}

function panelHeader(title) {
	return "<div class='header'><h2 class='panelTitle'>" + title + "</h2> \
		<button type='button' class='panelClose' aria-label='Stäng'>" + svgIcon('x') + "</button></div>";
}

function showbox(div) {
	if (div === "#newMarkerBox")  hidebox("#showMarkerBox");
	if (div === "#showMarkerBox") hidebox("#newMarkerBox");
	$(div).addClass("open");
	panelsChanged();
}

function hidebox(div) {
	$(div).removeClass("open");
	panelsChanged();
}

// Close the menu without changing the address
function hideContentBox() {
	$('.content-box, .info, .dynamic-text, #grayout').hide();
	if ($('.info').has('#disqus_thread').length) $('#disqus_thread').remove();
}

// Moves the buttons on the map beside an open panel, and tells the popups which part of the map is free:
// a popup must not open under the buttons or the panel
function panelsChanged() {
	var open = $('#main-info').is(':visible') || $('#showMarkerBox, #newMarkerBox').hasClass('open');
	var phone = $(window).width() < PANEL_BREAKPOINT;
	$('body').toggleClass('panel-open', open);
	TrailArea.fitBoxes();
	L.Popup.mergeOptions({
		autoPanPaddingTopLeft: [open && !phone ? 408 : 12, 72],
		autoPanPaddingBottomRight: phone ? [12, 322] : [76, 12]
	});
}

function watchPanels() {
	// The menu is shown and hidden in many places, so watch the box itself
	if (window.ResizeObserver) new ResizeObserver(panelsChanged).observe(document.getElementById('main-info'));
	$(window).on('resize', panelsChanged);
	panelsChanged();
}

function showAlert(text) {
	$(".alertText").html(text);
	moveAlertbox();
	$('#alert').show(1);
}

function showAlertMap(text) {
	$(".alertMapText").html(text);
	$('#alertMap').show(500);
}

// Opens the menu, or one of its sections. #!info/<section> comes here; an unknown section opens the menu.
function showInfo(div,extra) {
	
	hidebox('#showMarkerBox');
	hidebox('#newMarkerBox');

	updateGPXareaTbl();
	loadCommentCounts();

	$(".dynamic-text").empty();
	
	// The map can be used beside the menu, so it isn't dimmed
	$('#grayout').hide();
	$('.info').show();
	openSection(div, extra);
	$('.content-box').show();

	// Load all images
	$('.replaceImage').each(function () {
		$(this).attr('src',$(this).data('load'));
	});

	$(".info .version").text("Version: " + version + (typeof newVersionFlag != 'undefined' ? " Reloadpage" : ""));

	trackPageview(window.location.hash);
}

// Shows one section in the open menu, or the menu itself when there is no such section
function openSection(name, extra) {
	if (name === "about-download-gpx") name = "about-download"; // the name used in links to its comments
	var section = $(".info section").hide().filter(function() { return $(this).data("section") === name; });
	var found = section.length > 0;

	if ($('#disqus_thread').length) $('#disqus_thread').remove();  // Remove old div
	$('.showComments').show();
	$(".menu").toggle(!found);
	$(".menuBack").toggle(found);
	$(".info").toggleClass("inSection", found);
	$(".info .panelTitle").text(found ? section.data("title") : "Skoterleder.org");
	section.show();
	$('.content-box').scrollTop(0);

	newHash("#!info" + (found ? "/" + name + (extra ? "/" + extra : "") : ""));
	document.title = "Skoterleder.org - " + (found ? section.data("title") : "Meny");
	if (found && $('.content-box').is(':visible')) trackPageview('#info/' + name);

	// The nearest trail areas for the current map position
	if (name === 'about-trail-areas') TrailArea.list();
}

// The panel is placed by css/map.css. Called by the scripts that also run on pages with a centered box.
function moveInfo() {
}

function moveAlertbox () {
	$('#alert').css({
		position:'absolute',
		left: (($(window).width() - $('#alert').outerWidth()) /2 )
	});
}

function convertOldHash(){
	// #zoom=6&lat=60.91&lon=18.8&layer=Skoterleder.org  //Fix old permalinks 
	var hash = window.location.hash.substring(1);
	var urldata_arr = hash.split('&');
	for (var i in urldata_arr) {
		var name_value = urldata_arr[i].split('=');
		if (name_value[0] === "zoom") var zoom = name_value[1];
		if (name_value[0] === "lat") var lat = name_value[1];
		if (name_value[0] === "lon") var lng = name_value[1];
		if (name_value[0] === "layer") var layer = name_value[1];
	}
	var baseLayer = "";
	if (layer === "Open Street Map" ) baseLayer = "/o";
	if (layer === "Google Road" ) baseLayer = "/g";
	if (layer === "Google Satelit" ) baseLayer = "/s";
	if (layer === "Google Terräng" ) baseLayer = "/t";
	
	newHash("#!map/"+zoom+"/"+lat+"/"+lng+baseLayer);
}

function decodeEntities(input) {
  var y = document.createElement('textarea');
  y.innerHTML = input;
  return y.value;
}

function swedishTimeago() {
	jQuery.timeago.settings.strings = {
	  prefixAgo: "för",
	  prefixFromNow: "om",
	  suffixAgo: "sedan",
	  suffixFromNow: "",
	  seconds: "mindre än en minut",
	  minute: "ungefär en minut",
	  minutes: "%d minuter",
	  hour: "ungefär en timme",
	  hours: "ungefär %d timmar",
	  day: "en dag",
	  days: "%d dagar",
	  month: "ungefär en månad",
	  months: "%d månader",
	  year: "ungefär ett år",
	  years: "%d år"
	};
}

// from http://stackoverflow.com/a/1460174/1974332
function createCookie(name, value, days) {
	var expires;
	if (days) {
		var date = new Date();
		date.setTime(date.getTime() + (days * 24 * 60 * 60 * 1000));
		expires = "; expires=" + date.toGMTString();
	} else {
		expires = "";
	}
	document.cookie = escape(name) + "=" + escape(value) + expires + "; path=/";
}
function readCookie(name) {
	var nameEQ = escape(name) + "=";
	var ca = document.cookie.split(';');
	for (var i = 0; i < ca.length; i++) {
		var c = ca[i];
		while (c.charAt(0) === ' ') c = c.substring(1, c.length);
		if (c.indexOf(nameEQ) === 0) return unescape(c.substring(nameEQ.length, c.length));
	}
	return null;
}
function eraseCookie(name) {
	createCookie(name, "", -1);
}

function savelocation(latlng){
	// Rounds to .5 for lat and no decimals for lng position. Used for statistics of visiters.
    var lat = Math.round(latlng.lat*2)/2;
	var lng = Math.round(latlng.lng);

	if (olat != lat || olng != lng) {
		$.ajax({url: "inc/savelocation.php?uid="+uid+"&lat="+lat+"&lng="+lng});
		olat = lat;
		olng = lng;
	}
}
