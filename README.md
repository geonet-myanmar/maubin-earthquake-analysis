# GSM-MCSN analysis: M4.7 Maubin–Twante earthquake, 19 Dec 2026 10:30 MMT

An analysis and dashboard of the GSM-MCSN instrumental release (the eight `GSM_MCSN_2026-12-19_*.csv` tables), combined with MIMU GIS layers and other open data.

**Live dashboard:** https://geonet-myanmar.github.io/maubin-earthquake-analysis/

Locally, **open `dashboard/index.html` in a browser.** It works directly from `file://`, because the data is inlined in `data.js`. It needs internet access only for Leaflet and the basemap tiles.

## What the analysis does
| Theme | Method | Main result |
|---|---|---|
| Source | Agency comparison; weighted Pg travel-time grid search; Wadati diagram; ML statistics | 4 solutions within 24 km; Pg Vp 5.97 km/s, t0 10:30:36.3; Vp/Vs 1.75 ± 0.04; ML 4.79 ± 0.07; depth unresolved |
| Ground motion | BSSA14/CY14 median curves (from the reference repo) interpolated in R and Vs30; random-effects event term on 8 free-field stations; Worden (2012) MMI | PGV ≈ 0.49× and PGA ≈ 0.27× of the M4.6 median (event terms −0.71 and −1.29). Free-field Yangon reached MMI II–III |
| Buildings and site | 5% PSA spectral ratios (16th floor ÷ ground floor of the same high-rise; buildings ÷ Yangon free-field mean); H/V of PSA | 16-storey building T0 = 1.18 s (×10); mid-rise records about 0.75 s; low-rise about 0.36 s; site period about 0.7–1.4 s |
| Felt reports | Felt rates by floor with Wilson CIs; Fisher exact and Mann-Whitney tests; MIMU township join | Floor 4 and up: 85% felt vs 27% on G–3rd (p = 0.007), consistent with 2.7–3.7× building amplification |
| Exposure | Calibrated PGV → MMI on a 30″ grid × WorldPop 2020; MIMU adm3 zonal statistics; MIMU health facilities, schools, bridges and towns; 3 epicentre scenarios | About 7.0 M people in the MMI ≥ III zone (about 2.4 M expected felt), 0.31 M at MMI IV, no MMI V |
| Context | USGS ComCat M ≥ 3.5 since 1900; GEM active faults | Sagaing fault 95 km E; recurring delta cluster (4 Mar 2025 M5.1 is about 4 km from today's USGS epicentre) |

## Layout
```
GSM_MCSN_2026-12-19_*.csv     input release (unchanged)
scripts/01_fetch_data.py      MIMU GeoNode WFS + USGS ComCat + GEM faults -> data/raw/
scripts/02_analysis.py        all analysis -> data/processed/*.csv|json, dashboard/data.js
data/ref/                     re-used from github.com/geonet-myanmar/maubin-earthquake-dashboard (data/processed):
                              grid30.npz (WorldPop 2020 + SRTM-slope Vs30), gm_curves.json, gm_summary.json (OpenQuake BSSA14/CY14)
data/processed/               ground_motion_analysis.csv, building_periods.csv, townships_exposure.csv, summary.json, run_log.txt
dashboard/                    index.html, style.css, app.js, data.js
```

## Reproduce
```
python scripts/01_fetch_data.py     # needs internet; caches in data/raw/
python scripts/02_analysis.py       # needs numpy, pandas, geopandas, shapely, scipy, matplotlib, pillow
```

## Deployment
GitHub Pages serves the `main` branch root. `index.html` redirects to `dashboard/`, and `.nojekyll` turns off Jekyll processing.
After rerunning `02_analysis.py`, commit `dashboard/data.js` and push to update the site.
`data/raw/` (about 24 MB) is gitignored; `01_fetch_data.py` regenerates it.

## Caveats
- Station coordinates are approximate and used only for mapping and Vs30 sampling. Distances are the GSM-MCSN published values.
- Slope-proxy Vs30 misses the deep soft-sediment resonance of the delta.
- The GMPE-equivalent magnitude is a calibration quantity, not a magnitude.
- The felt sample is small and self-selected.
- This is not an official DMH product.
