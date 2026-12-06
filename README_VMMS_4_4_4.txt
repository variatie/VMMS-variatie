VMMS 4.4.4: route, openbare scheepspagina, muziek en tuigage

Vaarroute (proef)
- In Varen kies je Mijn huidige positie of Zelf vertrekpunt kiezen. Kies daarna
  een bestemming op de kaart of zoek via PDOK op plaats/adres. Controleer het
  punt op de kaart: een adres of plaatscentrum is niet altijd bevaarbaar.
- Het FIS-vaarwegnet is een vaste momentopname van 1 december 2026. Zonder de
  vier scheepsmaten is de route een ongecontroleerde schets. Met maten worden
  alleen geregistreerde dimensies meegenomen. De route toetst geen actuele
  stremmingen, waterstanden, bedientijden of vergunningen. Gebruik OpenCPN
  en actuele Vaarweginformatie voor de navigatie.
- Zoom 19 is de hoogste native achtergrondresolutie; de kaart vergroot verder
  tot zoom 21, zonder nieuwe achtergrondgegevens op die schaal.
- Een opgeslagen vertrekpunt is lokaal voor dit browserprofiel, niet in Drive.
  Deel een link met een privévertrekpunt niet openbaar.

Eigen AIS via Signal K (optioneel)
- Zorg op de Acer of het boordnetwerk eerst voor een Signal K-server waarop
  het eigen AIVDO-bericht van je AIS binnenkomt. Deel die server niet publiek.
- Als je USB-seriële AIS-poort al door OpenCPN wordt gelezen, laat dan niet
  twee programma’s direct dezelfde poort openen. Kies één bronproces;
  OpenCPN kan ook via het boordnetwerk positie/AIS van Signal K ontvangen.
- Lees in Signal K Data Browser bij vessels.self.navigation.position de exacte
  eigen AIS-bronnaam ($source). VMMS verwisselt andere bronnen niet ongemerkt
  met je AIS en gebruikt een oude AIS-positie niet als actuele vertrekplek.
- Vul in Varen → Scheeps-AIS verbinden via Signal K het lokale adres en de
  exacte bron in. Gebruik HTTP alleen voor dezelfde computer (localhost),
  anders een intern HTTPS-adres. Browser en server moeten de leesaanvraag
  voor dit VMMS-portaal toestaan; geen wachtwoorden of tokens in de URL.
  Werkt het niet, kies handmatig tot de koppeling aan de kade is getest.

Tuigage
- In Objecten zit Tuigage aan boord. Uit verbergt mast en tuigage in register,
  onderhoud en nulmeting. Aan toont ze en neemt geplande tuigage mee in het
  onderhoud. Het verandert geen opgeslagen datums of individuele statussen.
- Oude werkbonnen en historie worden niet verwijderd.

Muziek en Over de Variatie
- Speel een zelf gekozen lokaal audiobestand offline of laad een Spotify-link
  in het portaal. Spotify bepaalt hoe lang een embed mag afspelen.
- De openbare scheepspagina bevat geen contactgegevens, live positie, locatie,
  apparatuurarchief of gebruikersdata en heeft geen JavaScript.
