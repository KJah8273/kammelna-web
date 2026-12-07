# Browser table release review — 7 December 2026

## Published release evidence

[Commit 791643e](https://github.com/KJah8273/kammelna-web/commit/791643e5f33ee63237352c958b0b01995fd53c75)
passed [workflow run 47879624939](https://github.com/KJah8273/kammelna-web/actions/runs/47879624939)
and deployed to GitHub Pages. The workflow retains its reports and screenshots
as downloadable artifacts.

- Package integrity: 29 checks passed. Original compiled Unity inputs and output
  remain unchanged; browser shell assets have separate release provenance.
- Free interface: all 9 steps passed. A complete local match played 10 rounds,
  with 80 real card selections and 80 confirmations. The final score was
  109–175, exercising the loss presentation.
- Responsive input: 390×844, 844×390, 768×1024, 1024×768 and 1440×900 passed
  card hit-region, selection, cancellation, settings, rotation and result checks.
- Native online: all 7 steps passed using two compiled Unity clients and four
  isolated guest identities. Real card input completed an agreed server trick.
- Default browser online: all 6 steps passed using four guests in a private room,
  a Sun bid and five actual card selections. Remote state updates preserved an
  open settings screen. All four guests left the temporary room in each suite.
- This online run encountered no temporary authentication errors. Separate unit
  checks exercise bounded retries, retained identity, and non-retryable errors.

## Direct review in the user's Brave browser

The deployed page loaded `table.css` and `table.js` version `20261207.7`.
A saved practice game resumed successfully. The review covered a 1024×768
landscape tablet layout, a 390×844 phone layout, and a 768×1024 tablet portrait
layout. Opening settings and changing the viewport preserved the hand.

Eight actual card clicks completed a Sun round. The result showed 0–26 after a
failed buyer contract; selecting the next deal advanced to round 2. Temporary
viewport overrides were reset, and the live game was left available in Brave.

The review caught pale heading text on the ordinary round-summary panel. The
following version `20261207.8` changes that heading to dark brown and limits
the angled white loss title to finished matches. Gameplay, services and native
artifacts are unchanged by this contrast correction.

## Publication reliability

The contrast-only release passed its game checks twice in run 47882226503, but
Pages publication exposed two artifact-discovery failures. The first attempt
queried the artifact list before the new upload appeared. Retrying that job
created a second artifact with the same default name, so deployment rejected
the ambiguous pair.

The workflow now gives each run attempt its own Pages artifact name and uses
that same name for upload and deployment. A bounded authenticated read waits for
exactly the newly uploaded artifact ID to be listed before deployment starts.
The check rejects duplicates, the wrong ID, expired files and empty packages;
it does not remove previous evidence or relax any game verification gate.

## Scope

These checks establish the specific browser flows above. They do not establish
physical iPhone/iPad or Safari behavior, complete online-match completion,
original account compatibility, or complete original-game rule/service parity.
The complete-match screenshot evidence covers a loss; the original gold victory
assets are recovered with source hashes in `original-result-art-provenance.json`.
