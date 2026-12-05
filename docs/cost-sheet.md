# Admin Cost Sheet

`cost-sheet.html` is available from the Cost Sheet link in the rate admin header. It reuses the existing `vrcl-admin-auth` login and requires an active admin profile.

The page reads active Rajkot products and their saved packing rates. It never writes to `rates`, product settings or the existing formula-state key. Wholesale sources are selected explicitly by product ID; missing rates show a dash, and conflicting jar/bucket quotes are rejected rather than averaged. Live subscriptions and a 15-second foreground refresh update costing without discarding unsaved outlet inputs.

The workbook-specific template and private amounts belong in the existing admin-only `admin_state` row with key `maruti_cost_sheet_v1`, not in this public repository. Before initialization, verify this table's RLS restricts reads and writes to active admins/current sessions. Import the prepared private JSON backup through the page, select the correct Rajkot source for each oil, and save. Do not initialize this row by overwriting any existing key. The page uses an insert for first save and a timestamp-guarded update for subsequent saves.

Yellow Maruti inputs, literal discount/margin/special-discount cells, and freight settings are editable. Formula cells are read only. Exact rational decimal arithmetic retains intermediate half-paise; `ROUND` runs only where present in the workbook, and displayed currency uses two decimals. The template preserves the original Mustard old-tin derivation and the original zero Corn freight. Corn's wholesale cells are linked to the selected Rajkot product instead of keeping the workbook's historical manually entered prices.

Use **Save Cost Sheet** to persist edits across devices. **Export backup** preserves this sheet's private template and inputs; **Import backup** loads a draft that requires an explicit save. Existing full-site backups select the original formula-state key only, so retain the Cost Sheet export separately. A concurrent admin change blocks saving until the draft is exported if needed and the saved sheet is reloaded.

Validation uses synthetic fixtures in `tests/cost-sheet*.test.cjs`; workbook values are deliberately excluded. Run with Node 24 or later:

```sh
node --test tests/cost-sheet*.test.cjs
```

The original workbook's 47 packing rows and 478 numeric/formula cells were separately reconciled against its cached values before deployment. This read-only reconciliation and source data remain outside the public repository.
