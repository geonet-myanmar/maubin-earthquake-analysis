"""02 - Analysis of the GSM-MCSN 19 Dec 2026 earthquake release + MIMU GIS + open data -> dashboard/data.js

Inputs
  ./GSM_MCSN_2026-12-19_*.csv                      (this repo: GSM-MCSN instrumental + felt release)
  data/raw/mimu/*.geojson, data/raw/open/*         (01_fetch_data.py)
  data/ref/{grid30.npz,gm_curves.json,gm_summary.json}
      re-used from github.com/geonet-myanmar/maubin-earthquake-dashboard (data/processed):
      WorldPop-2020 population + SRTM-slope Vs30 on a 30" grid, BSSA14/CY14 M4.6 median curves.

Outputs
  data/processed/*.csv   tidy result tables
  dashboard/data.js      window.DASH = {...} (inline JS so index.html also works from file://)
"""
import base64, io, json, math, os, sys
import numpy as np
import pandas as pd
import geopandas as gpd
from shapely.geometry import box, Point, mapping
from shapely.ops import unary_union
from scipy.stats import fisher_exact, mannwhitneyu, norm, linregress
from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, REF = os.path.join(ROOT, "data", "raw"), os.path.join(ROOT, "data", "ref")
PROC, DASH = os.path.join(ROOT, "data", "processed"), os.path.join(ROOT, "dashboard")
os.makedirs(PROC, exist_ok=True); os.makedirs(DASH, exist_ok=True)
CSV = lambda n: pd.read_csv(os.path.join(ROOT, f"GSM_MCSN_2026-12-19_{n}.csv"), encoding="utf-8-sig")


def hav(lon1, lat1, lon2, lat2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(np.asarray(lon2) - lon1) / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.sqrt(a))


def r(x, n=2):
    if x is None:
        return None
    try:
        if isinstance(x, (float, np.floating)) and not np.isfinite(x):
            return None
    except TypeError:
        return x
    if isinstance(x, (np.integer,)):
        return int(x)
    return round(float(x), n) if isinstance(x, (float, np.floating)) else x


def recs(df, nd=3):
    return [{k: r(v, nd) if isinstance(v, (float, np.floating, np.integer)) else (None if v is None or (isinstance(v, float) and math.isnan(v)) else v)
             for k, v in row.items()} for row in df.to_dict("records")]


# Worden et al. (2012) GMICE (no M/R terms). PGV cm/s, PGA cm/s2
def w12(y, imt):
    c = {"PGA": (1.78, 1.55, -1.60, 3.70, 1.57), "PGV": (3.78, 1.47, 2.89, 3.16, 0.53)}[imt]
    ly = np.log10(np.maximum(np.asarray(y, float), 1e-6))
    return np.clip(np.where(ly <= c[4], c[0] + c[1] * ly, c[2] + c[3] * ly), 1.0, 10.0)


MG2CMS2 = 0.980665  # 1 mg in cm/s2
out = {}

# ============================================================ 1. SOURCE
ep = CSV("1_Epicentres")
ep["depth_note"] = ep.depth_km.astype(str)
dmh = ep[ep.source == "DMH"].iloc[0]
EPI = {s: (float(row.longitude_E), float(row.latitude_N)) for s, row in ep.set_index("source").iterrows()}
ep["offset_from_DMH_km_calc"] = [hav(EPI["DMH"][0], EPI["DMH"][1], x, y) for x, y in zip(ep.longitude_E, ep.latitude_N)]
cen = np.array(list(EPI.values())).mean(0)
ep["offset_from_centroid_km"] = [hav(cen[0], cen[1], x, y) for x, y in zip(ep.longitude_E, ep.latitude_N)]
out["epicentres"] = recs(ep[["source", "status", "origin_time_MMT", "magnitude", "mag_type", "latitude_N", "longitude_E",
                             "depth_note", "distance_from_DMH_km", "offset_from_DMH_km_calc", "note"]])
pair_d = [hav(*EPI[a], *EPI[b]) for i, a in enumerate(EPI) for b in list(EPI)[i + 1:]]
out["source_summary"] = {"max_pair_offset_km": r(max(pair_d), 1), "centroid": [r(cen[0], 3), r(cen[1], 3)],
                         "mag_mean": r(ep.magnitude.mean(), 2), "mag_range": [float(ep.magnitude.min()), float(ep.magnitude.max())]}

# ---- phases: Wadati diagram + travel-time fit
ph = CSV("5_Phase_Arrivals")
P = ph[ph.phase == "P"].set_index("station_place")
S = ph[ph.phase == "S"].set_index("station_place")
both = P.join(S[["seconds_after_10_30_00_MMT", "assumed_uncertainty_s"]], rsuffix="_S", how="inner")
tp, ts_ = both.seconds_after_10_30_00_MMT.values, both.seconds_after_10_30_00_MMT_S.values
w = 1 / (both.assumed_uncertainty_s_S.values ** 2 + both.assumed_uncertainty_s.values ** 2)
A = np.vstack([tp, np.ones_like(tp)]).T
coef, *_ = np.linalg.lstsq(A * np.sqrt(w)[:, None], (ts_ - tp) * np.sqrt(w), rcond=None)
slope, icpt = coef
cov = np.linalg.inv((A * w[:, None]).T @ A) * (np.sum(w * ((ts_ - tp) - A @ coef) ** 2) / (len(tp) - 2))
vpvs = 1 + slope
t0_wad = -icpt / slope
# delta-method SE of t0
g = np.array([icpt / slope ** 2, -1 / slope])
t0_se = float(np.sqrt(g @ cov @ g))
out["wadati"] = {"points": [{"station": s, "tp": r(a, 2), "sp": r(b - a, 2), "dist": int(d)} for s, a, b, d in
                            zip(both.index, tp, ts_, both.distance_from_trial_epicentre_km)],
                 "vpvs": r(vpvs, 3), "vpvs_se": r(np.sqrt(cov[0, 0]), 3), "t0": r(t0_wad, 2), "t0_se": r(t0_se, 2)}

# Pg: distances <= 120 km ; Pn: regional (335, 495 km)
Pp = P.reset_index()
pg = Pp[Pp.distance_from_trial_epicentre_km <= 120]
pn = Pp[Pp.distance_from_trial_epicentre_km > 120]
# grid search depth h, Vp for Pg with free t0 (weighted)
best = None
for h in np.arange(2, 20.5, 0.5):
    for vp in np.arange(5.0, 7.01, 0.01):
        rh = np.sqrt(pg.distance_from_trial_epicentre_km ** 2 + h ** 2)
        wt = 1 / pg.assumed_uncertainty_s ** 2
        t0 = np.sum(wt * (pg.seconds_after_10_30_00_MMT - rh / vp)) / wt.sum()
        chi = np.sum(wt * (pg.seconds_after_10_30_00_MMT - t0 - rh / vp) ** 2)
        if best is None or chi < best[0]:
            best = (chi, h, vp, t0)
chi_pg, h_pg, vp_pg, t0_pg = best
# depth trade-off curve: min chi2 per depth
dcurve = []
for h in np.arange(2, 20.5, 1):
    m = None
    for vp in np.arange(5.0, 7.01, 0.01):
        rh = np.sqrt(pg.distance_from_trial_epicentre_km ** 2 + h ** 2)
        wt = 1 / pg.assumed_uncertainty_s ** 2
        t0 = np.sum(wt * (pg.seconds_after_10_30_00_MMT - rh / vp)) / wt.sum()
        chi = np.sum(wt * (pg.seconds_after_10_30_00_MMT - t0 - rh / vp) ** 2)
        m = chi if m is None else min(m, chi)
    dcurve.append({"h": float(h), "dchi2": r(m - chi_pg, 2)})
lr_pn = linregress(pn.distance_from_trial_epicentre_km, pn.seconds_after_10_30_00_MMT)
vpn = 1 / lr_pn.slope
# S velocity from S picks (all distances, straight-line apparent)
Sp = S.reset_index()
lr_s = linregress(Sp.distance_from_trial_epicentre_km, Sp.seconds_after_10_30_00_MMT)
cross = (lr_pn.intercept - t0_pg) / (1 / vp_pg - lr_pn.slope)  # rough crossover (ignoring depth)
out["travel_time"] = {
    "P": recs(Pp[["station_place", "data_source", "distance_from_trial_epicentre_km", "seconds_after_10_30_00_MMT", "residual_s", "assumed_uncertainty_s"]]
              .rename(columns={"station_place": "station", "distance_from_trial_epicentre_km": "dist", "seconds_after_10_30_00_MMT": "t",
                               "residual_s": "res", "assumed_uncertainty_s": "unc"})),
    "S": recs(Sp[["station_place", "distance_from_trial_epicentre_km", "seconds_after_10_30_00_MMT", "residual_s", "assumed_uncertainty_s"]]
              .rename(columns={"station_place": "station", "distance_from_trial_epicentre_km": "dist", "seconds_after_10_30_00_MMT": "t",
                               "residual_s": "res", "assumed_uncertainty_s": "unc"})),
    "pg": {"vp": r(vp_pg, 2), "h": r(h_pg, 1), "t0": r(t0_pg, 2), "n": int(len(pg)), "chi2": r(chi_pg, 2)},
    "pn": {"v": r(vpn, 2), "intercept": r(lr_pn.intercept, 2), "n": int(len(pn))},
    "s_apparent": {"v": r(1 / lr_s.slope, 2), "intercept": r(lr_s.intercept, 2), "n": int(len(Sp))},
    "crossover_km": r(cross, 0), "depth_curve": dcurve,
    "rms_res_P": r(np.sqrt(np.mean(Pp.residual_s ** 2)), 2),
}

# ---- local magnitude
ml = CSV("6_Local_Magnitude")
u = ml[ml.used_in_mean == "yes"]; b = ml[ml.used_in_mean == "no"]
lr_ml = linregress(u.distance_from_trial_epicentre_km, u.ML)
out["ml"] = {"stations": recs(ml.rename(columns={"station_place": "station", "distance_from_trial_epicentre_km": "dist"})),
             "mean": r(u.ML.mean(), 2), "sd": r(u.ML.std(ddof=1), 2), "se": r(u.ML.std(ddof=1) / np.sqrt(len(u)), 2),
             "median": r(u.ML.median(), 2), "n": int(len(u)),
             "building_mean": r(b.ML.mean(), 2), "building_bias": r(b.ML.mean() - u.ML.mean(), 2), "n_building": int(len(b)),
             "all_mean": r(ml.ML.mean(), 2),
             "dist_slope_per_100km": r(lr_ml.slope * 100, 2), "dist_slope_p": r(lr_ml.pvalue, 3)}

# ============================================================ 2. STATIONS (coordinates for mapping)
# Approximate positions: Raspberry Shake public coordinates (rounded ~1 km) from the reference repo's stations.csv,
# MIMU towns (pplp1) for regional stations, MIMU township centroids otherwise. Distances in the analysis are the
# GSM-MCSN published distances, NOT recomputed from these.
towns = gpd.read_file(os.path.join(RAW, "mimu", "towns.geojson"))
adm3 = gpd.read_file(os.path.join(RAW, "mimu", "adm3.geojson"))
tcen = {t: (g.representative_point().x, g.representative_point().y) for t, g in zip(adm3.TS, adm3.geometry)}
town_xy = {t: (x, y) for t, x, y in zip(towns.Town, towns.Longitude, towns.Latitude)}
STXY = {
    "Twante": ((95.9304, 16.7027), "RS public coord (R5E6A)"),
    "Insein": ((96.0905, 16.9189), "RS public coord (RDEF5)"),
    "Hlaing": ((96.1280, 16.8468), "RS public coord (RCEEF)"),
    "Mayangone": ((96.1334, 16.8739), "RS public coord (R7183)"),
    "High-rise ground floor": ((96.1355, 16.8108), "RS public coord (RF99C building)"),
    "High-rise 16th floor": ((96.1355, 16.8108), "RS public coord (RF99C building)"),
    "Dagon-1": ((96.1459, 16.7928), "RS public coord (RDBC5)"),
    "Dagon-2": ((96.1490, 16.7960), "near Dagon RS coord (offset for display)"),
    "Botahtaung": (tcen["Botahtaung"], "MIMU township centroid"),
    "Mingaladon (RS3D)": ((96.1701, 16.9459), "RS public coord (R587B)"),
    "Mingaladon (CS01)": ((96.1650, 16.9500), "near Mingaladon (offset for display)"),
    "Kamaryut": ((96.1353, 16.8018), "RS public coord (R8939)"),
    "Sanchaung": ((96.1311, 16.8018), "RS public coord (RB2DA)"),
    "Mingalartaungnyunt": ((96.1816, 16.8018), "RS public coord (R9E61)"),
    "Payagyi": ((96.523, 17.453), "approximate town location"),
    "Nay Pyi Taw": (town_xy["Nay Pyi Taw"], "MIMU town"),
    "Pathein": (town_xy["Pathein"], "MIMU town"),
    "Bago": (town_xy["Bago"], "MIMU town"),
    "Nyaung-U": (town_xy["Nyaung-U"], "MIMU town"),
}

# ============================================================ 3. GROUND MOTION vs GMPE
gm = CSV("2_Ground_Motion")
gm["kind"] = np.where(gm.record_type == "ground", "ground", "building")
gm["lon"] = [STXY[s][0][0] for s in gm.station_place]
gm["lat"] = [STXY[s][0][1] for s in gm.station_place]
gm["coord_note"] = [STXY[s][1] for s in gm.station_place]
G = np.load(os.path.join(REF, "grid30.npz"))
glon, glat = G["lon"], G["lat"]; D = glon[1] - glon[0]


def sample(arr, x, y):
    i = np.clip(np.round((glat[0] - np.asarray(y, float)) / D).astype(int), 0, len(glat) - 1)
    j = np.clip(np.round((np.asarray(x, float) - glon[0]) / D).astype(int), 0, len(glon) - 1)
    inside = (np.asarray(x) >= glon[0] - D) & (np.asarray(x) <= glon[-1] + D) & (np.asarray(y) >= glat[-1] - D) & (np.asarray(y) <= glat[0] + D)
    return np.where(inside, arr[i, j], np.nan)


gm["vs30_proxy"] = sample(G["vs30"], gm.lon, gm.lat)
CUR = json.load(open(os.path.join(REF, "gm_curves.json")))
GMS = json.load(open(os.path.join(REF, "gm_summary.json")))
RK = np.array(CUR["r_km"])
VS = np.array([180.0, 300.0, 760.0])


def gmpe_med(imt, rkm, vs30, model="med"):
    """Median BSSA14/CY14 (equal weight) M4.6, depth 10 km; log-interp in R and Vs30. PGA cm/s2, PGV cm/s."""
    rkm = np.clip(np.atleast_1d(np.asarray(rkm, float)), RK[0], RK[-1])
    vs30 = np.clip(np.broadcast_to(np.atleast_1d(np.asarray(vs30, float)), rkm.shape), 180, 760)
    lnr = np.log(rkm)
    lv = np.array([np.interp(lnr, np.log(RK), np.log(CUR[f"{imt}_{int(v)}"][model])) for v in VS])  # (3, N)
    lvs = np.log(vs30)
    res = np.empty(rkm.shape)
    for k in range(len(rkm)):
        res[k] = np.interp(lvs[k], np.log(VS), lv[:, k])
    return np.exp(res)


TAU = {i: GMS["scenarios"]["dmh_m46"][i]["tau"] for i in ["PGA", "PGV"]}
PHI = {i: GMS["scenarios"]["dmh_m46"][i]["phi"] for i in ["PGA", "PGV"]}
DLN_DM = {i: (GMS["scenarios"]["dmh_m46"][i]["event_term"] - GMS["scenarios"]["dmh_m47"][i]["event_term"]) / 0.1 for i in ["PGA", "PGV"]}

gm["vs30_used"] = gm.vs30_proxy.fillna(300)
gm["pgv_obs_cms"] = gm.PGV_horizontal_geomean_mm_s / 10
gm["pga_obs_cms2"] = gm.PGA_horizontal_geomean_mg * MG2CMS2
gm["pgv_pred_cms"] = gmpe_med("PGV", gm.distance_from_DMH_epicentre_km, gm.vs30_used)
gm["pga_pred_cms2"] = gmpe_med("PGA", gm.distance_from_DMH_epicentre_km, gm.vs30_used)
gm["pgv_resid_ln"] = np.log(gm.pgv_obs_cms / gm.pgv_pred_cms)
gm["pga_resid_ln"] = np.log(gm.pga_obs_cms2 / gm.pga_pred_cms2)
# calibration set: free-field ground stations with both horizontals, within GMPE range, one record per site
gm["in_calib"] = ((gm.kind == "ground") & gm.PGV_horizontal_geomean_mm_s.notna() & (gm.distance_from_DMH_epicentre_km <= 200)
                  & (gm.station_place != "Mingaladon (RS3D)"))
cal = gm[gm.in_calib]
ET = {}
for imt, col in [("PGV", "pgv_resid_ln"), ("PGA", "pga_resid_ln")]:
    rr = cal[col].values; n = len(rr)
    eta = TAU[imt] ** 2 * rr.sum() / (PHI[imt] ** 2 + n * TAU[imt] ** 2)
    se = math.sqrt(1 / (n / PHI[imt] ** 2 + 1 / TAU[imt] ** 2))
    ET[imt] = {"event_term": eta, "event_term_se": se, "mean_resid": rr.mean(), "sd_resid": rr.std(ddof=1), "n": n,
               "tau": TAU[imt], "phi": PHI[imt], "dln_dM": DLN_DM[imt],
               "implied_M": 4.6 + eta / DLN_DM[imt], "implied_M_se": se / DLN_DM[imt],
               "ref_repo_event_term_dmh_m46": GMS["scenarios"]["dmh_m46"][imt]["event_term"]}
    gm[f"{imt.lower()}_within_ln"] = gm[col] - eta
gm["mmi_pgv_max"] = w12(gm.PGV_max_component_mm_s / 10, "PGV")
gm["mmi_pga_max"] = w12(gm.PGA_max_component_mg * MG2CMS2, "PGA")
gm["mmi_pgv_geo"] = w12(gm.pgv_obs_cms, "PGV")
gm.loc[gm.pgv_obs_cms.isna(), "mmi_pgv_geo"] = np.nan
# building amplification vs median of Yangon ground stations 50-60 km (horizontal geomean PGV)
ygn_ground = gm[(gm.kind == "ground") & gm.distance_from_DMH_epicentre_km.between(50, 60) & gm.PGV_horizontal_geomean_mm_s.notna()]
ygn_med_pgv = float(np.exp(np.log(ygn_ground.PGV_horizontal_geomean_mm_s).mean()))
ygn_med_pga = float(np.exp(np.log(ygn_ground.PGA_horizontal_geomean_mg).mean()))
gm["amp_pgv_vs_ygn_ground"] = gm.PGV_horizontal_geomean_mm_s / ygn_med_pgv
gm["amp_pga_vs_ygn_ground"] = gm.PGA_horizontal_geomean_mg / ygn_med_pga
gm.to_csv(os.path.join(PROC, "ground_motion_analysis.csv"), index=False, encoding="utf-8")

# GMPE curves for plotting (M4.6 base and event-term-calibrated) at Vs30 = 180 & 300
rplot = np.geomspace(5, 400, 60)
curves = {"r": rplot.round(2).tolist()}
for imt in ["PGV", "PGA"]:
    unit = 10 if imt == "PGV" else 1 / MG2CMS2  # -> mm/s, mg
    for vs in [180, 300]:
        med = gmpe_med(imt, rplot, vs)
        sig = math.sqrt(TAU[imt] ** 2 + PHI[imt] ** 2)
        curves[f"{imt}_{vs}"] = (med * unit).round(5).tolist()
        cal_med = med * math.exp(ET[imt]["event_term"])
        curves[f"{imt}_{vs}_cal"] = (cal_med * unit).round(5).tolist()
        curves[f"{imt}_{vs}_cal_lo"] = (cal_med * unit * math.exp(-PHI[imt])).round(5).tolist()
        curves[f"{imt}_{vs}_cal_hi"] = (cal_med * unit * math.exp(PHI[imt])).round(5).tolist()
curves["note"] = "R > 200 km is flat-extrapolated from the reference curves (not used for calibration)."
curves["rmax_valid"] = float(RK[-1])

gm_cols = ["station_place", "station_place_mm", "data_source", "record_type", "kind", "distance_from_DMH_epicentre_km",
           "PGV_max_component_mm_s", "PGA_max_component_mg", "PGV_horizontal_geomean_mm_s", "PGA_horizontal_geomean_mg",
           "duration_D5_95_horizontal_s", "MMI_estimate_from_PGV", "dominant_horizontal_freq_Hz", "relative_PGV_highrise_ground_is_1",
           "note", "lon", "lat", "coord_note", "vs30_proxy", "pgv_pred_cms", "pga_pred_cms2", "pgv_resid_ln", "pga_resid_ln",
           "pgv_within_ln", "pga_within_ln", "in_calib", "mmi_pgv_max", "mmi_pga_max", "mmi_pgv_geo",
           "amp_pgv_vs_ygn_ground", "amp_pga_vs_ygn_ground"]
out["gm"] = {"stations": recs(gm[gm_cols]), "event_terms": {k: {kk: r(vv, 3) for kk, vv in v.items()} for k, v in ET.items()},
             "curves": curves, "ygn_ground_med_pgv": r(ygn_med_pgv, 3), "ygn_ground_med_pga": r(ygn_med_pga, 3),
             "mmi3_pgv_mms": r(10 ** ((3.0 - 3.78) / 1.47) * 10, 2), "mmi2_pgv_mms": r(10 ** ((2.0 - 3.78) / 1.47) * 10, 3)}

# ---- components: H/V and durations
cp = CSV("3_Components")
cp["kind"] = np.where(cp.record_type == "ground", "ground", "building")
hv = []
for st_, g in cp.groupby("station_place", sort=False):
    vel = g[g.sensor == "velocity"] if (g.sensor == "velocity").sum() >= 1 else g
    h = g[g.component.isin(["E-W", "N-S"])]
    v = g[g.component == "vertical"]
    if len(h) == 2 and len(v):
        hv.append({"station": st_, "kind": g.kind.iloc[0], "hv_pgv": float(np.sqrt(h.PGV_mm_s.prod()) / v.PGV_mm_s.iloc[0]),
                   "hv_pga": float(np.sqrt(h.PGA_mg.prod()) / v.PGA_mg.iloc[0]), "min_snr": float(g.signal_to_noise.min()),
                   "data_gap": bool((g.data_gap == "yes").any())})
hv = pd.DataFrame(hv)
out["components"] = {"rows": recs(cp.rename(columns={"station_place": "station"})), "hv": recs(hv),
                     "hv_pgv_ground_med": r(hv[hv.kind == "ground"].hv_pgv.median(), 2),
                     "hv_pgv_building_med": r(hv[hv.kind == "building"].hv_pgv.median(), 2)}
dur = gm[gm.distance_from_DMH_epicentre_km.between(50, 60) & gm.duration_D5_95_horizontal_s.notna()]
out["durations"] = {"ground_mean": r(dur[dur.kind == "ground"].duration_D5_95_horizontal_s.mean(), 1),
                    "building_mean": r(dur[dur.kind == "building"].duration_D5_95_horizontal_s.mean(), 1)}

# ============================================================ 4. SPECTRA: building periods, site periods
psa = CSV("4_PSA_5pct_mg")
TCOL = [c for c in psa.columns if c.startswith("PSA_")]
T = np.array([float(c[4:-3].rstrip("s")) for c in TCOL])


def hgeo(stn):
    g = psa[psa.station_place == stn]
    h = g[g.component.isin(["E-W", "N-S"])]
    if len(h) < 2:
        return None
    # if two sensors (Kamaryut has vel vertical + acc horizontals) take horizontals as they are
    return np.sqrt(h[TCOL].iloc[0].values.astype(float) * h[TCOL].iloc[1].values.astype(float))


def vert(stn):
    g = psa[(psa.station_place == stn) & (psa.component == "vertical")]
    if not len(g):
        return None
    gg = g[g.sensor == "velocity"] if (g.sensor == "velocity").any() else g
    return gg[TCOL].iloc[0].values.astype(float)


def peak(Tv, y):
    """Parabolic refinement of the peak in log10(T)/log(y)."""
    k = int(np.argmax(y))
    if 0 < k < len(y) - 1:
        x = np.log10(Tv[k - 1:k + 2]); yy = np.log(y[k - 1:k + 2])
        a, b_, c = np.polyfit(x, yy, 2)
        if a < 0:
            xp = -b_ / (2 * a)
            if x[0] <= xp <= x[-1]:
                return float(10 ** xp), float(np.exp(np.polyval([a, b_, c], xp)))
    return float(Tv[k]), float(y[k])


ref_stations = ["Insein", "Hlaing", "High-rise ground floor", "Dagon-2", "Botahtaung", "Mingaladon (CS01)"]
REFH = np.array([hgeo(s) for s in ref_stations])
ref_mean = np.exp(np.log(REFH).mean(0)); ref_sd = np.log(REFH).std(0, ddof=1)
spec = {"T": T.tolist(), "ref_stations": ref_stations, "ref_mean": ref_mean.round(4).tolist(),
        "ref_lo": (ref_mean * np.exp(-ref_sd)).round(4).tolist(), "ref_hi": (ref_mean * np.exp(ref_sd)).round(4).tolist(),
        "stations": {}}
for s in psa.station_place.unique():
    h, v = hgeo(s), vert(s)
    spec["stations"][s] = {"H": None if h is None else h.round(4).tolist(), "V": None if v is None else v.round(4).tolist(),
                           "kind": "ground" if gm.set_index("station_place").loc[s, "kind"] == "ground" else "building"}

# building spectral ratios
bld = []
pairs = [("High-rise 16th floor", "High-rise ground floor", "same building, ground floor"),
         ("High-rise 16th floor", None, "Yangon ground mean"),
         ("Kamaryut", None, "Yangon ground mean"),
         ("Sanchaung", None, "Yangon ground mean"),
         ("Mingalartaungnyunt", None, "Yangon ground mean")]
ratios = {}
T_PER_STOREY_LOCAL = None
for top, base, lab in pairs:
    hb = hgeo(base) if base else ref_mean
    rt = hgeo(top) / hb
    tp_, ap_ = peak(T, rt)
    # also per-component for the same-building pair
    comp = {}
    if base:
        for c in ["E-W", "N-S"]:
            a_ = psa[(psa.station_place == top) & (psa.component == c)][TCOL].iloc[0].values.astype(float)
            b_ = psa[(psa.station_place == base) & (psa.component == c)][TCOL].iloc[0].values.astype(float)
            comp[c] = list(peak(T, a_ / b_))
    key = f"{top} / {lab}"
    ratios[key] = rt.round(3).tolist()
    bld.append({"station": top, "reference": lab, "T_peak_s": tp_, "ratio_peak": ap_, "f_peak_Hz": 1 / tp_,
                "comp_peaks": {k: {"T": r(v[0], 2), "ratio": r(v[1], 1)} for k, v in comp.items()}})
bld = pd.DataFrame(bld)
T16 = float(bld[(bld.station == "High-rise 16th floor") & (bld.reference == "same building, ground floor")].T_peak_s.iloc[0])
T_PER_STOREY_LOCAL = T16 / 16
bld["storeys_rule_0p1N"] = bld.T_peak_s / 0.1
bld["storeys_local_ratio"] = bld.T_peak_s / T_PER_STOREY_LOCAL
# ASCE 7 approximate period, RC moment frame: Ta = 0.0466 h^0.9 (h m), storey 3.0 m
bld["storeys_asce7_rcmrf"] = (bld.T_peak_s / 0.0466) ** (1 / 0.9) / 3.0
bld.to_csv(os.path.join(PROC, "building_periods.csv"), index=False, encoding="utf-8")
spec["ratios"] = ratios
spec["buildings"] = [{k: (r(v, 2) if isinstance(v, float) else v) for k, v in row.items()} for row in bld.to_dict("records")]
spec["T_per_storey_local"] = r(T_PER_STOREY_LOCAL, 3)
# vertical building mode (floor slab) peaks
spec["vertical_peaks"] = {s: r(peak(T, vert(s))[0], 2) for s in ["Kamaryut", "Sanchaung", "High-rise 16th floor", "Twante", "Insein"]}

# pseudo-H/V of response spectra at ground stations
hvsr = []
for s in gm[(gm.kind == "ground")].station_place:
    h, v = hgeo(s), vert(s)
    if h is None or v is None:
        continue
    q = h / v
    tpk, apk = peak(T, q)
    f_dom = gm.set_index("station_place").loc[s, "dominant_horizontal_freq_Hz"]
    hvsr.append({"station": s, "dist": float(gm.set_index("station_place").loc[s, "distance_from_DMH_epicentre_km"]),
                 "T_hv_peak": tpk, "hv_peak": apk, "T_dominant_from_freq": (1 / f_dom) if pd.notna(f_dom) else None,
                 "vs30_proxy": float(gm.set_index("station_place").loc[s, "vs30_proxy"]) if pd.notna(gm.set_index("station_place").loc[s, "vs30_proxy"]) else None,
                 "curve": q.round(3).tolist()})
spec["hvsr"] = [{k: (r(v, 2) if isinstance(v, float) else v) for k, v in h.items()} for h in hvsr]

# period-band demand (mean ground PSA over typical building-period bands)
BANDS = [("1-3 storeys", 0.1, 0.3), ("4-7 storeys", 0.4, 0.7), ("8-15 storeys", 0.75, 1.5), ("16+ storeys", 1.5, 2.0)]
spec["bands"] = []
for lab, lo, hi in BANDS:
    m = (T >= lo) & (T <= hi)
    spec["bands"].append({"band": lab, "Tlo": lo, "Thi": hi, "ground_mean_mg": r(float(np.exp(np.log(ref_mean[m]).mean())), 2),
                          "hr16_mean_mg": r(float(np.exp(np.log(hgeo("High-rise 16th floor")[m]).mean())), 2)})
spec["ref_peak_T"] = r(peak(T, ref_mean)[0], 2)
out["spectra"] = spec

# ============================================================ 5. FELT REPORTS
fr = CSV("7_Felt_Reports")
score = {"not felt": 0, "weakly felt": 1, "felt": 2}
fr["score"] = fr.felt.map(score)
fr["felt_any"] = (fr.score > 0).astype(int)
fbf = CSV("8_Felt_by_Floor")
lo_ = fr[fr.floor_group == "ground-3rd"]; up_ = fr[fr.floor_group.isin(["4th-7th", "high-rise"])]
tab = [[int(up_.felt_any.sum()), int((1 - up_.felt_any).sum())], [int(lo_.felt_any.sum()), int((1 - lo_.felt_any).sum())]]
odds, p_f = fisher_exact(tab, alternative="greater")
mw = mannwhitneyu(up_.score, lo_.score, alternative="greater")


def wilson(k, n, z=1.96):
    if n == 0:
        return (None, None)
    p = k / n; d = 1 + z * z / n; c = p + z * z / (2 * n); h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((c - h) / d, (c + h) / d)


fg = []
for grp in ["ground-3rd", "4th-7th", "high-rise", "not stated"]:
    g = fr[fr.floor_group == grp]
    lo95, hi95 = wilson(int(g.felt_any.sum()), len(g))
    fg.append({"group": grp, "n": len(g), "felt": int((g.score == 2).sum()), "weak": int((g.score == 1).sum()),
               "not": int((g.score == 0).sum()), "felt_any": int(g.felt_any.sum()), "rate": g.felt_any.mean(), "lo95": lo95, "hi95": hi95,
               "mean_score": g.score.mean()})
# check our recount against the release's Felt_by_Floor table
chk = {row.floor_group: int(row.felt) for row in fbf.itertuples()}
assert all(chk[x["group"]] == x["felt_any"] for x in fg), "felt-by-floor recount mismatch"
# township mapping to MIMU adm3
TSMAP = {"Hlaingtharya": "Hlaingtharya (East)"}
fr["ts_mimu"] = fr.township.replace(TSMAP)
fr.loc[fr.township == "not stated", "ts_mimu"] = None
assert set(fr.ts_mimu.dropna()) <= set(adm3.TS), set(fr.ts_mimu.dropna()) - set(adm3.TS)
out["felt"] = {"reports": recs(fr), "by_floor": [{k: r(v, 3) for k, v in x.items()} for x in fg],
               "fisher": {"table_upper_vs_lower": tab, "odds_ratio": r(odds, 2), "p_one_sided": r(p_f, 4)},
               "mannwhitney_p": r(mw.pvalue, 4), "total": len(fr), "felt_any": int(fr.felt_any.sum()),
               "upper_rate": r(up_.felt_any.mean(), 3), "lower_rate": r(lo_.felt_any.mean(), 3)}

# ============================================================ 6. SHAKING GRID + EXPOSURE (MIMU + WorldPop)
LON, LAT = np.meshgrid(glon, glat)
pop = G["pop"]; vs30g = G["vs30"]
SCEN = {"DMH": EPI["DMH"], "GSM-MCSN": EPI["GSM-MCSN"], "USGS": EPI["USGS"]}


def station_event_term(epi, imt="PGV"):
    d = hav(epi[0], epi[1], cal.lon.values, cal.lat.values)
    pred = gmpe_med(imt, d, cal.vs30_used.values)
    obs = cal.pgv_obs_cms.values if imt == "PGV" else cal.pga_obs_cms2.values
    rr = np.log(obs / pred); n = len(rr)
    return TAU[imt] ** 2 * rr.sum() / (PHI[imt] ** 2 + n * TAU[imt] ** 2)


BINS = [("I", 0, 1.5), ("II", 1.5, 2.5), ("III", 2.5, 3.5), ("IV", 3.5, 4.5), ("V+", 4.5, 99)]
grids, expo = {}, {}
pgv_iii = 10 ** ((3.0 - 3.78) / 1.47)
for name, epi in SCEN.items():
    eta = ET["PGV"]["event_term"] if name == "DMH" else station_event_term(epi)
    repi = hav(epi[0], epi[1], LON, LAT)
    pgv = gmpe_med("PGV", repi.ravel(), vs30g.ravel()).reshape(LON.shape) * math.exp(eta)
    mmi = w12(pgv, "PGV")
    p3 = 1 - norm.cdf((np.log(pgv_iii) - np.log(pgv)) / PHI["PGV"])
    grids[name] = {"pgv": pgv, "mmi": mmi, "p3": p3, "repi": repi, "eta": eta}
    expo[name] = {"event_term": r(eta, 3), **{b: r(float(pop[(mmi >= lo) & (mmi < hi)].sum()), 0) for b, lo, hi in BINS},
                  "expected_ge_III": r(float((pop * p3).sum()), 0),
                  "pop_within_50km": r(float(pop[repi <= 50].sum()), 0), "pop_within_25km": r(float(pop[repi <= 25].sum()), 0),
                  "max_mmi": r(float(mmi.max()), 2)}
out["exposure"] = {"by_scenario": expo, "total_pop": r(float(pop.sum()), 0), "bins": [b for b, _, _ in BINS],
                   "box": [float(glon[0] - D / 2), float(glat[-1] - D / 2), float(glon[-1] + D / 2), float(glat[0] + D / 2)]}
BASE = grids["DMH"]
# station check: modelled vs observed MMI at stations (leave-in)
gm["mmi_model"] = sample(BASE["mmi"], gm.lon, gm.lat)
for rec, mm in zip(out["gm"]["stations"], gm["mmi_model"]):
    rec["mmi_model"] = r(mm, 3)

# ---- PNG overlay of MMI (sequential blue ramp, transparent below MMI 1.5)
RAMP = ["#cce3fd", "#b6d5f8", "#9dc8f7", "#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0", "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"]
MMI_LO, MMI_HI = 1.5, 4.0


def hex2rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


rgb = np.array([hex2rgb(h) for h in RAMP], float)


def colorize(m):
    t = np.clip((m - MMI_LO) / (MMI_HI - MMI_LO), 0, 1) * (len(RAMP) - 1)
    i0 = np.floor(t).astype(int); i1 = np.minimum(i0 + 1, len(RAMP) - 1); f = (t - i0)[..., None]
    c = rgb[i0] * (1 - f) + rgb[i1] * f
    a = np.where(m < MMI_LO, 0, 50 + 150 * np.clip((m - MMI_LO) / (MMI_HI - MMI_LO), 0, 1))[..., None]
    return np.concatenate([c, a], -1).astype(np.uint8)


def png_uri(arr):
    bio = io.BytesIO(); Image.fromarray(arr, "RGBA").save(bio, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(bio.getvalue()).decode()


# contour lines (matplotlib) -> GeoJSON
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def contours(arr, levels):
    fig = plt.figure(); cs = plt.contour(glon, glat, arr, levels=levels); feats = []
    for lev, segs in zip(cs.levels, cs.allsegs):
        for sgm in segs:
            if len(sgm) < 3:
                continue
            feats.append({"type": "Feature", "properties": {"level": float(lev)},
                          "geometry": {"type": "LineString", "coordinates": np.round(sgm[::2] if len(sgm) > 40 else sgm, 4).tolist()}})
    plt.close(fig)
    return {"type": "FeatureCollection", "features": feats}


out["grid"] = {"bounds": [[float(glat[-1] - D / 2), float(glon[0] - D / 2)], [float(glat[0] + D / 2), float(glon[-1] + D / 2)]],
               "mmi_png": {k: png_uri(colorize(g["mmi"])) for k, g in grids.items()},
               "contours": {k: contours(g["mmi"], [2.0, 2.5, 3.0, 3.5, 4.0]) for k, g in grids.items()},
               "ramp": RAMP, "mmi_lo": MMI_LO, "mmi_hi": MMI_HI}

# ---- townships (MIMU adm3)
STUDY = box(*out["exposure"]["box"])
a3 = adm3[adm3.intersects(STUDY)].copy()
cells = gpd.GeoDataFrame({"i": np.repeat(np.arange(len(glat)), len(glon)), "j": np.tile(np.arange(len(glon)), len(glat))},
                         geometry=gpd.points_from_xy(LON.ravel(), LAT.ravel()), crs=4326)
sj = gpd.sjoin(cells, a3[["TS_PCODE", "geometry"]], predicate="within", how="inner")
rows = []
for pc, g in sj.groupby("TS_PCODE"):
    ii, jj = g.i.values, g.j.values; pp = pop[ii, jj]; m = BASE["mmi"][ii, jj]
    rows.append({"TS_PCODE": pc, "pop": float(pp.sum()),
                 "mmi_pw": float((m * pp).sum() / pp.sum()) if pp.sum() > 0 else float(m.mean()), "mmi_max": float(m.max()),
                 "pop_ge_III": float(pp[m >= 2.5].sum()), "expected_ge_III": float((pp * BASE["p3"][ii, jj]).sum()),
                 "repi_min": float(BASE["repi"][ii, jj].min()), "vs30_med": float(np.median(vs30g[ii, jj])),
                 "mmi_pw_gsm": float((grids["GSM-MCSN"]["mmi"][ii, jj] * pp).sum() / max(pp.sum(), 1)),
                 "mmi_pw_usgs": float((grids["USGS"]["mmi"][ii, jj] * pp).sum() / max(pp.sum(), 1))})
a3 = a3.merge(pd.DataFrame(rows), on="TS_PCODE", how="left")
a3["in_box_frac"] = a3.geometry.intersection(STUDY).area / a3.geometry.area
agg = fr.dropna(subset=["ts_mimu"]).groupby("ts_mimu").agg(n_reports=("score", "size"), felt_any=("felt_any", "sum"),
                                                            mean_score=("score", "mean"))
a3 = a3.merge(agg, left_on="TS", right_index=True, how="left")
a3["n_reports"] = a3.n_reports.fillna(0).astype(int)
# MIMU facilities per township & MMI
health = gpd.read_file(os.path.join(RAW, "mimu", "health.geojson"))
schools = gpd.read_file(os.path.join(RAW, "mimu", "schools.geojson"))
bridges = gpd.read_file(os.path.join(RAW, "mimu", "bridges.geojson"))
for gdf in (health, schools, bridges):
    if gdf.geom_type.iloc[0] == "MultiPoint":
        gdf["geometry"] = gdf.geometry.representative_point()
health, schools, bridges = [g[g.within(STUDY)].copy() for g in (health, schools, bridges)]
towns_l = towns[towns.within(STUDY)].copy()


def bin_of(v):
    for b_, lo, hi in BINS:
        if lo <= v < hi:
            return b_
    return "I"


for gdf in (health, schools, bridges, towns_l):
    gdf["mmi"] = sample(BASE["mmi"], gdf.geometry.x, gdf.geometry.y)
    gdf["mmi_gsm"] = sample(grids["GSM-MCSN"]["mmi"], gdf.geometry.x, gdf.geometry.y)
    gdf["repi"] = sample(BASE["repi"], gdf.geometry.x, gdf.geometry.y)
    gdf["bin"] = gdf.mmi.map(bin_of)
for nm, gdf in [("schools", schools), ("health", health)]:
    jj = gpd.sjoin(gdf[["geometry"]], a3[["TS_PCODE", "geometry"]], predicate="within", how="inner")
    a3 = a3.merge(jj.groupby("TS_PCODE").size().rename(f"n_{nm}"), left_on="TS_PCODE", right_index=True, how="left")
    a3[f"n_{nm}"] = a3[f"n_{nm}"].fillna(0).astype(int)
a3.drop(columns="geometry").to_csv(os.path.join(PROC, "townships_exposure.csv"), index=False, encoding="utf-8")

asset_counts = {}
for nm, gdf in [("Towns (MIMU)", towns_l), ("Health facilities (MIMU)", health), ("Schools (MIMU)", schools), ("Bridges (MIMU)", bridges)]:
    asset_counts[nm] = {"n": int(len(gdf)), **{b_: int((gdf.bin == b_).sum()) for b_, _, _ in BINS},
                        "ge_III_gsm": int((gdf.mmi_gsm >= 2.5).sum())}
out["assets"] = asset_counts

a3s = a3.copy(); a3s["geometry"] = a3s.geometry.simplify(0.002, preserve_topology=True)
keep = ["TS", "TS_MMR", "DT", "ST", "TS_PCODE", "pop", "mmi_pw", "mmi_max", "pop_ge_III", "expected_ge_III", "repi_min",
        "vs30_med", "mmi_pw_gsm", "mmi_pw_usgs", "in_box_frac", "n_reports", "felt_any", "mean_score", "n_schools", "n_health"]


def to_fc(gdf, cols, nd=4):
    feats = []
    for _, row in gdf.iterrows():
        geom = mapping(row.geometry)
        def rnd(c):
            if isinstance(c, (list, tuple)):
                if c and isinstance(c[0], (int, float)):
                    return [round(c[0], nd), round(c[1], nd)]
                return [rnd(x) for x in c]
            return c
        geom = {"type": geom["type"], "coordinates": rnd(geom["coordinates"])}
        feats.append({"type": "Feature", "geometry": geom,
                      "properties": {c: (r(row[c], 3) if isinstance(row[c], (float, np.floating, np.integer)) else row[c]) for c in cols}})
    return {"type": "FeatureCollection", "features": feats}


out["townships"] = to_fc(a3s, keep)
adm1 = gpd.read_file(os.path.join(RAW, "mimu", "adm1.geojson"))
adm1["geometry"] = adm1.geometry.simplify(0.01, preserve_topology=True)
out["adm1"] = to_fc(adm1, ["ST", "ST_MMR"], 3)


def pts(gdf, name_col, extra):
    res = []
    for _, row in gdf.iterrows():
        d_ = {"name": row[name_col], "lon": round(row.geometry.x, 4), "lat": round(row.geometry.y, 4), "mmi": r(row.mmi, 2),
              "mmi_gsm": r(row.mmi_gsm, 2), "repi": r(row.repi, 1)}
        for k, c in extra.items():
            d_[k] = row[c] if not (isinstance(row[c], float) and math.isnan(row[c])) else None
        res.append(d_)
    return res


out["health"] = pts(health, "nmHsp_eng", {"level": "lvlHsp_eng", "beds": "bedClass", "ts": "TS_en"})
out["bridges"] = pts(bridges, "nmEng", {"length_ft": "length_ft", "year": "yearBld", "ts": "nmTsEng"})
out["towns"] = pts(towns_l, "Town", {"level": "Level", "ts": "Township", "mm": "Town_MMR4"})
out["towns_wide"] = [{"name": t, "lon": round(x, 3), "lat": round(y, 3), "level": l}
                     for t, x, y, l in zip(towns.Town, towns.Longitude, towns.Latitude, towns.Level)
                     if l in ("Union Capital", "State/Region Capital", "District Capital")]
out["schools_summary"] = {"n": int(len(schools)), "rural": int((schools.urbanrural == "Rural").sum()),
                          "nearest_km": r(float(schools.repi.min()), 1),
                          "within_25km": int((schools.repi <= 25).sum())}
out["phase_only_stations"] = [{"station": s, "lon": STXY[s][0][0], "lat": STXY[s][0][1], "coord_note": STXY[s][1]}
                              for s in ["Pathein", "Bago", "Nyaung-U"]]

# ============================================================ 7. SEISMOTECTONIC CONTEXT
hist = gpd.read_file(os.path.join(RAW, "open", "usgs_history.geojson"))
hist["lon"], hist["lat"] = hist.geometry.x, hist.geometry.y
hist["depth"] = [g.z if g.has_z else np.nan for g in hist.geometry]
hist["dist"] = hav(EPI["DMH"][0], EPI["DMH"][1], hist.lon, hist.lat)
hist["t"] = pd.to_datetime(hist["time"], unit="ms", utc=True)
hist["year"] = hist.t.dt.year
hist = hist[hist.ids.str.contains("us7000u789") == False] if "ids" in hist else hist  # noqa: E712
near = hist[hist.dist <= 300].sort_values("t")
out["seismicity"] = {
    "events": [{"lon": round(a, 3), "lat": round(b_, 3), "mag": r(m, 1), "depth": r(d_, 0), "year": int(y), "date": t.strftime("%Y-%m-%d"),
                "dist": r(dd, 0), "d_usgs": r(float(hav(EPI["USGS"][0], EPI["USGS"][1], a, b_)), 1), "place": p, "id": i_}
               for a, b_, m, d_, y, t, dd, p, i_ in zip(near.lon, near.lat, near.mag, near.depth, near.year, near.t, near.dist, near.place, near["id"])],
    "n_300km": int(len(near)),
    "n_100km_M4_since1973": int(((hist.dist <= 100) & (hist.mag >= 4) & (hist.year >= 1973)).sum()),
    "n_50km_all": int((hist.dist <= 50).sum()),
    "largest_300km": [{"mag": r(m, 1), "year": int(y), "date": t.strftime("%Y-%m-%d"), "dist": r(dd, 0), "place": p}
                      for m, y, t, dd, p in near.sort_values("mag", ascending=False).head(8)[["mag", "year", "t", "dist", "place"]].values],
}
# decade counts (M>=4.5, 300 km) for a completeness-aware bar
near45 = near[near.mag >= 4.5]
dec = near45.groupby((near45.year // 10) * 10).size()
out["seismicity"]["decades_M45"] = [{"decade": int(k), "n": int(v)} for k, v in dec.items()]
faults = gpd.read_file(os.path.join(RAW, "open", "gem_active_faults.geojson"))
WIDE = box(92.0, 13.5, 99.5, 22.5)
fz = faults[faults.intersects(WIDE)].copy()
fz["geometry"] = fz.geometry.intersection(WIDE).simplify(0.01)
name_col = next((c for c in ["name", "fs_name", "catalog_name"] if c in fz.columns), None)
slip_col = next((c for c in ["slip_type"] if c in fz.columns), None)
utm = fz.to_crs(32646)
epi_u = gpd.GeoSeries([Point(*EPI["DMH"])], crs=4326).to_crs(32646).iloc[0]
utm["d_km"] = utm.distance(epi_u) / 1000
from shapely.ops import nearest_points
utm["near_pt"] = [nearest_points(epi_u, g)[1] for g in utm.geometry]
utm["bearing"] = [(math.degrees(math.atan2(q.x - epi_u.x, q.y - epi_u.y)) + 360) % 360 for q in utm.near_pt]
fz["label"] = fz["name"].fillna(fz["catalog_id"]) if "name" in fz else fz["catalog_id"]
utm["label"] = fz["label"]
nf = utm.sort_values("d_km").head(5)
out["faults"] = to_fc(fz[["geometry", "label", "slip_type", "catalog_name"]].rename(columns={"label": "name", "slip_type": "slip"}),
                      ["name", "slip", "catalog_name"], 3)
out["nearest_faults"] = [{"name": row.label, "slip": row.slip_type, "d_km": r(row.d_km, 1), "bearing": r(row.bearing, 0),
                          "catalog": row.catalog_name} for _, row in nf.iterrows()]
usgs_ev = json.load(open(os.path.join(RAW, "open", "usgs_event.geojson"), encoding="utf-8"))["properties"]
out["usgs_event"] = {k: usgs_ev.get(k) for k in ["mag", "magType", "place", "status", "nst", "gap", "dmin", "rms", "sig", "felt", "cdi", "mmi", "url"]}

# ============================================================ 8. HEADLINE NUMBERS
ground = gm[gm.kind == "ground"]; build = gm[gm.kind == "building"]
out["headline"] = {
    "ml": out["ml"]["mean"], "ml_se": out["ml"]["se"],
    "max_ground_pgv": r(ground.PGV_max_component_mm_s.max(), 2), "max_ground_pgv_station": ground.loc[ground.PGV_max_component_mm_s.idxmax(), "station_place"],
    "max_building_pgv": r(build.PGV_max_component_mm_s.max(), 2), "max_building_pgv_station": build.loc[build.PGV_max_component_mm_s.idxmax(), "station_place"],
    "max_mmi_station": r(gm.MMI_estimate_from_PGV.max(), 1),
    "amp_pgv_building_range": [r(build.amp_pgv_vs_ygn_ground.min(), 1), r(build.amp_pgv_vs_ygn_ground.max(), 1)],
    "felt_total": int(fr.felt_any.sum()), "reports": int(len(fr)),
    "pop_ge_III": r(expo["DMH"]["III"] + expo["DMH"]["IV"] + expo["DMH"]["V+"], 0),
    "expected_ge_III": expo["DMH"]["expected_ge_III"],
    "T16": r(T16, 2),
    "implied_M_pgv": r(ET["PGV"]["implied_M"], 2),
}
out["meta"] = {"generated": pd.Timestamp.now().strftime("%Y-%m-%d %H:%M"), "event_time_mmt": "2026-12-19 10:30:36",
               "sources": ["GSM-MCSN release 2026-12-19 (8 CSV tables, this repo)",
                           "MIMU GeoNode WFS: adm1, adm3 townships, towns (pplp1), health facilities 2020, schools (Lower Myanmar 2019), bridges",
                           "USGS ComCat: us7000u789 + M>=3.5 catalogue 1900-2026 within 600 km",
                           "GEM Global Active Faults (harmonized)",
                           "geonet-myanmar/maubin-earthquake-dashboard: WorldPop 2020 + SRTM-slope Vs30 30\" grid, BSSA14/CY14 curves (OpenQuake)"]}

js = "window.DASH = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n"
open(os.path.join(DASH, "data.js"), "w", encoding="utf-8").write(js)
json.dump({k: v for k, v in out.items() if k not in ("grid", "townships", "adm1", "faults")},
          open(os.path.join(PROC, "summary.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=str)
print("data.js", round(len(js) / 1e6, 2), "MB")

# ---------- console report
pd.set_option("display.width", 250); pd.set_option("display.max_columns", 30)
print(json.dumps({k: out[k] for k in ["source_summary", "wadati", "ml", "headline", "exposure", "assets", "schools_summary", "nearest_faults"]},
                 indent=1, ensure_ascii=False, default=str)[:6000])
print(json.dumps({k: v for k, v in out["travel_time"].items() if k in ("pg", "pn", "s_apparent", "crossover_km", "rms_res_P")}, indent=1))
print(json.dumps(out["gm"]["event_terms"], indent=1))
print(gm[["station_place", "kind", "distance_from_DMH_epicentre_km", "vs30_proxy", "PGV_horizontal_geomean_mm_s", "pgv_pred_cms",
          "pgv_resid_ln", "pga_resid_ln", "mmi_pgv_max", "mmi_model", "amp_pgv_vs_ygn_ground"]].round(3).to_string())
print(bld.round(2).to_string())
print(pd.DataFrame(spec["hvsr"]).drop(columns="curve").to_string())
print(spec["bands"], spec["vertical_peaks"], spec["ref_peak_T"])
print(pd.DataFrame(fg).round(3).to_string()); print(out["felt"]["fisher"], out["felt"]["mannwhitney_p"])
print(out["components"]["hv_pgv_ground_med"], out["components"]["hv_pgv_building_med"], out["durations"])
print(a3[a3.n_reports > 0][["TS", "n_reports", "felt_any", "mean_score", "mmi_pw", "repi_min"]].round(2).to_string())
print(out["seismicity"]["largest_300km"], out["seismicity"]["n_100km_M4_since1973"], out["seismicity"]["n_50km_all"])
