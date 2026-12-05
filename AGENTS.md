# Deployment

One developer owns each release from commit through production verification. The
developer may open and merge their own pull request once CI passes, then deploy
from `main`. No second developer, human review, or separate approval is required.
This applies to application, infrastructure, workflow, and migration changes.

Use the [Ospio release workflow](deploy/TEAM_DEPLOY.md#4-run-and-verify-a-release)
and complete its automated checks, backup and migration validation, and live
verification.

# Organization email footer

Every email sent on behalf of a hotel must end with the shared hotel profile
footer. Apply it to automatic emails, editable templates, manually shared
email drafts, and mail connection tests. Use the current sender's hotel
profile and include these contact fields when configured.

- Organization name (`name`)
- Mailing address (`address`), with `city` and `countryCode` as the fallback
- Telephone number (`phone`)
- Website (`website`)
- Contact email address (`email`)

Use the shared HTML and plain-text footer renderer in
`packages/templates/src/hotel-email-footer.ts`.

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
