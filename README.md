# Elpris Card

Lovelace-kort til Home Assistant, der viser elpriser fra [Energi Data Service](https://github.com/MTrab/energidataservice) som søjlediagram – med eller uden afgifter, for de næste 12, 24 eller 36 timer.

![Elpris Card](https://raw.githubusercontent.com/Andware/elpris-card/main/screenshot.png)

## Funktioner

- Vælg én entity **med afgifter** og én **uden afgifter** – skift mellem dem med en knap i kortet
- Vis **12, 24 eller 36 timer** frem fra nu (kombinerer `raw_today`, `raw_tomorrow` og evt. forecast)
- Kvarterpriser (15 min) eller timegennemsnit
- Aktuel pris, laveste/gennemsnit/højeste i perioden og markering af den billigste sammenhængende blok (fx 3 timer til opladning af elbil)
- Farver efter prisniveau – relativt til perioden eller med faste grænser
- Forecast-priser (Carnot) udfylder perioden, når de rigtige priser ikke rækker – vist gråt
- Klik/tryk låser prisen for en søjle; træk med fingeren for at bladre
- Håndterer skift mellem sommer- og vintertid, og viser ugedag ved tider der ikke er i dag
- Visuel editor i dashboard-UI'et
- Følger HA-temaet (lys/mørk)

## Installation

### HACS (custom repository)

1. HACS → ⋮ → **Custom repositories**
2. Indsæt `https://github.com/Andware/elpris-card`, kategori **Dashboard**
3. Søg efter *Elpris Card* og installér
4. Genindlæs browseren (Ctrl/Cmd + Shift + R)

### Manuelt

1. Kopiér `dist/elpris-card.js` til `/config/www/elpris-card.js`
2. Indstillinger → Dashboards → ⋮ → **Ressourcer** → Tilføj ressource
   - URL: `/local/elpris-card.js?v=1`
   - Type: **JavaScript-modul**
3. Genindlæs browseren. Ved opdatering af filen: hæv `?v=` for at undgå cache.

Brug kun én af metoderne – to ressourcer med kortet giver uforudsigelig opførsel.

## Betjening

- **Hover** (mus) viser prisen for søjlen under markøren.
- **Klik / tryk** på en søjle låser prisen fast, indtil du vælger en anden søjle. Klik eller tryk på samme søjle igen for at frigive den.
- **Træk fingeren** hen over grafen på mobil for at bladre mellem søjlerne.
- Tooltip viser pris, tidsrum og forskel i forhold til prisen nu.

Grafen stopper touch-hændelser, så swipe-navigation ikke skifter view, når du trækker over søjlerne. Bruger du HACS-pluginnet *Swipe Navigation*, kan du også tilføje `elpris-card` til dets `skip_tags`.

## Konfiguration

```yaml
type: custom:elpris-card
title: Elpris
entity_with_tax: sensor.energidatamedafgifter
entity_without_tax: sensor.energidatudenafgifter
hours: 36
price_mode: with
```

> Entity-id'et er ikke nødvendigvis det samme som navnet. Tjek under Indstillinger → Enheder & tjenester → Entities.

| Option | Standard | Beskrivelse |
|---|---|---|
| `entity_with_tax` | – | Sensor fra Energi Data Service med afgifter |
| `entity_without_tax` | – | Sensor uden afgifter (mindst én af de to skal angives) |
| `price_mode` | `with` | Hvad der vises ved indlæsning: `with` / `without` |
| `hours` | `24` | `12`, `24` eller `36` |
| `show_controls` | `true` | Vis knapper i kortet til afgifter og 12/24/36 t |
| `resolution` | `quarter` | `quarter` (15 min) eller `hour` (timegennemsnit). `hour` giver tydeligere søjler ved 36 t |
| `unit` | `kr` | `kr` eller `ore` |
| `decimals` | `2` | Decimaler når enheden er kr. |
| `cheapest_hours` | `3` | Fremhæv billigste sammenhængende blok på N timer. `0` slår fra |
| `show_average` | `true` | Stiplet gennemsnitslinje |
| `title` | `Elpris` | Titel |
| `chart_height` | `170` | Grafens højde i px (100–400). Bredden tilpasser sig automatisk kortet |

### Forecast

| Option | Standard | Beskrivelse |
|---|---|---|
| `show_forecast` | `true` | Udfyld perioden med forecast-priser, når de rigtige priser ikke rækker |
| `forecast_style` | `grey` | `grey` = lysegrå søjler. `faded` = prisfarven, men falmet |

Forecast-priser bruges kun efter de sidste rigtige priser. De vises med et skraveret område, en stiplet skillelinje, `≈` foran beløbet og en note under grafen. Farveniveauerne i relativ tilstand beregnes kun ud fra de rigtige priser.

Ved **36 timer** rækker de rigtige priser sjældent hele vejen – også efter kl. 13, hvor morgendagens priser er kendt, slutter de ved midnat i morgen. Resten fyldes med forecast, hvis det er slået til.

Forecast kræver, at Carnot-forecast er slået til for sensoren i Energi Data Service-integrationen (attributten `forecast`). Har sensoren ingen forecast, vises en note i stedet.

### Farver (grøn / gul / rød)

| Option | Standard | Beskrivelse |
|---|---|---|
| `color_mode` | `relative` | `relative` = i forhold til periodens laveste/højeste pris. `fixed` = dine egne beløb |
| `relative_low` | `33` | (relative) Under denne % af prisspændet er grøn |
| `relative_high` | `66` | (relative) Fra og med denne % er rød, imellem er gul |
| `low_threshold` | – | (fixed) Grøn til og med dette beløb i kr. – med afgifter |
| `high_threshold` | – | (fixed) Rød fra og med dette beløb i kr. – med afgifter |
| `low_threshold_without` | = `low_threshold` | (fixed) Samme for visningen uden afgifter |
| `high_threshold_without` | = `high_threshold` | (fixed) Samme for visningen uden afgifter |
| `show_legend` | `true` | Vis farveforklaring under grafen |

Grænserne angives altid i kr./kWh, også når `unit: ore` er valgt. Separate grænser for "uden afgifter" er nødvendige, fordi den samme grænse ellers ville gøre næsten alt grønt i den visning.

```yaml
type: custom:elpris-card
entity_with_tax: sensor.energidatamedafgifter
entity_without_tax: sensor.energidatudenafgifter
color_mode: fixed
low_threshold: 0.5
high_threshold: 1.2
low_threshold_without: 0.3
high_threshold_without: 0.9
```

Hvis `color_mode: fixed` er valgt uden grænser, falder kortet tilbage til relativ farvning og viser en advarsel.

Valg foretaget med knapperne i kortet gemmes ikke – ved genindlæsning bruges `price_mode` og `hours`.

## Test lokalt

Åbn `demo/index.html` i en browser (kræver `demo/states.js` med eksempeldata). URL-parametre:

- `?now=2026-10-24T22:10:00%2B02:00` – fast "nu"-tid
- `?h=12,24,36` – hvilke perioder der vises
- `?fc=1` – simulér formiddag før morgendagens priser
- `?dark=1` – mørkt tema

## Udgivelse

Hæv `CARD_VERSION`, tilføj en linje i `CHANGELOG.md` og opret en GitHub-release med et tag som `v1.5.0`. Workflowet `release.yml` sætter versionen i filen og vedhæfter `elpris-card.js` til releasen, som HACS installerer fra.
