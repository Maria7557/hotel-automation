# Deployment

One developer owns each release from commit through production verification. The
developer may open and merge their own pull request once CI passes, then deploy
from `main`. No second developer, human review, or separate approval is required.
This applies to application, infrastructure, workflow, and migration changes.

Use the [Ospio release workflow](deploy/TEAM_DEPLOY.md#4-run-and-verify-a-release)
and complete its automated checks, backup and migration validation, and live
verification.
