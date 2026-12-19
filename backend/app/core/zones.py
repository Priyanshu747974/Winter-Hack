"""Known riding zones.

These are the places the app supports out of the box. They live in code so the
weather and risk APIs work even before the database is seeded, and they are
also copied into the `zones` table (see app/database/seed.py) so other tables
can reference them with a foreign key.

Coordinates are approximate. Check them on a map before a demo.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Zone:
    id: str
    name: str
    city: str  # "noida" | "shimla"
    lat: float
    lon: float
    elevation_m: float
    is_hill: bool


ZONES: dict[str, Zone] = {
    z.id: z
    for z in [
        Zone("noida-sec-62", "Noida Sector 62", "noida", 28.6270, 77.3727, 205, False),
        Zone("noida-sec-18", "Noida Sector 18", "noida", 28.5708, 77.3261, 200, False),
        Zone(
            "noida-expressway",
            "Noida-Greater Noida Expressway",
            "noida",
            28.5000,
            77.4100,
            198,
            False,
        ),
        Zone(
            "greater-noida-pari-chowk",
            "Greater Noida, Pari Chowk",
            "noida",
            28.4646,
            77.5126,
            196,
            False,
        ),
        Zone(
            "shimla-mall-road",
            "Shimla Mall Road",
            "shimla",
            31.1048,
            77.1734,
            2205,
            True,
        ),
        Zone(
            "shimla-sanjauli",
            "Sanjauli, Shimla",
            "shimla",
            31.1050,
            77.1950,
            2250,
            True,
        ),
        Zone("shimla-dhalli", "Dhalli, Shimla", "shimla", 31.1000, 77.2150, 2300, True),
        Zone("kufri", "Kufri", "shimla", 31.0980, 77.2670, 2500, True),
    ]
}

# Short names so "noida" and "shimla" work as locations.
ALIASES: dict[str, str] = {
    "noida": "noida-sec-62",
    "greater-noida": "greater-noida-pari-chowk",
    "shimla": "shimla-mall-road",
}


def get_zone(zone_id: str) -> Zone | None:
    """Find a zone by id or alias (case-insensitive)."""
    key = zone_id.strip().lower()
    return ZONES.get(ALIASES.get(key, key))
