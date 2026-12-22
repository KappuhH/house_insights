# BuildStory

**BuildStory** vertelt het verhaal van je verbouwing: per project plattegronden, principedetails en bouwfoto's op één plek.

- Inloggen met e-mail en wachtwoord; elke gebruiker heeft zijn eigen projecten.
- Per project: plattegronden uploaden (PDF of afbeelding, met paginakeuze en bijsnijden), principedetails toevoegen (PDF of afbeelding) en als genummerd bolletje op één of meer plattegronden plaatsen.
- Foto's uploaden met bouwfase (algemeen, sloopfase, ruwbouw, afbouw), gekoppeld detail, laag, ruimte en een locatie op de plattegrond. Filteren op al deze kenmerken. In Beheer kun je in de tab Foto's met Selecteren meerdere foto's tegelijk aan een laag toewijzen; in de fotoviewer wijzig je de laag van één foto direct.
- Beheer: alles achteraf wijzigen, verplaatsen (bolletjes slepen) of verwijderen.
- Delen: per project een leeslink waarmee anderen zonder account kunnen meekijken. De link kun je intrekken of vervangen.
- Ruimtes: de eigenaar tekent ruimtes op een plattegrond (Beheer → Ruimtes → + Ruimte tekenen: klik de hoeken aan en sluit via het eerste punt, een dubbelklik of Klaar). Foto's en details krijgen automatisch de ruimte waarin hun bolletje staat; een foto zonder locatie kun je zelf aan een ruimte koppelen. In de tabs Details en Foto's filter je op ruimte, en een klik op een ruimte toont alle details en foto's daarin.
- Lagen: per plattegrond lagen aanmaken, zoals Technische details of Ideeën, met een eigen kleur (een nieuwe laag kan in één keer op meerdere plattegronden). Bolletjes en foto's in een laag krijgen een gekleurde rand. Lagen zet je aan of uit op de plattegrond, en lagen met dezelfde naam filter je samen in de tabs Details en Foto's. Kies bij "Nieuw geplaatst in" de laag voor nieuwe bolletjes; bestaande wijzig je in het detail- of fotovenster.
- Tijdlijn: een aparte pagina waarop geïnteresseerden de bouw volgen, met een eigen link (tab Tijdlijn → Tijdlijn delen). Alleen foto's met het vinkje "Op tijdlijn" zijn te zien, nieuwste eerst, per maand en dag, met bouwfase en bijschrift. Plattegronden, details en opmerkingen blijven privé. Het vinkje zet je per foto (fotoviewer of Bewerken), bij het uploaden, of voor meerdere foto's tegelijk via Selecteren in de tab Foto's.
- Meten: de eigenaar stelt per plattegrond één keer een referentieafstand in (Beheer → Meten → Schaal instellen: klik begin en einde van een bekende maat en vul de lengte in meters in). Daarna kan iedereen, ook gasten met de deellink, afstanden meten door punten aan te klikken, ook over meerdere delen met een totaal. Shift houdt de lijn recht, Backspace maakt het laatste punt ongedaan, Esc stopt.
- Opmerkingen: gasten met de deellink plaatsen opmerkingen op een plek in de plattegrond (met hun naam). De eigenaar ziet ze in de tab Opmerkingen en kan ze afhandelen, heropenen, verplaatsen of verwijderen. Per project uit te zetten in het venster Delen.

De app is een statische website (GitHub Pages) met [Supabase](https://supabase.com) voor login, database en bestandsopslag. Alles is privé: de database en bestanden zijn beveiligd met Row Level Security, en de deellink loopt via een Edge Function.

## Huisstijl
Logo "In aanbouw": een huis dat nog getekend wordt, met de pen erop. Bestanden in [`assets/brand/`](assets/brand/): `logo.svg` (op licht), `logo-wit.svg` (op donker), `favicon.svg`, `app-icon.svg` en PNG-iconen.

Palet "Bos & Terracotta":

| Rol | Kleur |
|---|---|
| Tekst en logo (bosgroen) | `#1f3a2b` |
| Knoppen en links | `#2f5a41` |
| Pen in het logo (terracotta) | `#d2693c` |
| Bolletjes met cijfer (diepe terracotta) | `#b8552c` |
| Achtergrond (kalk/leem) | `#f2efe8` |
| Pen op donker | `#e98a5c` |
| Opmerkingen (stro) | `#a8761a` |

## Eenmalig instellen

### 1. Supabase-project aanmaken
1. Maak een gratis account op [supabase.com](https://supabase.com) en klik op **New project**. Kies regio **West EU (Ireland)** of **Central EU (Frankfurt)**.
2. Ga naar **SQL Editor → New query**, plak de inhoud van [`supabase/schema.sql`](supabase/schema.sql) en klik op **Run**. Dit maakt de tabellen, de beveiliging, de functies voor deellinks en opmerkingen en de privé bucket `project-files` aan.

   Na een update van de app: voer `schema.sql` gewoon opnieuw uit. Bestaande gegevens blijven staan.

### 2. Edge Function voor deellinks
1. Ga naar **Edge Functions → Deploy a new function → Via Editor**.
2. Noem de functie precies `shared-project`, plak de inhoud van [`supabase/functions/shared-project/index.ts`](supabase/functions/shared-project/index.ts) en klik op **Deploy**.
3. Open de functie → **Details** en zet **Verify JWT with legacy secret** (of "Enforce JWT verification") **uit**. De functie controleert zelf het deeltoken.

Met de Supabase CLI kan het ook: `supabase functions deploy shared-project --no-verify-jwt`.

Is de code van de functie gewijzigd, open dan de functie → **Code**, plak de nieuwe inhoud en klik op **Deploy updates**.

### 3. Inloggen instellen
1. **Authentication → URL Configuration**: zet **Site URL** op het adres van de app, bijv. `https://kappuhh.github.io/house_insights/`, en voeg dat adres ook toe bij **Redirect URLs**.
2. Maak je account aan via de app ("Account aanmaken") en bevestig je e-mail.
3. Wil je niet dat anderen een account kunnen maken? Zet daarna **Authentication → Sign In / Providers → Allow new users to sign up** uit.

### 4. App koppelen
Vul in [`js/config.js`](js/config.js) de **Project URL** en de **publishable/anon key** in (Project Settings → API Keys). Die sleutel is bedoeld voor de browser en mag in de repository staan. Zet hier nooit de `service_role`/secret key.

Push naar `main`; GitHub Pages publiceert de app op `https://kappuhh.github.io/house_insights/`.

## Opslag
Het gratis Supabase-plan heeft 1 GB bestandsopslag en 50 MB per bestand. Foto's worden in de browser verkleind tot max. 2000 px (± 0,3–0,8 MB), met een miniatuur van 480 px. Plattegronden worden opgeslagen als afbeelding van max. 3000 px; van een detail-PDF blijft ook het origineel bewaard.

Let op: gratis Supabase-projecten worden gepauzeerd na een week zonder gebruik. Via het dashboard zet je ze met één klik weer aan; er gaat niets verloren.

## Ontwikkelen en testen
Er is geen buildstap; open de map met een willekeurige webserver, bijv. `python3 -m http.server 8765`.

- `tests/run-db-tests.sh`: test `supabase/schema.sql` (tabellen, RLS, opslagbeleid) tegen een lokale Postgres 16+ met een nagebootste Supabase-omgeving.
- `tests/e2e.mjs`: doorloopt de hele app in Chromium (Playwright) tegen een nagebootste Supabase-client (`tests/mock-supabase.js`).

Externe bibliotheken staan in `vendor/`: supabase-js 2.120.1 en pdf.js 4.10.38.

`legacy/` bevat de eerste, statische versie van de site met de vaste plattegronden van Den Blieklaan 60.
