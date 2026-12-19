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
        # Pan-India major cities & hill hubs (any lat/lon across India also works via geocoding/GPS)
        Zone("delhi-cp", "Connaught Place, Delhi", "delhi", 28.6315, 77.2167, 216, False),
        Zone("mumbai", "Mumbai (Bandra)", "mumbai", 19.0596, 72.8295, 14, False),
        Zone("bengaluru", "Bengaluru (MG Road)", "bengaluru", 12.9756, 77.6066, 920, False),
        Zone("hyderabad", "Hyderabad (Hitech City)", "hyderabad", 17.4435, 78.3772, 542, False),
        Zone("chennai", "Chennai (T. Nagar)", "chennai", 13.0418, 80.2341, 6, False),
        Zone("kolkata", "Kolkata (Park Street)", "kolkata", 22.5519, 88.3532, 9, False),
        Zone("pune", "Pune (Shivajinagar)", "pune", 18.5314, 73.8446, 560, False),
        Zone("jaipur", "Jaipur (MI Road)", "jaipur", 26.9154, 75.8189, 431, False),
        Zone("ahmedabad", "Ahmedabad (Navrangpura)", "ahmedabad", 23.0365, 72.5611, 53, False),
        Zone("lucknow", "Lucknow (Hazratganj)", "lucknow", 26.8467, 80.9462, 123, False),
        Zone("chandigarh", "Chandigarh (Sector 17)", "chandigarh", 30.7398, 76.7827, 321, False),
        Zone("dehradun", "Dehradun", "dehradun", 30.3165, 78.0322, 640, False),
        Zone("manali", "Manali", "manali", 32.2432, 77.1892, 2050, True),
        Zone("srinagar", "Srinagar (Lal Chowk)", "srinagar", 34.0725, 74.8054, 1585, True),
        Zone("guwahati", "Guwahati", "guwahati", 26.1445, 91.7362, 55, False),
        Zone("kochi", "Kochi (Ernakulam)", "kochi", 9.9816, 76.2999, 3, False),
    ]
}

# Short names so common city names work as locations.
ALIASES: dict[str, str] = {
    "noida": "noida-sec-62",
    "greater-noida": "greater-noida-pari-chowk",
    "shimla": "shimla-mall-road",
    "delhi": "delhi-cp",
    "new-delhi": "delhi-cp",
    "bangalore": "bengaluru",
}


def get_zone(zone_id: str) -> Zone | None:
    """Find a zone by id or alias (case-insensitive)."""
    key = zone_id.strip().lower()
    return ZONES.get(ALIASES.get(key, key))
