Run the checks from the project root:

```powershell
node --preserve-symlinks --preserve-symlinks-main --test tests/demo-data.test.js tests/demo-integration.test.js tests/ui.test.js tests/confidential-config.test.js
```

Development checks require Node 20 or later and Python 3 on PATH. The deployed
application needs neither: open `index.html` or serve the existing static files.
Python's standard XML parser and Node's decompressor provide test-only adapters
for the browser XML/ZIP APIs. No extra packages are required.

The suite checks 800 reproducible scenarios (200 seeds at four times of day),
2,400 refreshes, financial relationships, resource allocation, CSV/XLSX readback,
all seven page generators, data isolation, controls and operational workflows.
The application integration checks use a small DOM/Plotly substitute; they are
not a visual or cross-browser acceptance test. Tests use only fictional inputs
and in-memory browser storage, never the user's actual saved records.

Demo mode starts with 180 containers and 12 truck deliveries in one shared
scenario. Refresh defaults to one second, with 5/10/30-second alternatives.
Automatic replacement pauses during planning, dialogs, editing, selections,
pointer interaction and recent activity. User-touched demo jobs stay protected.
Manual regeneration resets demo edits and plans; operational storage is retained.

`data/demo_shipments.csv` is a valid fictional import fixture dated 23 December
2026. It is not the startup data source; startup generates a scenario relative
to the current Malaysia date. No carrier contract or real invoice is represented.


Bundled configuration is fictional. The 19 DEMO brand labels and three DEMO carrier profiles do not identify actual companies. MYR tier schedules and rates are invented demonstration values, not carrier contracts or verified industry benchmarks.

Staffing, pallet handling, mandatory priority, capacity, duration, resource sharing and alert defaults are unverified demonstration assumptions. Their existing numeric defaults and calculation methods are retained for workflow continuity, not represented as actual company operating standards.

No automatic migration of existing operational brand or tariff identifiers is performed. Existing records are retained. Review unfamiliar legacy identifiers and explicitly reconfigure records before relying on the fictional profiles. Unsupported profiles remain unavailable rather than being treated as zero charges.
