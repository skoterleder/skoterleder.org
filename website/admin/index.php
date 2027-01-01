<?php
// Admin dashboard for moderators: things to handle, search in markers/comments/tracks/accounts, visitor map.
require __DIR__ . '/auth.php';

if (!adminIsModerator($auth)) {
	http_response_code(403);
	?><!DOCTYPE html>
<html lang="sv"><head><meta charset="utf-8"><title>Admin – Skoterleder.org</title>
<link rel="stylesheet" href="admin.css?v=20261229c"></head>
<body><main class="denied">
	<h1>Ingen behörighet</h1>
	<p>Sidan är bara för moderatorer. <a href="/">Logga in på skoterleder.org</a> och försök igen.</p>
</main></body></html>
<?php
	exit;
}
?><!DOCTYPE html>
<html lang="sv">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<meta name="robots" content="noindex, nofollow">
	<title>Admin – Skoterleder.org</title>
	<link rel="stylesheet" href="../plugins/leaflet.1.7.1/leaflet.css">
	<link rel="stylesheet" href="admin.css?v=20261229c">
	<script src="../plugins/leaflet.1.7.1/leaflet.js"></script>
</head>
<body data-csrf="<?= htmlspecialchars(adminCsrfToken(), ENT_QUOTES, 'UTF-8') ?>">
<header>
	<h1>Skoterleder.org – admin</h1>
	<span class="who">Inloggad som <?= htmlspecialchars($auth->getUsername() ?? $auth->getEmail() ?? '', ENT_QUOTES, 'UTF-8') ?></span>
	<nav>
		<a href="#oversikt">Översikt</a>
		<a href="#hantera">Att hantera</a>
		<a href="#markorer">Markörer</a>
		<a href="#kommentarer">Kommentarer</a>
		<a href="#gpx">GPX-spår</a>
		<a href="#ledomraden">Ledområden</a>
		<a href="#felleder">Fel leder</a>
		<a href="#konton">Konton</a>
		<a href="#besok">Besök</a>
		<a href="#tiles">Tiles</a>
		<a href="#besokare">Karta</a>
	</nav>
</header>

<main>
	<section id="oversikt">
		<h2>Översikt</h2>
		<div class="tiles" id="kpis"></div>
	</section>

	<section id="besok">
		<h2>Besök</h2>
		<div class="filters" id="visitperiod">
			<button data-period="day" class="active">Per dag</button>
			<button data-period="week">Per vecka</button>
			<button data-period="month">Per månad</button>
		</div>
		<div class="card">
			<h3 id="visittitle">Besökare per dag</h3>
			<div id="visitbars" class="chart"></div>
			<table id="visittable" class="stats"></table>
		</div>
		<div class="card devices">
			<h3>Dator och mobil, senaste 30 dagarna</h3>
			<div id="devices" class="hbars"></div>
		</div>
		<div class="grid3">
			<div class="card toplist" data-kind="sources" data-title="Varifrån besökarna kommer"></div>
			<div class="card toplist" data-kind="pages" data-title="Mest visade sidor"></div>
			<div class="card toplist" data-kind="markers" data-title="Mest visade markörer"></div>
		</div>
		<p class="hint">Räknas på servern utan kakor: en besökare är en anonym kod av IP och webbläsare som byts varje månad. Den som besöker sajten både före och efter ett månadsskifte räknas därför två gånger i vecko- och 30-dagarssiffrorna. Appen räknas inte här.</p>
	</section>

	<section id="hantera">
		<h2>Att hantera</h2>
		<div class="list" data-do="markers" data-filter="flagged" data-title="Flaggade markörer" data-fixed="1"></div>
		<div class="list" data-do="comments" data-filter="flagged" data-title="Flaggade kommentarer" data-fixed="1"></div>
		<div class="list" data-do="gpx" data-filter="new" data-title="GPX-spår att granska" data-fixed="1"></div>
		<div class="list" data-do="trailreports" data-filter="open" data-title="Leder som inte ska finnas" data-fixed="1"></div>
		<div class="list" data-do="trailclaims" data-filter="open" data-title="Ledområden: förfrågningar från organisationer" data-fixed="1"></div>
	</section>

	<section id="markorer">
		<h2>Markörer</h2>
		<div class="list" data-do="markers" data-filter="active" data-title="Markörer"
			data-filters="active:Aktiva,new:Nya 7 dagar,flagged:Flaggade,removed:Borttagna,all:Alla"
			data-presets="hem|hemma|bor här|vårt hus|min stuga|villa|tomt|gård"></div>
	</section>

	<section id="kommentarer">
		<h2>Kommentarer</h2>
		<div class="filters" id="commentbar">
			<input type="search" placeholder="Sök i alla kommentarer… (flera alternativ med |)">
			<button data-filter="active" class="active">Synliga</button>
			<button data-filter="new">Nya 7 dagar</button>
			<button data-filter="flagged">Flaggade</button>
			<button data-filter="removed">Borttagna</button>
			<button data-filter="all">Alla</button>
		</div>
		<div class="grid3">
			<div class="list" data-do="comments" data-cat="info" data-filter="active" data-title="Info och nyheter" data-shared="1"></div>
			<div class="list" data-do="comments" data-cat="marker" data-filter="active" data-title="Markörer" data-shared="1"></div>
			<div class="list" data-do="comments" data-cat="track" data-filter="active" data-title="GPX-spår" data-shared="1"></div>
		</div>
	</section>

	<section id="gpx">
		<h2>GPX-spår</h2>
		<div class="list" data-do="gpx" data-filter="" data-title="GPX-spår"
			data-filters=":Alla,new:Nya,inprogress:Pågår,done:Klara"></div>
	</section>

	<section id="ledomraden">
		<h2>Ledområden</h2>
		<p class="hint">Öppna områden kan ändras av alla inloggade. Verifierade kan bara ändras av förvaltarna och moderatorer, låsta bara av moderatorer.</p>
		<div class="list" data-do="trailareas" data-filter="" data-title="Ledområden"
			data-filters=":Alla,open:Öppna,verified:Verifierade,locked:Låsta,hidden:Dolda"></div>
		<div class="list" data-do="trailhistory" data-filter="" data-title="Senaste ändringar"
			data-filters=":Alla,fee:Ledavgift eller länkar ändrade"></div>
		<div class="list" data-do="trailclaims" data-filter="all" data-title="Alla förfrågningar" data-fixed="1"></div>
	</section>

	<section id="felleder">
		<h2>Fel leder</h2>
		<p class="hint">Sträckor som besökare har rapporterat att det inte ska vara led på. Leden rättas i OpenStreetMap och försvinner från kartan vid nästa rendering.</p>
		<div class="list" data-do="trailreports" data-filter="open" data-title="Rapporter"
			data-filters="open:Öppna,fixed:Rättade,rejected:Avslagna,all:Alla"></div>
	</section>

	<section id="konton">
		<h2>Konton</h2>
		<p class="hint" id="usersummary"></p>
		<div class="list" data-do="users" data-filter="" data-title="Konton"
			data-filters=":Alla,new:Nya 7 dagar,app:Inloggade i appen,content:Med innehåll,empty:Utan innehåll,unverified:Ej verifierade"
			data-sorts="new:Nyast,markers:Flest markörer,comments:Flest kommentarer,login:Senast inloggad"></div>
	</section>

	<section id="tiles">
		<h2>Tiles</h2>
		<div id="tileerror"></div>
		<div class="tiles" id="tilekpis"></div>
		<div class="card">
			<h3>Tiles per timme, senaste 7 dagarna</h3>
			<div id="tilehour" class="chart"></div>
		</div>
		<div class="row">
			<div class="card grow">
				<h3>Tiles per minut, senaste 3 timmarna</h3>
				<div id="tileminute" class="chart"></div>
			</div>
			<div class="card">
				<h3>Per zoomnivå, 7 dagar</h3>
				<div id="tilezoom" class="hbars"></div>
			</div>
		</div>
		<p class="hint" id="tileupdated"></p>
		<div class="list" data-do="tileclients" data-filter="today" data-title="Vilka hämtar mest (IP och app/webbläsare)"
			data-filters="today:Idag,yesterday:Igår"></div>
	</section>

	<section id="besokare">
		<h2>Var besökarna tittar</h2>
		<p class="hint">Antal unika besökare per ruta (ungefär 10 km), från de grova positioner som kartan sparar.</p>
		<div class="filters" id="locdays">
			<button data-days="1">Senaste dygnet</button>
			<button data-days="7" class="active">7 dagar</button>
			<button data-days="30">30 dagar</button>
			<button data-days="365">Ett år</button>
		</div>
		<div id="locmap"></div>
	</section>
</main>

<script src="admin.js?v=20261229c"></script>
</body>
</html>
