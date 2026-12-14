# SIPS WOLF and client offer documents

## Scope

The WOLF summary is a supplementary annual source, not a set of new invoices.
The screenshot stays in browser memory. OCR is opt-in and local; only public
engine/language assets are fetched from jsDelivr and tessdata.projectnaptha.com.
No screenshot, extracted text, identifiers, or customer data are sent there.
Plain-text parsing and manual entry remain available without OCR. Captures over
8 MB / 16 megapixels are rejected. The OCR worker is terminated on completion,
cancellation or timeout. Changing session cancels pending interpretation.

The supported summary has `Consumo (kWh)`, P1-P6, Total and the WOLF reading-table
boundary. The paginated `Lecturas de activa` rows are not annualized or added.
The maximum BIE power is not used as contracted power. CUPS variants with an
optional suffix match through the canonical first 20 characters. Different
supplies and access tariffs are rejected before applying anything.

The user reviews values, reconciles the total and explicitly confirms annual
scope. Coverage dates remain unknown unless both dates are supplied and cover
365/366 days inclusively. The last reading date never becomes the annual start
or end automatically. `annual_scope_confirmed_dates_unknown` is distinct from
historically accredited consumption. No missing period becomes a real zero.

`Usar como complemento anual` preserves the invoice quantities/costs and keeps
SIPS alongside them. `Simular con este consumo anual` explicitly switches the
working proposal to its annual quantities without replacing the original
reference invoice. Two disagreeing annual breakdowns are not silently mixed.
Both sources are kept separately in the in-memory simulation; its existing
explicit draft/save functions retain structured provenance, not image bytes.

## Two different public documents

- **Price-only offer:** final offered energy EUR/kWh and power EUR/kW/day by
  period, optional customer/supply identity, issue date, optional validity,
  scope and commercial-review status. Requires neither consumption nor invoice.
- **Comparison:** same offered prices, annual savings and savings over the last
  individually reviewed invoice. Annual costs use the annual period breakdown
  and effective current prices derived from that invoice. This is a projection
  at those prices, not a claim about historical annual payments. The invoice
  calculation uses its actual consumption, amounts and billed days; it is NOT
  annual savings divided by twelve. A 61-day invoice remains a 61-day comparison.

Annual and invoice savings use the same portable simulator engine as the
screen. The last invoice is captured on reviewed PDF application and protected
history prefill, separately from later edits to simulation inputs. Among a
reviewed batch, the newest supplied invoice is the reference; this is not a
claim that an unprovided invoice does not exist. Gaps or missing effective
current rates block the savings document, not the price-only document. Negative
savings stay negative and are described as a surcharge. The modeled scope is
power plus energy, before taxes, meter rental, services, excesses and reactive
energy, consistent with the existing simulator.

`simulator-client-report.js` is the allowlisted public-model boundary. It never
returns base prices, FEE, commissions, relationship classification, catalog
internals or raw SIPS text. `simulator-client-pdf.js` renders only this public
model, not the private simulator DOM, and reuses the existing jsPDF provider.
Both exports require explicit final review. Changes in inputs/session while
preparing a PDF cancel the download. The client never receives the internal
commercial draft JSON through these buttons.

## Verification

Pure-model tests cover identity, units, coverage, missing versus zero, totals,
unknown formats, annual versus invoice formulas, surcharge preservation, no
mutations, and public-field filtering. Browser scenarios exercise supplementation,
explicit annual replacement, both exports, missing evidence, late async results,
session roles, review invalidation, print privacy, and seven viewport widths.
A separate CI smoke uses actual Tesseract.js and actual jsPDF with synthetic
content; public runtime assets are intercepted from installed files, so no image
upload occurs. The existing real local Auth/API/PostgreSQL test verifies SIPS
supplementation without invoice or history writes.

No production migrations, permissions, invoice parsers, real catalog values,
or production-data writes are included. No original customer screenshot is a
public test fixture. This feature does not automate WOLF login or contracting.
