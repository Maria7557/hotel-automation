# Deployment

One developer owns each release from commit through production verification. The
developer may open and merge their own pull request once CI passes, then deploy
from `main`. No second developer, human review, or separate approval is required.
This applies to application, infrastructure, workflow, and migration changes.

Use the [Ospio release workflow](deploy/TEAM_DEPLOY.md#4-run-and-verify-a-release)
and complete its automated checks, backup and migration validation, and live
verification.

# Shared hotel contact footer

Every hotel email and every guest-facing proposal workflow page must end with
the same hotel contact footer. This includes automatic emails, editable template
sends and previews, manually shared email drafts, mail connection tests, and
the open, accepted, expired, revoked, test and payment proposal pages. Use the
current hotel profile so one profile edit updates all future renders.

- Organization name (`name`)
- Mailing address (`address`), with `city` and `countryCode` as the fallback
- Telephone number (`phone`)
- Website (`website`)
- Contact email address (`email`)
- WhatsApp, using the profile phone in international format (`+` or `00`)

Render the HTML and plain-text versions with
`packages/templates/src/hotel-email-footer.ts`. Make all footer wording and
layout changes there. Use clear icons alongside the HTML contact details.
On guest pages, link the website, email and dialable number, and show Call and
WhatsApp buttons when their numbers support those actions. In emails, previews
and drafts, show contact details as text and label the shared phone and WhatsApp
number together.

# Guest page header

Every public guest page with a hotel contact footer must use the shared header
in `packages/templates/src/guest-page-header.ts`. Show the hotel name and
configured logo at the top and link both to the website from the current hotel
profile. Keep language choices behind the small globe control in the top-right
corner and preserve the guest's place in the workflow when changing language.

# Guest email language

Render guest email subjects, body copy, labels, and footers in the guest
language recorded on the request. Match regional language codes to their
supported base language. Use the same language for automatic email and
manually shared drafts.

Use the hotel's template for that language when configured, then the built-in
template for that same language. Cover every language listed in
`packages/contracts/src/languages.ts`. Use the default guest language for legacy
requests with a missing or unsupported language. Preserve guest messages and
hotel-authored names and notes as supplied.

# Guest meal-plan labels

Show meal plans by name in all guest emails, email drafts and previews, and
public guest pages and forms. Use the shared guest meal-plan formatter in
`packages/templates/src/board.ts` for display, including email template variables.
In English, use Bed & Breakfast for `BB`, Half Board for `HB`, and All Inclusive
for `FB`. Use the corresponding translations in other guest languages. Keep
the codes for staff workflows, pricing, storage, and form submissions.

# Guest payment consent

Require explicit guest acceptance of the cancellation policy saved with the
proposal before enabling any payment method or displaying bank transfer
instructions. Treat legacy guest terms saved with the proposal as the policy
when applicable. If the proposal has no policy, keep payment unavailable.
Check consent on the server for every payment method and keep bank details
out of unapproved page responses, including previews. Email and message links
may take guests to the proposal to review the policy and continue.

# Email action buttons

Use up to three buttons for the main actions the recipient needs. Use a single
button when the email has one purpose. Informational emails can have zero
buttons. Keep other contact details and URLs as display text, including in
previews and drafts. Place every email action button directly after the heading
and short introduction, before summaries, prices, tables, and other details. Use the
action slot in `packages/templates/src/guest-email-layout.ts` for HTML emails.
Keep the same order for action links in plain-text previews and drafts. Saved
templates use the first line of copy as the introduction, with additional copy
in the details. The shared layout controls button placement.

# WhatsApp proposal messages

For every hotel, keep WhatsApp stay proposals, alternative offers, and offer
review reminders to a greeting, a short localized introduction, the proposal
link, and the hotel name. Apply this to automatic sends, manual drafts,
and all previews using the shared proposal message format in
`packages/templates/src/messages.ts`. Put dates, rooms, meal plans, occupancy,
prices, deposits, balances, notes, and other offer details on the linked
proposal page. Use the built-in proposal message so saved legacy templates
cannot reintroduce offer details.
