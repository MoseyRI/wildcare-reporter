#!/usr/bin/env python3
"""Build the Rhode Island beach and species reference lists.

Run from the repository root:

    python3 -I scripts/build_reference_data.py RIDOH_JSON BIRD_LIST_CSV

Inputs (downloaded separately, see data/reference/SOURCES.md):
  RIDOH_JSON     RIDOH "Beach Extents" layer, queried with outSR=4326.
  BIRD_LIST_CSV  IBP-AOS 2025 alpha codes joined to AOS (NACC) taxonomy,
                 exported from the MIT-licensed birdnames package.

Outputs (overwritten):
  data/reference/ri_beaches.csv
  data/reference/ri_species.csv
  supabase/migrations/20261215000007_reference_beaches_species.sql

Uses only the Python standard library. Inputs are treated as untrusted data:
every value written to SQL goes through sql_str()/sql_num(), never string
formatting of raw input.
"""
import csv
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / "reference"
MIGRATION = ROOT / "supabase" / "migrations" / "20261215000007_reference_beaches_species.sql"

# RIDOH town codes are the 39 RI municipalities in the state's standard order.
TOWNS = {
    1: "Barrington", 2: "Bristol", 3: "Burrillville", 4: "Central Falls", 5: "Charlestown",
    6: "Coventry", 7: "Cranston", 8: "Cumberland", 9: "East Greenwich", 10: "East Providence",
    11: "Exeter", 12: "Foster", 13: "Glocester", 14: "Hopkinton", 15: "Jamestown",
    16: "Johnston", 17: "Lincoln", 18: "Little Compton", 19: "Middletown", 20: "Narragansett",
    21: "Newport", 22: "New Shoreham", 23: "North Kingstown", 24: "North Providence",
    25: "North Smithfield", 26: "Pawtucket", 27: "Portsmouth", 28: "Providence", 29: "Richmond",
    30: "Scituate", 31: "Smithfield", 32: "South Kingstown", 33: "Tiverton", 34: "Warren",
    35: "Warwick", 36: "Westerly", 37: "West Greenwich", 38: "West Warwick", 39: "Woonsocket",
}

# Names that suggest a club, hotel, camp or other private frontage. This is a
# GUESS from the name only; Wildcare confirms ownership during review.
PRIVATE_HINTS = re.compile(
    r"\b(CLUB|ASSOCIATION|HOTEL|INN|RESORT|CAMP|TRAILER|MOTEL|YACHT|CASINO|PIZZA|"
    r"FIRE DISTRICT|OCEAN HOUSE|ALFIES|SAM'S|WILLOW DELL|ST\. DOROTHY)\b"
)

SMALL_WORDS = {"of", "and", "the"}


def title(name: str) -> str:
    words = []
    for i, w in enumerate(name.lower().split()):
        if i and w in SMALL_WORDS:
            words.append(w)
        elif w.startswith("#"):
            words.append(w)
        else:
            words.append("-".join(p[:1].upper() + p[1:] for p in w.split("-")))
    out = " ".join(words)
    out = re.sub(r"'S\b", "'s", out)
    out = out.replace("Ymca", "YMCA").replace("Roger W Wheeler", "Roger W. Wheeler")
    return out


def ring_centroid(rings):
    """Area-weighted centroid of polygon rings (holes subtract)."""
    a_tot = cx = cy = 0.0
    for ring in rings:
        a = x = y = 0.0
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            cross = x0 * y1 - x1 * y0
            a += cross
            x += (x0 + x1) * cross
            y += (y0 + y1) * cross
        a_tot += a / 2
        cx += x / 6
        cy += y / 6
    if abs(a_tot) < 1e-14:
        pts = [p for r in rings for p in r]
        return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    return cx / a_tot, cy / a_tot


def sql_str(v):
    if v is None or v == "":
        return "null"
    return "'" + str(v).replace("'", "''") + "'"


def sql_num(v):
    if v is None or v == "":
        return "null"
    f = float(v)
    if not math.isfinite(f):
        raise ValueError(f"non-finite number {v!r}")
    return repr(round(f, 6))


def build_beaches(path):
    data = json.loads(Path(path).read_text())
    rows, seen = [], {}
    for feat in data["features"]:
        a = feat["attributes"]
        if a.get("Type") != 1:  # 1 = saltwater, 2 = freshwater
            continue
        town = TOWNS[int(a["Town"])]
        raw = (a["NAME"] or "").strip()
        raw = raw.replace("UNAMED # ", "UNNAMED #").replace("UNAMED", "UNNAMED")
        m = re.fullmatch(r"UNKNOWN(\d+)", raw)
        if m:
            raw = f"{town.upper()} UNNAMED SITE {m.group(1)}"
        name = title(raw)
        seen[name] = seen.get(name, 0) + 1
        lng, lat = ring_centroid(feat["geometry"]["rings"])
        if not (40.9 <= lat <= 42.1 and -72.0 <= lng <= -71.0):
            raise SystemExit(f"{name}: centroid {lat},{lng} outside Rhode Island")
        private = bool(PRIVATE_HINTS.search(raw))
        rows.append({
            "name": name,
            "town": town,
            "ownership": "private" if private else "public",
            "ownership_basis": "name suggests private (verify)" if private else "assumed public shoreline (verify)",
            "center_lat": f"{lat:.6f}",
            "center_lng": f"{lng:.6f}",
            "ridoh_beach_id": a["BeachID"],
            "ridoh_licensed": "yes" if a.get("LicensedFac") == 2 else "no",
            "ri_state_park": "yes" if a.get("RIParks") == "Yes" else "no",
        })
    # Disambiguate repeated names (e.g. three Misquamicut Fire District segments).
    counts = {}
    for r in rows:
        if seen[r["name"]] > 1:
            counts[r["name"]] = counts.get(r["name"], 0) + 1
            r["name"] = f"{r['name']} #{counts[r['name']]}"
    rows.sort(key=lambda r: (r["town"], r["name"]))
    return rows


# (alpha code, foot type override or None, alternate names). Selection: birds
# regularly found dead on southern New England beaches in SEANET / beached-bird
# surveys, plus common shoreline land birds. Wildcare approves the final list.
SPECIES = [
    # Waterfowl
    ("BRAN", None, []), ("CANG", None, []), ("SNGO", None, []), ("MUSW", None, ["swan"]),
    ("AMWI", None, []), ("GADW", None, []), ("MALL", None, []), ("ABDU", None, ["black duck"]),
    ("NOPI", None, []), ("GWTE", None, []), ("CANV", None, []), ("GRSC", None, ["bluebill"]),
    ("LESC", None, []), ("COEI", None, ["eider"]), ("KIEI", None, []), ("HADU", None, []),
    ("SUSC", None, ["skunk-head"]), ("WWSC", None, []), ("BLSC", None, []),
    ("LTDU", None, ["oldsquaw"]), ("BUFF", None, []), ("COGO", None, ["whistler"]),
    ("HOME", None, []), ("COME", None, []), ("RBME", None, []), ("RUDU", None, []),
    # Grebes
    ("PBGR", None, []), ("HOGR", None, []), ("RNGR", None, []),
    # Pigeons and doves
    ("ROPI", None, ["pigeon", "rock dove"]), ("MODO", None, []),
    # Rails and coots
    ("CLRA", None, []), ("AMCO", "lobed", ["coot"]),
    # Shorebirds
    ("AMOY", None, ["oystercatcher"]), ("BBPL", None, []), ("SEPL", "semipalmated", []),
    ("PIPL", None, []), ("KILL", None, []), ("WHIM", None, []), ("RUTU", None, []),
    ("REKN", None, []), ("SAND", None, []), ("DUNL", None, []), ("PUSA", None, []),
    ("SESA", "semipalmated", []), ("SBDO", None, []), ("AMWO", None, ["woodcock"]),
    ("WILL", "semipalmated", []), ("GRYE", None, []), ("LEYE", None, []),
    ("REPH", "lobed", []), ("RNPH", "lobed", []),
    # Jaegers and alcids
    ("POJA", None, []), ("PAJA", None, []),
    ("DOVE", None, []), ("COMU", None, ["murre"]), ("TBMU", None, []), ("RAZO", None, []),
    ("BLGU", None, []), ("ATPU", None, ["puffin"]),
    # Gulls, terns, skimmer
    ("BLKI", None, ["kittiwake"]), ("BOGU", None, []), ("LAGU", None, []),
    ("RBGU", None, []), ("AHGU", None, ["Herring Gull"]), ("ICGU", None, []), ("LBBG", None, []),
    ("GLGU", None, []), ("GBBG", None, ["black-backed gull", "saddleback"]),
    ("LETE", None, []), ("CATE", None, []), ("ROST", None, []), ("COTE", None, []),
    ("FOTE", None, []), ("ROYT", None, []), ("BLSK", None, ["skimmer"]),
    # Loons
    ("RTLO", None, []), ("COLO", None, []),
    # Tubenoses
    ("WISP", None, ["storm-petrel"]), ("LESP", None, []), ("NOFU", None, ["fulmar"]),
    ("CORS", None, []), ("GRSH", None, []), ("SOSH", None, []), ("MASH", None, []),
    # Gannet, cormorants, pelican
    ("NOGA", None, ["gannet"]), ("GRCO", None, []), ("DCCO", None, ["shag"]),
    ("BRPE", None, ["pelican"]),
    # Herons
    ("GBHE", None, []), ("GREG", None, []), ("SNEG", None, []), ("LBHE", None, []),
    ("BCNH", None, []), ("YCNH", None, []),
    # Raptors
    ("TUVU", None, []), ("OSPR", None, ["fish hawk"]), ("NOHA", None, []),
    ("COHA", None, []), ("BAEA", None, []), ("RTHA", None, []), ("SNOW", None, []),
    ("MERL", None, []), ("PEFA", None, []),
    # Kingfisher and shoreline land birds
    ("BEKI", None, []), ("AMCR", None, ["crow"]), ("FICR", None, []),
    ("TRES", None, []), ("EUST", None, ["starling"]), ("SNBU", None, []),
    ("HOLA", None, []), ("SOSP", None, []), ("RWBL", None, []),
]

FOOT_BY_FAMILY = {
    "Anatidae": "webbed", "Gaviidae": "webbed", "Laridae": "webbed", "Alcidae": "webbed",
    "Stercorariidae": "webbed", "Procellariidae": "webbed", "Hydrobatidae": "webbed",
    "Oceanitidae": "webbed",
    "Sulidae": "totipalmate", "Phalacrocoracidae": "totipalmate", "Pelecanidae": "totipalmate",
    "Podicipedidae": "lobed",
    "Accipitridae": "raptor", "Pandionidae": "raptor", "Falconidae": "raptor",
    "Cathartidae": "raptor", "Strigidae": "raptor",
}
PERCHING_ORDERS = {"Passeriformes", "Columbiformes"}
NOT_WATERBIRD_ORDERS = {"Passeriformes", "Columbiformes", "Accipitriformes", "Falconiformes",
                        "Cathartiformes", "Strigiformes", "Coraciiformes"}

GROUPS = [
    # (common name, family, foot type, sort)
    ("Gull, unknown species", "Laridae", "webbed", 10),
    ("Tern, unknown species", "Laridae", "webbed", 11),
    ("Cormorant, unknown species", "Phalacrocoracidae", "totipalmate", 12),
    ("Duck, unknown species", "Anatidae", "webbed", 13),
    ("Scoter, unknown species", "Anatidae", "webbed", 14),
    ("Loon, unknown species", "Gaviidae", "webbed", 15),
    ("Grebe, unknown species", "Podicipedidae", "lobed", 16),
    ("Alcid, unknown species", "Alcidae", "webbed", 17),
    ("Shearwater, unknown species", "Procellariidae", "webbed", 18),
    ("Shorebird, unknown species", None, "other", 19),
    ("Heron or egret, unknown species", "Ardeidae", "other", 20),
    ("Raptor, unknown species", None, "raptor", 21),
    ("Songbird, unknown species", None, "perching", 22),
]


def build_species(path):
    with open(path, newline="") as fh:
        ibp = {r["alpha.code"]: r for r in csv.DictReader(fh)}
    rows = []
    for code, foot_override, alts in SPECIES:
        r = ibp.get(code)
        if r is None:
            raise SystemExit(f"alpha code {code} not in the IBP-AOS list")
        family, order = r["family"], r["order"]
        if foot_override:
            foot = foot_override
        elif family in FOOT_BY_FAMILY:
            foot = FOOT_BY_FAMILY[family]
        elif order in PERCHING_ORDERS:
            foot = "perching"
        else:
            foot = "other"
        rows.append({
            "common_name": r["common.name"],
            "scientific_name": r["species"],
            "alpha_code": code,
            "family": family,
            "order": order,
            "foot_type": foot,
            "is_group": "no",
            "is_waterbird": "no" if order in NOT_WATERBIRD_ORDERS else "yes",
            "aos_taxon_order": str(int(float(r["taxonomic.order"]))),
            "alt_names": "; ".join(alts),
        })
    rows.sort(key=lambda r: int(r["aos_taxon_order"]))
    groups = [{
        "common_name": n, "scientific_name": "", "alpha_code": "", "family": fam or "",
        "order": "", "foot_type": foot, "is_group": "yes",
        "is_waterbird": "no" if foot in ("raptor", "perching") else "yes",
        "aos_taxon_order": "", "alt_names": "", "_sort": s,
    } for n, fam, foot, s in GROUPS]
    return groups, rows


def write_csv(path, rows, fields):
    with open(path, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def sql_array(items):
    if not items:
        return "'{}'::text[]"
    return "array[" + ", ".join(sql_str(i) for i in items) + "]::text[]"


def write_migration(beaches, groups, species):
    out = [
        "-- Wildcare Reporter: Rhode Island saltwater beaches and starter species list.",
        "-- GENERATED by scripts/build_reference_data.py; sources in data/reference/SOURCES.md.",
        "-- DRAFT for Wildcare review: ownership is guessed from names and must be confirmed.",
        "",
        "alter table public.beaches",
        "  add column if not exists ridoh_beach_id text",
        "    check (ridoh_beach_id is null or ridoh_beach_id ~ '^RI[0-9]{6}$');",
        "comment on column public.beaches.ridoh_beach_id is 'RI Department of Health beach ID (source of the record). Not unique: RIDOH maps a few monitored beaches as several polygons.';",
        "create index if not exists beaches_ridoh_beach_id_idx on public.beaches (ridoh_beach_id);",
        "",
        "insert into public.beaches (name, town, ownership, center_lat, center_lng, ridoh_beach_id, notes)",
        "values",
    ]
    vals = []
    for b in beaches:
        note = f"Source: RIDOH beach extents. Ownership: {b['ownership_basis']}."
        vals.append(
            f"  ({sql_str(b['name'])}, {sql_str(b['town'])}, {sql_str(b['ownership'])}::public.beach_ownership, "
            f"{sql_num(b['center_lat'])}, {sql_num(b['center_lng'])}, {sql_str(b['ridoh_beach_id'])}, {sql_str(note)})"
        )
    out.append(",\n".join(vals))
    out.append("on conflict (name) do nothing;")
    out.append("")
    out.append("insert into public.species (common_name, scientific_name, alpha_code, aos_taxon_order, family, foot_type, alt_names, is_group, is_waterbird, sort_order)")
    out.append("values")
    vals = []
    for g in groups:
        vals.append(
            f"  ({sql_str(g['common_name'])}, null, null, null, {sql_str(g['family'])}, {sql_str(g['foot_type'])}, "
            f"'{{}}'::text[], true, {'true' if g['is_waterbird'] == 'yes' else 'false'}, {g['_sort']})"
        )
    for s in species:
        alts = [a for a in s["alt_names"].split("; ") if a]
        vals.append(
            f"  ({sql_str(s['common_name'])}, {sql_str(s['scientific_name'])}, {sql_str(s['alpha_code'])}, "
            f"{int(s['aos_taxon_order'])}, {sql_str(s['family'])}, {sql_str(s['foot_type'])}, {sql_array(alts)}, "
            f"false, {'true' if s['is_waterbird'] == 'yes' else 'false'}, {100 + int(s['aos_taxon_order'])})"
        )
    out.append(",\n".join(vals))
    out.append("on conflict (common_name) do nothing;")
    MIGRATION.write_text("\n".join(out) + "\n")


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    beaches = build_beaches(sys.argv[1])
    groups, species = build_species(sys.argv[2])
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    write_csv(OUT_DIR / "ri_beaches.csv", beaches,
              ["name", "town", "ownership", "ownership_basis", "center_lat", "center_lng",
               "ridoh_beach_id", "ridoh_licensed", "ri_state_park"])
    write_csv(OUT_DIR / "ri_species.csv", groups + species,
              ["common_name", "scientific_name", "alpha_code", "family", "order", "foot_type",
               "is_group", "is_waterbird", "aos_taxon_order", "alt_names"])
    write_migration(beaches, groups, species)
    print(f"{len(beaches)} beaches, {len(groups)} groups, {len(species)} species")


if __name__ == "__main__":
    main()
