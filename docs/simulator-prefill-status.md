# Invoice preload completion state

## Reproduced defect

Reopening a supply resets its inputs before the new asynchronous invoice detail arrives.
The previous `Precargados` text was not cleared. Both a user and the authenticated
E2E could observe a success message with an empty P3 field. A deterministic test
that gates the detail response fails on the previous source and passes here.

## Correction

`simInvoiceStatus` exposes `data-state` and `aria-busy`, replacing previous success
when the invoice list or detail starts loading. The preload button is disabled
while that operation is pending. Empty results, read/validation errors and discarded
responses are explicit; only successfully applied validated details set `loaded`.
Each detail request has a sequence guard in addition to the existing session,
supply and edit-revision guards. Changing selections invalidates older reads.

## Coverage

Five additional native-browser cases cover stale success, pending list, empty/error
reads, edited fields with explicit retry, and invalid details. The real local Auth/API/
PostgreSQL E2E retains every previous numeric assertion and adds a gated real detail
request. The existing assertion of 300 synthetic kWh remains unchanged. No sleeps,
weakened assertions, snapshots, baselines, migrations or production data are used.

The private historical amounts, contract FEE and invoices remain read-only. This
change does not introduce new tariffs or alter the commercial calculation engine.
