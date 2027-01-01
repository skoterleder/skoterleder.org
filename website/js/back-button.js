// The back button (and swiping back on a phone) closes what is open on the map page: a menu section goes back to the
// menu, the marker panel to its popup, and so on until only the map is left.
//
// Each open view has its own entry in the browser history, and the entry's state holds the views up to it, for example
// {views: ['map', 'menu', 'section']}. Nothing else has to tell this script when something opens or closes: it looks at
// the page after every change and adds or removes entries to match. The addresses themselves are set by newHash().
var BackButton = (function() {
	// What a view is opened from. The others are opened from the map.
	var PARENT = {section: 'menu', marker: 'popup', newMarker: 'popup', reportForm: 'report', reportDraw: 'reportForm',
		area2: 'area1', area3: 'area2', area4: 'area3'};
	var views = ['map'];
	var used = false;    // the visitor has clicked or typed something
	var pending = null;  // timer while waiting for history.go()
	var timer = null;

	function top() {
		return views[views.length - 1];
	}

	function popup() {
		return map._popup && map.hasLayer(map._popup);
	}

	// The view that is open now, the topmost if there are several
	function current() {
		var step;
		if (TrailArea.isEditing()) {
			step = /Steg (\d)/.exec($('#shareBox').text() || $('.dynamic-text').text());
			return 'area' + (step ? step[1] : 1);
		}
		if ($('#main-info').is(':visible')) {
			if ($('.info').is(':visible')) return $('.info').hasClass('inSection') ? 'section' : 'menu';
			return $('.dynamic-text .trSend').length ? 'reportForm' : 'page';
		}
		if ($('#newMarkerBox').hasClass('open')) return 'newMarker';
		if ($('#showMarkerBox').hasClass('open')) return 'marker';
		if ($('#shareBox').children().length) return $('#shareBox .trDone').length ? 'reportDraw' : $('#shareBox .trNext').length ? 'report' : 'tool';
		return popup() ? 'popup' : 'map';
	}

	// Close the topmost view, the same way as its own button does
	function dismiss(view, target) {
		switch (view) {
			case 'section':
				if (target === 'menu') openSection(); else $('.infoClose').first().click();
				break;
			case 'menu': $('.infoClose').first().click(); break;
			case 'page': closeContenBox(); break;
			case 'reportForm': $('.dynamic-text .trPrev').click(); break;
			case 'reportDraw': $('#shareBox .trBack').click(); break;
			case 'report': TrailReport.close(); break;
			case 'area1':
				TrailArea.close();
				closeContenBox();
				break;
			case 'area2': case 'area3': case 'area4': $('.taPrev').click(); break;
			case 'newMarker': $('#newMarkerBox .close').click(); break;
			case 'marker':
				$('#showMarkerBox .panelClose').click();
				hidebox('#showMarkerBox');
				break;
			case 'tool':
				Measure.stop();
				$('#shareBox a.abort').click();
				break;
			case 'popup':
				$('.leaflet-popup .cancelLink').click(); // a new marker that isn't placed yet
				map.closePopup();
		}
	}

	function save(url) {
		history.replaceState({views: views}, '', url);
	}

	// Make the history match what is open
	function sync() {
		if (pending) return; // runs again when history.go() is done
		var view = current();
		if (view === top()) return;
		// The page was opened with a link to this view, so there is nothing on this site to go back to
		if (!used) {
			views = views.slice(0, -1).concat(view);
			save();
			return;
		}
		var next, i = views.lastIndexOf(view);
		if (i >= 0) {
			next = views.slice(0, i + 1);
		} else {
			for (i = views.length - 1; i >= 0 && views[i] !== 'map' && views[i] !== PARENT[view]; i--);
			next = view === 'map' ? ['map'] : views.slice(0, i + 1).concat(view);
		}
		var back = views.length - next.length;
		views = next;
		if (back < 0) {
			history.pushState({views: views}, '');
		} else if (!back) {
			save();
		} else {
			pending = setTimeout(settled, 1000);
			history.go(-back);
		}
	}

	// history.go() has reached an entry with an old address
	function settled() {
		clearTimeout(pending);
		pending = null;
		save(lastHash);
		changed();
	}

	function onPopState(e) {
		if (pending) {
			settled();
			return;
		}
		var target = e.state && e.state.views;
		var hash = window.location.hash;
		if (!target) { // an ordinary link to a #
			save();
			return;
		}
		var back = target.length < views.length;
		views = target.slice();
		if (back) {
			var goal = top();
			for (var i = 0; i < 8 && current() !== goal && current() !== 'map'; i++) dismiss(current(), goal);
			// The entry got the address of the panel when that was opened
			if (goal === 'popup' && current() === goal) newHash(hash.replace(/\/show.*/, ''));
		} else {
			// Forward: the menu can be opened again. Other views are not, and sync() then steps back.
			var info = /^#!info(?:\/([^\/]+))?/.exec(hash);
			if (info) showInfo(info[1]);
		}
		changed();
	}

	// Wait until the page has finished changing; one view is often closed just before the next is opened
	function changed() {
		if (timer) return;
		timer = setTimeout(function() {
			timer = null;
			sync();
		}, 50);
	}

	function init() {
		if (history.state && history.state.views) views = history.state.views.slice(); // reloaded, or back from another page
		else save();
		$.each(['pointerdown', 'touchstart', 'keydown'], function(i, type) {
			document.addEventListener(type, function() { used = true; }, true);
		});
		window.addEventListener('popstate', onPopState);
		map.on('popupopen popupclose', changed);
		var observer = new MutationObserver(changed);
		$('#main-info, .info, .dynamic-text, #newMarkerBox, #showMarkerBox, #shareBox').each(function() {
			observer.observe(this, {attributes: true, attributeFilter: ['style', 'class'], childList: true});
		});
		changed();
	}

	return {init: init};
})();
