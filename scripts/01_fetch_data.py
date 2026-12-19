"""01 - Fetch MIMU GIS layers and other open data used by the GSM-MCSN analysis.

MIMU GeoNode WFS (https://geonode.themimu.info):
  adm1 states/regions, adm3 townships (study box), towns (pplp1), health facilities, schools, bridges.
Other open data:
  USGS ComCat event detail + M>=3.5 history within 600 km (covers every station incl. Nyaung-U),
  GEM Global Active Faults (harmonized GeoJSON).
Writes data/raw/{mimu,open}/. Cached files are reused.
"""
import json, os, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
UA = {"User-Agent": "eq-ground-motion-dashboard/1.0"}
WFS = "https://geonode.themimu.info/geoserver/wfs"
BOX_LOCAL = (94.9, 16.0, 97.0, 17.9)          # delta + Yangon + Bago
BOX_WIDE = (93.5, 15.5, 97.5, 21.8)           # out to Nay Pyi Taw / Nyaung-U

MIMU = {  # name: (typeName, bbox or None)
    "adm1": ("geonode:mmr_polbnda_adm1_250k_mimu_1", None),
    "adm3": ("geonode:mmr_polbnda_adm3_250k_mimu_1", BOX_LOCAL),
    "towns": ("geonode:mmr_pplp1_mimu250k", BOX_WIDE),
    "health": ("geonode:health_facilities_myanmar2020_v20241016", BOX_LOCAL),
    "schools": ("geonode:formal_sector_school_location_lowermyanmar_2019", BOX_LOCAL),
    "bridges": ("geonode:mm_bridges_pt", BOX_LOCAL),
}
OPEN = {
    "usgs_event.geojson": "https://earthquake.usgs.gov/fdsnws/event/1/query?eventid=us7000u789&format=geojson",
    "usgs_history.geojson": ("https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=1900-01-01"
                             "&endtime=2026-12-20&latitude=16.85&longitude=95.65&maxradiuskm=600&minmagnitude=3.5"
                             "&orderby=time-asc"),
    "gem_active_faults.geojson": ("https://raw.githubusercontent.com/GEMScienceTools/gem-global-active-faults/"
                                  "master/geojson/gem_active_faults_harmonized.geojson"),
}


def get(url, timeout=600):
    for attempt in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()
        except Exception as e:  # noqa: BLE001
            print("  retry", attempt + 1, e)
            time.sleep(5)
    return None


def main():
    os.makedirs(os.path.join(RAW, "mimu"), exist_ok=True)
    os.makedirs(os.path.join(RAW, "open"), exist_ok=True)
    failed = []
    for name, (layer, bbox) in MIMU.items():
        dst = os.path.join(RAW, "mimu", f"{name}.geojson")
        if os.path.exists(dst) and os.path.getsize(dst) > 200:
            print("cached", name); continue
        q = {"service": "WFS", "version": "1.0.0", "request": "GetFeature", "typeName": layer,
             "outputFormat": "application/json", "srsName": "EPSG:4326"}
        if bbox:
            q["bbox"] = ",".join(map(str, bbox)) + ",EPSG:4326"
        data = get(WFS + "?" + urllib.parse.urlencode(q))
        try:
            gj = json.loads(data)
        except Exception:  # noqa: BLE001
            failed.append(name); print("FAILED", name); continue
        json.dump(gj, open(dst, "w", encoding="utf-8"))
        print(name, len(gj.get("features", [])), "features", round(len(data) / 1e6, 1), "MB")
    for fn, url in OPEN.items():
        dst = os.path.join(RAW, "open", fn)
        if os.path.exists(dst) and os.path.getsize(dst) > 200:
            print("cached", fn); continue
        data = get(url, 300)
        if not data:
            failed.append(fn); print("FAILED", fn); continue
        open(dst, "wb").write(data)
        print(fn, round(len(data) / 1e6, 2), "MB")
    if failed:
        sys.exit("failed: " + ", ".join(failed))


if __name__ == "__main__":
    main()
