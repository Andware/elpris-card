# Changelog

## 1.5.1
- Sikkerhed: `title` og entity-id'er escapes, før de indsættes i HTML (forhindrer script-injektion via en delt dashboard-konfiguration)
- `cheapest_hours`, `decimals` og `chart_height` tvinges til heltal inden for gyldige grænser i `setConfig`; rå konfigurationsværdier indsættes aldrig i HTML
- Ugyldig `decimals` eller tidszone får ikke længere kortet til at gå ned

## 1.5.0
- Ny periode: **36 timer** (`hours: 36` og knap i kortet)
- Tider der ikke er i dag vises med ugedag (laveste/højeste, billigste blok, tooltip og forecast-note)
- Korrekt note når morgendagens priser er kendt, men perioden rækker længere
- Repo-links peger på github.com/Andware/elpris-card
- `hacs.json`: `country: DK` (krav for HACS default, da kortet kun bruges i Danmark)

## 1.4.0
- Forecast-priser (Carnot) udfylder perioden, så der altid vises 12/24 timer – kan slås fra med `show_forecast`
- Forecast vises lysegråt (`forecast_style: grey`) eller som falmet prisfarve (`faded`), med skillelinje og `≈` på beløb
- Relativ farvning beregnes ud fra rigtige priser, så et højt forecast ikke forskyder farverne
- Note når sensoren ikke har forecast

## 1.3.0
- Klik/tryk på en søjle låser prisen fast, indtil en anden søjle vælges (samme søjle igen frigiver)
- Træk med fingeren hen over grafen for at bladre mellem søjler
- Tooltip viser pris, tidsrum og forskel i forhold til prisen nu
- Touch-hændelser i grafen stoppes, så swipe-navigation ikke skifter view
- Rettet ombrydning af linjen "Billigste N t" på smalle kort

## 1.2.0
- Grafen tilpasser sig kortets faktiske bredde (rettet klipning af søjler i smalle kolonner)
- Dynamisk tæthed på tidsaksen og venstre margen efter y-labels
- Ny option `chart_height`

## 1.1.0
- `color_mode`: `relative` eller `fixed`
- Egne prisgrænser for grøn/gul/rød – separat for med og uden afgifter
- Justerbare procentgrænser i relativ tilstand
- Farveforklaring under grafen (`show_legend`)

## 1.0.0
- Første version: med/uden afgifter, 12/24 timer, kvarter/time, billigste blok, visuel editor
