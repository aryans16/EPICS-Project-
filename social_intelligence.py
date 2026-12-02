"""Small, transparent locality issue analyzer for Jarvis.

The bundled records are illustrative examples only. Replace or extend the JSON
file with sourced, public records before using the output for real decisions.
"""

from __future__ import annotations

import argparse
import json
import re
from collections import Counter, defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DEFAULT_DATA = ROOT / "data" / "civic_reports_demo.json"

SOLUTIONS = {
    "waste": "Map repeat dumping points, request scheduled collection, and share the municipal complaint channel.",
    "waterlogging": "Record the affected streets after rain and request drain inspection and clearing before the next rainfall.",
    "roads": "Collect dated location reports and request a road-surface inspection and repair estimate.",
    "air quality": "Compare readings with official monitoring stations and report persistent hotspots to the relevant authority.",
    "street lighting": "List dark streets and poles by location, then request an inspection and repair.",
    "water supply": "Track dates and affected blocks, then request a supply schedule and infrastructure inspection.",
}


def normalize(value: str) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip()).casefold()


def analyze(locality: str, data_file: Path = DEFAULT_DATA) -> dict:
    requested = re.sub(r"\s+", " ", locality.strip())
    records = json.loads(data_file.read_text(encoding="utf-8"))
    matches = [row for row in records if normalize(row.get("locality")) == normalize(requested)]
    if not matches:
        return {
            "status": "no_data",
            "locality": requested,
            "report_count": 0,
            "message": f"I don't have any reports for {requested} yet. Add sourced public reports to the Jarvis civic data file.",
            "issues": [],
            "is_demo": False,
        }

    by_category: dict[str, list[dict]] = defaultdict(list)
    for row in matches:
        category = str(row.get("category") or "other").strip().casefold()
        by_category[category].append(row)

    ranked = sorted(by_category.items(), key=lambda item: (-len(item[1]), item[0]))
    issues = []
    for category, rows in ranked:
        area_counts: Counter[str] = Counter()
        source_map = {}
        for row in rows:
            areas = row.get("areas") or [row.get("area") or "Unspecified area"]
            for area in areas:
                area_counts[str(area)] += 1
            row_sources = row.get("sources") or ([{
                "title": row.get("source") or "Public report",
                "date": row.get("date"),
                "url": row.get("source_url"),
            }] if row.get("source_url") else [])
            for source in row_sources:
                if source.get("url"):
                    source_map[source["url"]] = {
                        "title": source.get("title") or "Public report",
                        "date": source.get("date"),
                        "url": source["url"],
                    }
        locations = [
            {"area": area, "reports": count}
            for area, count in area_counts.most_common(8)
        ]
        issues.append({
            "category": category,
            "reports": len(rows),
            "locations": locations,
            "possible_solution": SOLUTIONS.get(category, "Review the source reports with residents and identify the responsible local agency."),
            "sample_reports": [str(row.get("summary") or "").strip() for row in rows[:3]],
            "sources": sorted(source_map.values(), key=lambda source: source["title"]),
        })

    all_demo = all(bool(row.get("is_demo", False)) for row in matches)
    lead = issues[0]
    if all_demo:
        message = (
            f"In the illustrative demo data for {requested}, {lead['category']} is the most frequently listed issue, "
            f"with {lead['reports']} sample reports. The example locations are "
            f"{', '.join(item['area'] for item in lead['locations'][:3])}. "
            "This is synthetic demo data, not a live or verified assessment of your locality."
        )
    else:
        message = (
            f"The public sources loaded for {requested} document {lead['category']} as an environmental concern "
            f"in {lead['reports']} record(s). This is not a ranking of all local problems or live complaint counts."
        )

    return {
        "status": "ok",
        "locality": requested,
        "report_count": len(matches),
        "is_demo": all_demo,
        "message": message,
        "issues": issues,
        "data_note": "Synthetic illustrative records; do not treat as live complaints or verified facts." if all_demo else "Document-based findings only. Sources may be historical; these are not live complaint counts or a ranking of every local issue.",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Analyze loaded civic reports for one locality.")
    parser.add_argument("--locality", required=True)
    parser.add_argument("--data-file", type=Path, default=DEFAULT_DATA)
    args = parser.parse_args()
    if not args.locality.strip():
        parser.error("--locality cannot be empty")
    print(json.dumps(analyze(args.locality, args.data_file), ensure_ascii=False))


if __name__ == "__main__":
    main()
