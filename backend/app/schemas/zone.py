from pydantic import BaseModel


class ZoneOut(BaseModel):
    id: str
    name: str
    city: str
    lat: float
    lon: float
    elevation_m: float
    is_hill: bool
