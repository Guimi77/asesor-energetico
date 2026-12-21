# Repair of eleven obsolete regression failures

This change is independent of the simulator's asynchronous preload fix. It changes
only tests and CI, not production behavior, expected invoice snapshots, parsers,
permissions, commercial formulas or original brand images. The user requested the
identified failures be resolved after the audit explained their causes.

## Replacements and preserved contracts

1. Client portal: replace a deleted-comment assertion with execution of the actual
   access controller. Preserve the existing history node, hide internal views and
   dispatch the session event once per transition. Backend RLS remains covered by
   the separate existing authenticated/SQL tests; a DOM test is not a substitute.
2. Assignment/removal: exercise the actual admin event handlers and approval
   controller. Assert target user/client and request identity, active-client lookup,
   exact deletion scope, and denial of administration reads for other roles. Direct
   insertion is no longer the approved path after the transactional approval fix.
3. Signup: inspect the visible confirmation panel and its handler, plus the separate
   confirmation page. The message still explains review, assignment and notification.
4. Economic summary: execute the actual function. Preserve reconciliation at 170,
   discounts, separated export columns, negative credits, explicit zero and missing
   accounted values; display/export cannot mutate the source object.
5. FENIE fallback: optional read-only options are supported without requiring the
   old function signature. Execute actual routing with/without OCR, known formats,
   failed critical validation and a successful validated fallback. Existing checks
   for lazy loading, history reuse and crosscheck gate remain.
6-9. Human explanations: use stable semantic section identifiers instead of old
   headings. Preserve amounts, source invoices, confidence, 40.1 percent change,
   exact daily values, three reference versus two recent periods and no savings
   promise. Assert costs precede study signals and eight anomalies are ranked as
   five visible plus three closed, not merely that a caption exists.
10. Audit cache: compare the URL token with the actual Git blob hash rather than a
    stale literal. A changed source with the old token is explicitly rejected.
11. Logo integrity/governance: move the two unchanged raw JPEG SHA-1 values into a
    typed asset manifest. Preserve exact original bytes, algorithm and asset names.
    No Git revision pins are added to executable tests. The baseline-governance
    scanner and all central baseline manifests remain unchanged.

## Validation

On the main source: 915 tests, 915 pass, zero failures or skips. On the combined
simulator/preload source: 942 tests, 942 pass, zero failures or skips. The previous
full main suite had 912 tests and eleven failures. Three additional behavioral
cases are added; no original test file is deleted or skipped.

Ten isolated semantic mutations were each detected: overwritten history, non-admin
administration reads, swapped approval targets, missing subtotal coerced to zero,
read-only OCR enabled, reordered cost/study sections, six visible notices, wrong
consumption percentage, stale audit cache and altered logo bytes. Mutations were
performed only in a disposable local copy and never committed.

The new read-only CI workflow runs every `tests/*.test.cjs` on pull requests and
main. It neither writes repository files nor alters reference data. Authenticated
browser/database regressions continue in the existing dedicated workflows.
