from dataclasses import dataclass

from api.services.common.calendar_definition import CalendarDefinition, CalendarMonth, LeapRule


@dataclass(frozen=True)
class ResolvedMonth:
    ordinal: int
    name: str
    days: int
    first_weekday_index: int


@dataclass(frozen=True)
class ResolvedSpecialDay:
    slug: str
    name: str
    after_month: int
    leap_only: bool


@dataclass(frozen=True)
class ResolvedYear:
    year: int
    is_leap: bool
    week_length: int
    segments: list[ResolvedMonth | ResolvedSpecialDay]


def is_leap_year(definition: CalendarDefinition, year: int) -> bool:
    leap = definition.leap
    if leap is None:
        return False
    return (year - leap.start_year) % leap.interval == 0


def _effective_days(month: CalendarMonth, is_leap: bool) -> int:
    if is_leap and month.leap_days is not None:
        return month.leap_days
    return month.days


def _base_days(definition: CalendarDefinition) -> int:
    return sum(month.days for month in definition.months)


def _leap_extra_days(definition: CalendarDefinition) -> int:
    return sum(month.leap_days - month.days for month in definition.months if month.leap_days is not None)


def _leap_years_in_range(leap: LeapRule, lo: int, hi: int) -> int:
    """Count matching leap years in the inclusive range [lo, hi] in O(1)."""
    if hi < lo:
        return 0
    return (hi - leap.start_year) // leap.interval - (lo - 1 - leap.start_year) // leap.interval


def _month_days_before_year(definition: CalendarDefinition, year: int) -> int:
    """Count signed month-days from year 1's start to `year`'s start in O(1)."""
    base = _base_days(definition)
    leap = definition.leap
    if leap is None:
        return base * (year - 1)

    extra = _leap_extra_days(definition)
    if year >= 1:
        return base * (year - 1) + extra * _leap_years_in_range(leap, 1, year - 1)
    return -(base * (1 - year) + extra * _leap_years_in_range(leap, year, 0))


def resolve_year(definition: CalendarDefinition, year: int) -> ResolvedYear:
    is_leap = is_leap_year(definition, year)
    week_length = len(definition.weekdays)

    running_days = _month_days_before_year(definition, year)
    resolved_months: list[ResolvedMonth] = []
    for index, month in enumerate(definition.months):
        first_weekday_index = running_days % week_length
        effective = _effective_days(month, is_leap)
        resolved_months.append(
            ResolvedMonth(
                ordinal=index + 1,
                name=month.name,
                days=effective,
                first_weekday_index=first_weekday_index,
            )
        )
        running_days += effective

    segments: list[ResolvedMonth | ResolvedSpecialDay] = []
    for after_month in range(len(definition.months) + 1):
        if after_month >= 1:
            segments.append(resolved_months[after_month - 1])
        for special_day in definition.special_days:
            if special_day.after_month != after_month:
                continue
            if special_day.leap_only and not is_leap:
                continue
            segments.append(
                ResolvedSpecialDay(
                    slug=special_day.slug,
                    name=special_day.name,
                    after_month=special_day.after_month,
                    leap_only=special_day.leap_only,
                )
            )

    return ResolvedYear(
        year=year,
        is_leap=is_leap,
        week_length=week_length,
        segments=segments,
    )
