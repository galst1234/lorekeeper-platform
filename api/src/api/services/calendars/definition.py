from typing import Annotated, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

CURRENT_SCHEMA_VERSION = 1
MAX_NAME_LENGTH: Final = 100
MAX_WEEKDAYS: Final = 100
MAX_MONTHS: Final = 100
MAX_SPECIAL_DAYS: Final = 100
MAX_DAYS_PER_MONTH: Final = 1500
MAX_TIMELINE_START_YEAR_MAGNITUDE: Final = 1_000_000_000
MAX_LEAP_INTERVAL: Final = 1_000_000_000
SUPPORTED_YEAR_RADIUS: Final = 1_000_000

_SlugStr = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*\z", max_length=MAX_NAME_LENGTH)]
_NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_NAME_LENGTH)]

CALENDAR_DEFINITION_EXAMPLE: dict = {
    "schema_version": 1,
    "name": "Calendar of Harptos",
    "weekdays": ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"],
    "months": [{"name": "Hammer", "days": 30}, {"name": "Alturiak", "days": 30}],
    "special_days": [
        {"slug": "midsummer", "name": "Midsummer", "after_month": 1, "leap_only": False},
        {"slug": "shieldmeet", "name": "Shieldmeet", "after_month": 1, "leap_only": True},
    ],
    "leap": {"interval": 4, "start_year": 0},
    "timeline_start_year": 1372,
}


class LeapRule(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {"interval": 4, "start_year": 0}})

    interval: int = Field(ge=1, le=MAX_LEAP_INTERVAL)
    start_year: int = Field(ge=-MAX_TIMELINE_START_YEAR_MAGNITUDE, le=MAX_TIMELINE_START_YEAR_MAGNITUDE)


class CalendarMonth(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {"name": "February", "days": 28, "leap_days": 29}})

    name: _NonEmptyStr
    days: int = Field(ge=1, le=MAX_DAYS_PER_MONTH)
    leap_days: int | None = Field(default=None, le=MAX_DAYS_PER_MONTH)

    @model_validator(mode="after")
    def _leap_days_not_smaller(self) -> CalendarMonth:
        if self.leap_days is not None and self.leap_days < self.days:
            raise ValueError("leap_days must be >= days")
        return self


class SpecialDay(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={"example": {"slug": "midsummer", "name": "Midsummer", "after_month": 7, "leap_only": False}}
    )

    slug: _SlugStr
    name: _NonEmptyStr
    after_month: int = Field(ge=0)
    leap_only: bool = False


class CalendarDefinition(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": CALENDAR_DEFINITION_EXAMPLE})

    schema_version: Literal[1]
    name: _NonEmptyStr
    weekdays: list[_NonEmptyStr] = Field(min_length=1, max_length=MAX_WEEKDAYS)
    months: list[CalendarMonth] = Field(min_length=1, max_length=MAX_MONTHS)
    special_days: list[SpecialDay] = Field(default_factory=list, max_length=MAX_SPECIAL_DAYS)
    leap: LeapRule | None = None
    timeline_start_year: int = Field(ge=-MAX_TIMELINE_START_YEAR_MAGNITUDE, le=MAX_TIMELINE_START_YEAR_MAGNITUDE)

    @model_validator(mode="after")
    def _cross_field_rules(self) -> CalendarDefinition:
        month_count = len(self.months)
        slugs = [special_day.slug for special_day in self.special_days]
        if len(slugs) != len(set(slugs)):
            raise ValueError("special_days slugs must be unique")

        for special_day in self.special_days:
            if special_day.after_month > month_count:
                raise ValueError("after_month must be within 0..len(months)")

        has_leap_effect = any(month.leap_days is not None for month in self.months) or any(
            special_day.leap_only for special_day in self.special_days
        )
        if has_leap_effect and self.leap is None:
            raise ValueError("a leap effect (leap_days or leap_only) requires a leap rule")
        return self
