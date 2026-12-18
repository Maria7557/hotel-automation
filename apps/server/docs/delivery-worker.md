# Delivery worker

The worker claims due, scheduled offer deliveries and guest confirmation emails in PostgreSQL with `FOR UPDATE SKIP LOCKED`. It changes each claimed row to `processing` before contacting the provider.

A new enquiry with a guest email address queues one fallback acknowledgment in the same transaction. The worker cancels it if a proposal was sent on email or WhatsApp or if a provider outcome is unknown. The acknowledgment waits for pending proposal deliveries and goes out if proposal delivery was skipped, failed or cancelled. It uses the requested stay and the hotel’s current profile, including its logo and contact details.

## Outcomes

- A provider HTTP success becomes `provider_accepted` and stores the provider message ID.
- A permanent provider error, including ordinary 4xx responses, becomes `failed`.
- A 429, 5xx response, or explicit timeout returns to `scheduled` with exponential backoff. The retry limit defaults to five provider attempts.
- A missing or disconnected channel returns to `scheduled` after five minutes without consuming a provider attempt.
- A network failure without any HTTP response is ambiguous: the provider may have accepted the message. It becomes `unknown` and is not retried automatically.
- A process crash after claim leaves the row in `processing`. It is intentionally not reclaimed automatically because the crash may have happened after the provider accepted the request. Manual reconciliation is safer than a duplicate guest message.

The loop runs in the API process only when `DELIVERY_WORKER_ENABLED=true`. Shutdown stops new polling and waits for the current batch to finish.

## Mail account selection

Queued offers and confirmations use the Google/Microsoft/SMTP dispatcher. Successful OAuth or SMTP setup activates that provider and disconnects the other mail providers for the same hotel in one transaction. Starting a new authorization does not disconnect a different working provider before authorization succeeds.

If older data has more than one connected mail provider, queued emails wait without consuming attempts and the connection status reports `MAIL_CONNECTION_AMBIGUOUS`. Reconnect the intended provider to resolve this. There is no automatic fallback to a disconnected or different account when sending fails.

Provider sends acquire a hotel-scoped PostgreSQL advisory lock, reread the selected account, and check its generation before using credentials. Successful account setup assigns a new generation. OAuth attempts retain an attempt ID after state consumption; callbacks recheck it before any connection-test email and activation. Switching, disconnecting, and beginning another OAuth attempt participate in the same lock. A request already being sent finishes before a normal switch; a waiting old snapshot never silently uses the replacement account.

Each held lock uses a dedicated PostgreSQL connection with durable autocommit credential writes. Rotated tokens are saved before the send, even if the send subsequently fails. Operations for the same hotel are serialized, while other hotels can proceed. The dedicated connection is permanently closed when the lock is lost; scoped writes reject, HTTP calls receive cancellation, and SMTP checks cancellation after DNS and closes its transport. Already accepted provider results remain accepted even if secondary status/connection cleanup fails. An interrupted in-flight send can have an unknown result and must not be retried automatically.

Deployment requires **direct PostgreSQL or session pooling**, not transaction pooling. Up to five dedicated mail connections can be active per standard ten-connection application DB instance. They are separate from the main pool and close after each operation. Connection parameters come from the existing database factory; no new credentials or environment variables are required.

Microsoft stored credentials use camelCase; parsing also accepts the existing snake_case token-response format. Missing Microsoft platform configuration waits without spending an attempt, like Google. No OAuth scopes were expanded.

Run repository integration tests against a dedicated disposable PostgreSQL database with `MAIL_TEST_DATABASE_URL` and `npm test --workspace @hotel/server -- --run test/mail-repository.integration.test.ts`. Tests apply migrations and create/delete only their synthetic hotels/users. Two tests terminate the dedicated mail-lock backend to simulate connection loss, so **never use a shared or production database**. The suite covers distinct sessions, account isolation, simultaneous activation/refresh, connection loss, stale snapshots/callbacks, and pool saturation. The database test role must be allowed to terminate its own test sessions.

Remaining boundary: OAuth `senderEmail` still comes from the entered address rather than verified provider identity. This change does not prove real mailbox identity, OAuth consent, provider publication, or live deliverability. A connection-test email or guest send already handed to an external provider cannot be recalled by disconnecting.

## Deposit payment links

The worker sends a payment reminder only after the guest accepts the proposal tied to the deposit, while the payment link is valid and the guest still needs to choose a payment method.

Staff can enable payment once the guest accepts an offer with a positive deposit. The email and WhatsApp message reuse the original offer URL. The accepted offer shows a control that expands the payment methods. Previously sent standalone payment URLs redirect to the offer when its original URL is available. Each usable guest contact gets a delivery job with the same private URL and quoted deposit. The task closes once both available providers accept their messages or a PayPal deposit is confirmed. A definite failure can be retried from the request. An ambiguous delivery uses the worker’s existing reconciliation behavior.

Staff can also select **Attach payment** while creating an offer. The original guest link shows payment methods immediately. Choosing a payment method starts payment for that option without recording proposal acceptance or confirming the booking. Options without attached payment still use **Accept proposal**. Ospio checks the availability calendar for every night of an automatic offer. Each option must fit the guest party and have a rate covering the entire stay. When the requested dates are sold out, Ospio sends a message with the closest qualifying stay before and after the request when available. Both choices share one proposal link, and the guest can accept one. When there are no qualifying alternatives, the message reports that the requested dates are sold out. With **Settings → Payment & availability → Send offers with payment automatically** on, Ospio attaches payment when a deposit is due.

Bank transfer and Nexi selections record the requested method and queue a hotel email. The email goes to the hotel profile address or the staff account that queued the link. Registered organization devices also receive a push notification. The first bank transfer selection also queues a confirmation email for the guest with the accepted offer and payment methods links.

For **Simple checkout**, open **Settings → Payment & availability → PayPal** and save the primary business email of the hotel’s PayPal account. Guests post the quoted deposit and currency to PayPal and return to the same proposal. The proposal shows a pending payment until PayPal sends a verified Instant Payment Notification (IPN) matching the reservation, recipient, amount and currency. Check the recipient address against the hotel’s PayPal account before saving. PayPal accounts that have disabled IPN must enable it to receive automatic confirmations.

For **Business integration**, copy the webhook URL shown there into the hotel’s PayPal REST app, subscribe to `CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.COMPLETED`, then enter the app credentials, merchant ID and webhook ID. Ospio checks the credentials and webhook before saving and verifies order and capture status directly with PayPal. To rotate credentials for a connected hotel, keep the same PayPal REST app and merchant. Changes to the active integration or email apply to new checkouts. Checkouts already started can still complete through their original integration.

Existing installations can also use the server-only `PAYPAL_CONNECTIONS` JSON map. Use the Ospio hotel ID as the key. Each entry has `environment` (`sandbox` or `live`), `clientId`, `clientSecret`, `merchantId` and `webhookId` from the hotel’s PayPal REST app. Register `<PUBLIC_BASE_URL>/v1/public/paypal/<hotelId>/webhook` in that same app for `CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.COMPLETED`. The service verifies the webhook and checks the order, recipient, amount and currency before recording the deposit. Booking finalisation remains a separate staff action.

Optional payment copy lives under `translations.<language>.paymentLink` in message settings. It accepts `emailSubjectTemplate`, `emailBodyTemplate` and `whatsappBodyTemplate`. The supported variables are `guest_name`, `hotel_name`, `stay`, `check_in`, `check_out`, `deposit`, `payment_link_expires_at` and `payment_url`. Guest messages omit the legacy `reservation_number` variable.
