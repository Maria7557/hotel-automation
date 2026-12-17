# Hotel

Signal Monitoring setup, privacy and production configuration:
[docs/monitoring.md](docs/monitoring.md).

Мобильное приложение для автоматической обработки гостиничных заявок: тарифы по датам, персональные предложения, Google email, WhatsApp через WAHA и подтверждение гостя.

## Структура

- `apps/mobile` — Expo Native приложение владельца отеля.
- `apps/server` — единый API, embed-форма, веб-предложение и worker.
- `packages/domain` — подбор, тарифный расчёт и состояние заявки.
- `packages/contracts` — общие схемы API.
- `packages/design` — общие бренд-токены для React Native и web.
- `packages/templates` — безопасные email/WhatsApp-шаблоны и SSR-страница предложения.

Подробный порядок реализации: [docs/implementation-plan.md](docs/implementation-plan.md).
Текущий прогресс: [docs/progress.md](docs/progress.md).

## Локальный запуск

Требования: Node.js 24+, npm и PostgreSQL 16+ либо Docker.

```bash
npm install
cp apps/server/.env.example apps/server/.env
cp apps/mobile/.env.example apps/mobile/.env
docker compose up -d postgres
npm run db:migrate --workspace @hotel/server
```

Перед запуском замените `AUTH_SECRET` в `apps/server/.env` случайной строкой длиной не менее 32 символов.
Для фактической отправки предложений включите `DELIVERY_WORKER_ENABLED=true`. Без этого заявки и доставки создаются, но worker намеренно не отправляет сообщения.

В трёх терминалах:

```bash
npm run dev:server
npm run dev:mobile
npm run dev:clients
```

Для входа в веб-версию откройте `http://localhost:8081` и используйте `http://localhost:4000` для API, чтобы браузер передавал cookie сессии.
Для физического телефона укажите в `apps/mobile/.env` LAN-адрес компьютера вместо `localhost`, например `http://192.168.1.20:4000`.

## Быстрый вход

- Google web: задайте `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`; в Google Cloud добавьте точный web origin приложения.
- Google iOS/Android: используйте тот же Web client ID, задайте `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` и `EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME`, создайте отдельные iOS/Android OAuth clients для `com.hotel.staff` и Android signing SHA-1. Нужен Expo development/production build — Expo Go не включает нативный модуль.
- Apple iOS: включите Sign in with Apple для App ID `com.hotel.staff` в Apple Developer. Проверять нужно на реальном iPhone.
- Сервер: перечислите допустимые Google audiences в `GOOGLE_AUTH_CLIENT_IDS`, Apple bundle/Services IDs — в `APPLE_AUTH_CLIENT_IDS`.

Вход в аккаунт запрашивает только базовый профиль и подтверждённый email. OAuth-доступ к Gmail для отправки писем подключается отдельно в настройках.

## Проверка

Password recovery is available from **Sign in with password → Forgot password?** on web and mobile. Reset links open the web app, expire after 30 minutes and can be used once. A new link replaces the previous one; emails are limited to one per account per minute. After resetting, all account sessions are revoked and the user signs in again. Google/Apple-only accounts continue using their provider.

Run migration `0016_password_reset_tokens` before enabling recovery. Set server `APP_BASE_URL` to the public web app URL (`https://ospio.online` in production or `http://localhost:8081` locally). Configure `NOTIFICATION_SMTP_HOST`, `NOTIFICATION_SMTP_USERNAME`, `NOTIFICATION_SMTP_PASSWORD` and `NOTIFICATION_FROM_EMAIL` with an authenticated SMTP relay and a sender address the relay authorizes. The platform sender also delivers staff notifications. `NOTIFICATION_SMTP_PORT` defaults to 587 with STARTTLS. Set it to 465 for implicit TLS. Missing sender configuration shows an unavailable message. Links keep the token in the URL fragment so it does not appear in HTTP access logs. Emails use the user's saved language, with the request language as fallback.

In production, set these values in `/etc/hotel-automation/server.env` and restart `hotel-automation.service` to load them. Submit **Forgot password?** for a test account that uses a password. Check the inbox, open the link, reset the password, and verify that the account accepts the new password and rejects the old one.

The public API endpoints are `POST /v1/auth/forgot-password` (`{ email }`, generic `202` response) and `POST /v1/auth/reset-password` (`{ token, password }`, `204` on success). Passwords use the registration policy of 10–128 characters. Requests are limited per IP, and the account email cooldown is persisted across API instances. Recovery emails are sent in the background; shutdown drains pending work. PostgreSQL persistence and concurrency checks use `AUTH_TEST_DATABASE_URL` pointing to a disposable test database.

```bash
npm run check
npm run build --workspace @hotel/server
npm run export --workspace @hotel/mobile
npx expo-doctor@latest apps/mobile
npm exec --workspace @hotel/server -- drizzle-kit check
```

Текущая база включает регистрацию и сессии, профиль и фотографии по URL, комнаты, тарифы по датам, серверный расчёт, публичный intake, автоматическое неизменяемое предложение, веб-страницу Accept и живой dashboard в Expo. В приложении доступны редактор шаблонов, preview, тестовая отправка, подключение Google OAuth и WAHA. Встроенный worker отправляет реальные email/WhatsApp, безопасно повторяет только однозначно повторяемые ошибки и не дублирует отправку при неоднозначном сетевом ответе.

Каждая заявка получает постоянный уникальный номер бронирования: `1`, `2`, `3` и далее, без букв и ведущих нулей. Он отображается в списке заявок, доступен для поиска и копирования во внутреннюю систему отеля, а также возвращается API как `reservationNumber`. Миграция `0013_reservation_numbers` присваивает номера существующим заявкам. Номера общие для всех отелей, не переиспользуются после удаления и могут иметь пропуски при повторных запросах или откате транзакций.

Staff can add enquiries from any channel using **Requests → New request**, including before website setup is complete. Enter guest details or choose a saved client to fill the name, email, phone and language. Both email and a phone number with its country code are required before saving, including for saved clients with incomplete contact details. Guest language uses a dropdown. Enter the stay dates, occupancy, BB/HB/FB and optional notes. **Send offer now** is enabled by default for new requests: off saves for review; on prepares an offer and queues email and WhatsApp. The authenticated `POST /v1/inquiries` endpoint requires an `Idempotency-Key` (1–153 characters) and takes the hotel from the signed-in user. Manual source and staff identity are recorded with the request. Demo entries remain in memory and never send messages.

Use **Duplicate** on a reservation page to open a new request with the guest, contacts, language, dates, occupancy, board, notes and priced room offers prefilled. Review and edit the copied information before saving; copied offer prices are recalculated from the current rates for the new stay. Saving creates a separate reservation number, resets acceptance/payment/delivery history and leaves sending off by default. A saved client is not required: requests store their guest details directly, and the existing contact worker handles client linking separately.

**Received via** supports Phone call, Walk-in, Website form, Email, WhatsApp and Other. The selected channel is shown on the reservation and preserved when duplicating it. Website enquiries are recognised automatically.

Guest language defaults to Italian (`it`) across enquiry forms, contacts, website intake, email/WhatsApp offers and proposal pages. Staff can select another language; duplicates and saved contacts retain the guest’s existing choice. Guest language is independent of the hotel locale. The website script accepts `data-language="en"` as an explicit override, or an existing form can supply a `data-hotel-field="language"` field (custom selector: `data-guest-language`).

The authenticated `POST /v1/inquiries/form` endpoint uses the signed-in user’s hotel and an `Idempotency-Key` (1–155 characters). It accepts enquiries without website origin setup and processes them through the ordinary website enquiry flow.

Open a reservation and select **Create offer** in the page header or beside the offer count. Guest contacts, language, stay dates, adults, children’s ages, room, board, rate plan, deposit and cancellation terms are prefilled. Each of the 1–6 choices can have alternative dates, guests, board and extras. Rates are calculated automatically from the room’s complete nightly tariff coverage; missing rates block sending instead of inventing a price. Discounts apply to accommodation plus extras, and deposit amounts are calculated from the discounted total. The editor previews prices and the server recalculates on send, rejecting a changed quotation with `409 OFFER_PRICE_CHANGED`.

Use **Settings → Rooms & rates → Extras & defaults** to create services with prices charged once per stay, per night, per guest, or per guest per night. Per-guest extras include adults and children. Extras marked **Include by default** are included in automatic offers; staff can deselect them. Configure the default deposit percentage and cancellation policy here. Staff views and the guest page show each offer’s selected settings, charge quantities, totals and `available`, `expired` or `accepted` status. Email and WhatsApp also include the quoted settings and price breakdown. Sent snapshots retain their prices and terms after catalog changes. Migration `0014_offer_settings` adds the hotel’s extras/defaults storage; run the normal server migration before using these settings.

Website requests send offers automatically unless the guest leaves a non-blank note. Such requests retain the note, show `manual_review` and schedule no guest messages. Staff review the request and use **Create offer** to send the calculated choices. Staff can send up to ten offers on one reservation. Each new offer has its own link and validity period, and sending additional offers leaves earlier links available until their deadlines. The default is seven days. Change **Offer link expiration (hours)** under **Settings → Expirations** to set the default for future offers. Accepting an offer expires every alternative and applies the selected stay to the same reservation. Staff can edit a sent offer and keep its guest link. Expired links still display a booking/availability link to the hotel website (or its first configured website origin). Accepted reservations display their selected settings and cannot be edited or sent again.

The authenticated editor endpoints are `GET /v1/inquiries/:inquiryId/offer-editor` and `POST /v1/inquiries/:inquiryId/offers/preview`. Send using `POST /v1/inquiries/:inquiryId/offers` with an `Idempotency-Key`, `baseOfferId` (or `null` for the first set), and 1–6 `offers`. The current editor uses `pricingMode: "automatic"`, `roomId`, `planCode`, stay settings, selected `extraIds`, optional discount/deposit/policy and `quotedTotalCents`; catalog prices are never accepted from the client. Legacy staff clients can still send an explicit manual total, recorded with `pricingSource: "staff"`. Settings use `GET/PUT /v1/offer-settings`. Run PostgreSQL concurrency and persistence checks with `OFFERS_TEST_DATABASE_URL` pointing to a disposable test database.

## Staff calendars

In Schedule and Availability, select the title between the arrows to open the date picker. The title omits the current year. Choose a date or use **Today** inside the picker to return to the current date in the hotel’s time zone. The calendar keeps your view and filters. Weeks run from Sunday through Saturday. Use the calendar icon to switch views and the bed icon to filter stays or rooms. The arrows move by the displayed period.

**Schedule** (`#/schedule`) shows only **Full confirmed** bookings. Verify receipt of the required payment, then select **Confirm booking** on the reservation. Guest acceptance, payment requests, sending a link and even a recorded PayPal deposit all leave final confirmation to hotel staff.

Choose Day, Week, 2 weeks, Month or 4 months. Use the date picker to choose the day whose stays appear below the Week and 2 weeks grids. In Month and 4 months, select a date in the calendar to see that day’s stays below. Combine Arrivals, Departures and Stay over to filter both the counts and the selected day’s list. Checkout counts as a departure. Open a stay (`#/schedule/<inquiryId>`) to see the selected offer and visit the linked client or reservation.

Open the **Settings** gear to search the current calendar period by guest name, room number, room category or reservation number. Room numbers match categories in the current inventory, since bookings are recorded by category. The search applies to both the counts and the selected day’s list and works with the stay-type filter. **Reset filters** clears both.

Schedule and Availability use the full screen width. In the weekly Availability grid, mint means all rooms are available, amber means some are available and an empty gray cell means none are available. On larger screens, select **Room** to switch between the full room column and a compact column the width of one day. The room rows adjust to the available height. When expanded room numbers or a longer inventory require scrolling, the dates stay visible.

Arrival cards show the accepted offer’s price breakdown directly in the schedule. The card includes accommodation, extras, discounts, final price, amount paid and balance due at check-in. Quoted deposits and payment requests are shown separately. Only a recorded PayPal deposit reduces the balance. Check bank transfers and Nexi payments separately because the app records requests for those methods without confirming receipt.

To cancel a confirmed stay, choose **Cancel booking** on the stay or reservation, enter a private staff note and select **Confirm cancellation**. The room is released, the guest link shows the cancellation and the booking moves to **Cancelled** under **All**. The reservation keeps its original confirmation and payment history. Staff handle refunds and guest communication separately. Migration `0033_booking_cancellation` stores the cancellation time, staff account and note.

**Availability** (`#/availability`) offers **Week**, **2 weeks**, **Month** and **4 months** views. Choose all rooms or one category. In either monthly view, select a date to see room names, room numbers and available counts below the calendars. Use the pen at the end of a category row to edit its nightly limit. In weekly views, select **#** to reveal individual room rows and use their pens to block or release rooms. Monthly views show a pen next to each room number. The editor starts on the selected date and lets you change the date range. The name, guest capacity, beds and room count link to the room’s settings.

Select the **Settings** gear at the top right to set adults and children per room and select required features. The calendar totals and room list include only categories that can fit the whole group and have every selected feature. Filters stay active when you close the panel or change dates and views. **Reset filters** restores all categories.

Each confirmed stay on the Schedule consumes one room in the selected category from check-in through the night before checkout. The available count is the smaller of the nightly limit and the number of unblocked rooms, minus occupied rooms, with a minimum of zero. A category without an active rate for a night shows **No rate** and contributes zero to that night's total. A block follows the physical room when its category changes. The first and last nights in the editor are both included.

Availability reads the selected room ID and stay dates at query time. Reservations never overwrite manual limits or blocks. Availability edits leave inventory, requests, offers, payments and guest pages unchanged. Migration `0032_room_availability` creates a separate table with one row per limit or block per night, keyed to a category or a physical room by ID. Removing a limit or block deletes just those rows.

The authenticated endpoints `GET /v1/reservation-schedule` and `GET /v1/room-availability` accept `start` and `endExclusive` for up to 123 days. `PUT /v1/room-availability` accepts the same date fields for up to 366 nights, a `roomId` and an `availableCount`. With a `roomUnitId`, use zero to block the room. A null count removes the selected limit or block. Set `CALENDAR_TEST_DATABASE_URL` to a disposable database to run the calendar tests against PostgreSQL as well as in memory.

## Request dashboard date scopes

**All incoming** and its total show requests received today in the hotel's timezone. Its status filters remain within today when search is empty. Searching by reservation number, guest, room or board searches across all dates and keeps the daily total unchanged. Clearing search returns to today's list.

**To do** includes all outstanding new, payment-link-needed and attention requests, including requests from previous days. Its action counts and pending payment value use that same all-date scope, independent of the current search, filter or page. Marking a payment link as sent removes the request from To do but preserves exact-number search and client history.

The dashboard API accepts `scope=today` (default) or `scope=actions`. Deploy the server before the updated staff app; the older server rejects the new query field. No database migration is required. Run the PostgreSQL regression tests with `DASHBOARD_TEST_DATABASE_URL` pointing to a disposable database.

## Website form API

Open **Settings → Website form** to configure your **Website form API**. Add the exact address of the website containing the form under **Allowed websites**, then copy the company API URL or the website connection script. For Gargano Mizar's Rooms page, save `https://www.garganomizarhotel.com`.

For the existing QuotoCRM widget, add the copied script to the page alongside the widget. It finds `#form_quoto` even when the widget creates it later, then sets the form action to the company's Ospio URL. Set `data-form` to the form's selector if it uses a different ID. If you edit the form markup directly, use the company URL as `action`, `method="post"`, and `enctype="multipart/form-data"`.

The company URL is `POST /v1/public/hotels/:publicKey/inquiries`. Ospio selects the company from that URL and checks the submitting origin against that company's saved websites. The QuotoCRM fields `hotel`, `id_sito` and `idsito` require no change for routing.

- Send `nome`, `cognome`, `email`, `telefono`, `data_arrivo` and `data_partenza` (`YYYY-MM-DD`), plus `consenso=on` for data-processing consent. `language` and `messaggio` carry the guest language and optional note.
- Include one room and up to five additional rooms if requested. Send each room using its own index `N` in `TipoSoggiorno_N`, `NumAdulti_N`, `NumBambini_N`, and `EtaB1_N`, `EtaB2_N`, and subsequent child-age fields. Room indices can skip numbers. A blank child count means zero, and age `0` is valid.
- Include the phone country code for WhatsApp delivery. Local numbers and unsupported meal plans such as All Inclusive are saved for staff review. Multiple rooms or a guest note also require review.
- With a native browser submission, provide the confirmation page in `urlback` on the same origin as the form. The connection script fills in the current page if `urlback` is empty. After Ospio saves the enquiry, the browser posts `NumeroPrenotazione` and `idsito` to that page with `res=sent` and the base64-encoded reservation number in the query, as in the existing form flow.
- With `fetch`, send `FormData` as the body so the browser sets the multipart boundary. The API returns JSON with `data.inquiryId` and `data.reservationNumber` (`202` for a new enquiry, `200` with `data.replayed: true` for a retry). A stable `Idempotency-Key` of up to 154 characters identifies a submission. Without the header, Ospio deduplicates identical normalized enquiries within the company.

### Website form submit example

This example shows the booking enquiry POST to Ospio with all 50 multipart fields and synthetic guest and organisation details. Replace `api_url` with the company URL from **Copy API URL** and use one of the company’s allowed websites for `site_origin`. Update `/en/rooms/` to the form’s confirmation page. The example includes an optional additional room. To send one room, omit the fields ending in `_3` and set `adulti=2`.

```bash
api_url="https://api.example.com/v1/public/hotels/YOUR_HOTEL_PUBLIC_KEY/inquiries"
site_origin="https://hotel.example"

curl --request POST "$api_url" \
  --header "Origin: $site_origin" \
  --header 'Accept: text/html' \
  --form-string 'oggetto_email=Enquiry for OrganisationName' \
  --form-string 'id_sito=1000' \
  --form-string 'idsito=1000' \
  --form-string 'id_lingua=2' \
  --form-string 'language=en' \
  --form-string 'lang_dizionario=en' \
  --form-string 'id_lang=2' \
  --form-string 'captcha=' \
  --form-string 'REMOTE_ADDR=' \
  --form-string 'HTTP_USER_AGENT=' \
  --form-string "urlback=$site_origin/en/rooms/" \
  --form-string 'adulti=5' \
  --form-string 'bambini=1' \
  --form-string 'utm_source=' \
  --form-string 'utm_medium=' \
  --form-string 'utm_campaign=' \
  --form-string 'HTTP_REFERRER=' \
  --form-string '_ga=' \
  --form-string 'CLIENT_ID=' \
  --form-string 'action=send' \
  --form-string 'hotel=OrganisationName' \
  --form-string 'nome=ClientFirstName' \
  --form-string 'cognome=ClientLastName' \
  --form-string 'email=client@example.test' \
  --form-string 'telefono=02079460958' \
  --form-string 'data_arrivo=2030-07-14' \
  --form-string 'data_partenza=2030-07-19' \
  --form-string 'DataArrivo=' \
  --form-string 'DataPartenza=' \
  --form-string 'TipoSoggiorno_1=All Inclusive' \
  --form-string 'NumAdulti_1=2' \
  --form-string 'NumBambini_1=1' \
  --form-string 'EtaB1_1=4' \
  --form-string 'EtaB2_1=' \
  --form-string 'EtaB3_1=' \
  --form-string 'EtaB4_1=' \
  --form-string 'EtaB5_1=' \
  --form-string 'EtaB6_1=' \
  --form-string 'TipoSoggiorno_3=Half Board' \
  --form-string 'NumAdulti_3=3' \
  --form-string 'NumBambini_3=' \
  --form-string 'EtaB1_3=' \
  --form-string 'EtaB2_3=' \
  --form-string 'EtaB3_3=' \
  --form-string 'EtaB4_3=' \
  --form-string 'EtaB5_3=' \
  --form-string 'EtaB6_3=' \
  --form-string 'messaggio=Please include availability for both rooms.' \
  --form-string 'consenso=on' \
  --form-string 'apbct_visible_fields='
```

`Accept: text/html` requests the native confirmation response. In a browser, that response POSTs `NumeroPrenotazione` and `idsito` to `urlback`. Use `Accept: application/json` to read the result in cURL. The example is saved for staff review.

## Подключения

- Google: задайте `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` и точный `GOOGLE_REDIRECT_URI`, затем запустите OAuth из приложения. Используется только scope отправки Gmail.
- WAHA: оператор платформы задаёт `WAHA_BASE_URL` и `WAHA_API_KEY` на сервере один раз. Отель нажимает `Connect WhatsApp`, сканирует QR-код и не видит технические параметры шлюза.

Подробности worker и его гарантий: [apps/server/docs/delivery-worker.md](apps/server/docs/delivery-worker.md).

## Дизайн-система

- [Бренд-бук и правила интерфейса](docs/brand-book.md)
- [Дизайн-токены JSON](design/tokens.json)
- [CSS-переменные](design/tokens.css)

Референс: Smart Home App UI Kit в Figma. Из него перенесены визуальная логика, типографическая шкала, геометрия, цветовые роли и подход к компонентам. Тематика и пользовательские сценарии адаптированы под гостиничный продукт.

Клиенты и отдельный фоновый worker: [apps/server/docs/clients.md](apps/server/docs/clients.md).

## Board basis: BB / HB / FB

Website enquiries submitted as JSON require `mealPlan` with exactly `BB`, `HB`, or `FB` (case-sensitive). The widget provides the choice; existing forms can map it using `data-meal-plan="[name='mealPlan']"` or `data-hotel-field="mealPlan"`. Radio groups and selects are supported. The board is persisted on the enquiry and immutable offer snapshot, displayed in request summaries, and included in guest/staff messages.

Rates and previews also require `mealPlan`. A room can have BB, HB and FB rates for the same dates and plan code; overlaps are rejected within the same room + plan + board. Automatic offers use only the requested board. Missing matching board rates create a request needing attention and never substitute another board.

`nightlyBaseCents` is the package price for the included occupancy. `extraAdultCents` / `extraChildCents` add the extra guest's accommodation and board. Optional `boardAdultCents` / `boardChildCents` are additional charges for every adult/child per night; leave them zero when the package already includes all meals. The existing age threshold determines adult/child pricing. The price is calculated night by night and frozen before delivery and acceptance.

Migration `0012_strict_board_basis` renames breakfast charge columns to board charges, converts breakfast rates to BB, and soft-archives room-only rates without inventing meal inclusions. Historical requests get a board only when their selected or consistent offer establishes it. Unresolved requests show “Board needed”; their active offers are revoked and scheduled deliveries cancelled. Existing offer snapshots remain unchanged. Run the normal server database migration before starting the updated server.

## English and Italian

The staff app supports English and Italian. Choose **English / Italiano** on the welcome or sign-in screen, or under **Settings → App language**. The app detects the browser/device language on first use and saves the choice locally. Signed-in users also save it to their account; staff email/push notifications use that preference. App language does not change the hotel's currency, timezone or a guest's saved language.

The shared `@hotel/i18n` package contains the Italian message catalog, English source keys, normalization, interpolation and plural handling. UI labels and dates/prices are translated when rendered, so existing requests update immediately after switching languages. Property names, reservation numbers, internal codes and authored guest/hotel content remain stable.

Guest offers and email/WhatsApp messages use the guest language saved with the offer. Public offer pages have an English/Italian selector; choosing a display language does not modify the accepted offer. The website widget supports `data-lang="en"` or `data-lang="it"`; absent that attribute it uses the website's supported HTML language for the widget UI. Existing `data-language` and guest-language field mappings continue to work, and the default guest communication language remains Italian.

Under **Settings → Rooms & rates**, add a room or open a room and choose **Edit**. Expand **Room name translations** below **Name** to add, change or remove guest-facing names. Save the room once for all languages. A blank translation falls back to the Italian name, then to the main room name.

Under **Settings → Message templates**, expand a template to preview the email subject and body or the WhatsApp message. Template titles use the staff app language and match across channels. Use **Guest message language** to preview guest-facing copy in another language. Guest emails use the hotel's saved variant for the guest's language when available and otherwise use the built-in copy for that language.

In **Public offers**, choose the guest page, language, and any applicable payment and booking status. The previews use sample stay details with the hotel’s current branding and contact information.

Expand **History** on an offer to see its recorded email and WhatsApp sends across revisions. **View template** opens the corresponding preview in Settings.

Apply migration `0015_app_languages` before starting the updated server:

```bash
npm run db:migrate --workspace @hotel/server
```

A new native build is required for the added Expo Localization module. The web app needs the normal export and deploy. Validation: `npm run check`, server build, web export, and English/Italian browser checks.
