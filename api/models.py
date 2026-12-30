from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from .adapters import ADAPTERS

DeviceID = Annotated[str, Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$")]
HR = Annotated[int, Field(strict=True, ge=1, le=300)]
Percentage = Annotated[float, Field(strict=True, gt=0, le=100)]
Battery = Annotated[int, Field(strict=True, ge=0, le=100)]
Steps = Annotated[int, Field(strict=True, ge=0, le=4294967295)]
METRICS = ("hr_bpm", "spo2", "steps", "battery")


def utcnow():
    return datetime.now(UTC)


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Source(Model):
    device_id: DeviceID
    timestamp: AwareDatetime = Field(default_factory=utcnow)

    @field_validator("timestamp")
    @classmethod
    def validate_time(cls, value):
        if value > utcnow() + timedelta(seconds=30):
            raise ValueError("Future timestamp: check the sender clock")
        return value.astimezone(UTC)


class Reading(Source):
    protocol: str
    hr_bpm: HR | None = None
    spo2: Percentage | None = None
    steps: Steps | None = None
    battery: Battery | None = None

    @model_validator(mode="after")
    def present(self):
        if all(getattr(self, key) is None for key in METRICS):
            raise ValueError("At least one measurement is required")
        return self


class MobileReading(Reading):
    protocol: Literal["health-connect", "apple-health", "open-wearables", "rest"] = "health-connect"


class Sample(Model):
    time: AwareDatetime
    beatsPerMinute: HR


class HeartRateBatch(Model):
    device_id: DeviceID
    samples: list[Sample] = Field(min_length=1, max_length=500)

    def readings(self):
        return [
            MobileReading(device_id=self.device_id, timestamp=s.time, hr_bpm=s.beatsPerMinute)
            for s in sorted(self.samples, key=lambda s: s.time)
        ]


class Packet(Source):
    protocol: Literal["gatt", "hplus", "id115", "mi-band"]
    characteristic: str = Field(min_length=1, max_length=64)
    hex: str = Field(min_length=2, max_length=1536, pattern=r"^[a-fA-F0-9 ]+$")

    def decode(self):
        values = ADAPTERS[self.protocol].parse(self.characteristic, bytes.fromhex(self.hex))
        return Reading(
            device_id=self.device_id,
            timestamp=self.timestamp,
            protocol=self.protocol,
            **values,
        )


class Rules(Model):
    hr_limit: HR = 165
    battery_limit: Battery = 15
    silence_seconds: int = Field(default=300, ge=10, le=604800, strict=True)
    stationary_minutes: int = Field(default=0, ge=0, le=1440, strict=True)


class Name(Model):
    name: str = Field(min_length=1, max_length=56, pattern=r"^[^\x00-\x1f]+$")
