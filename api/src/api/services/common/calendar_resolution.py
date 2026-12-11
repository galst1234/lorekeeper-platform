from dataclasses import dataclass

from api.services.common.calendar_definition import (
    SUPPORTED_YEAR_RADIUS,
    CalendarDefinition,
    CalendarMonth,
    SpecialDay,
)


@dataclass(frozen=True)
class MonthDate:
    year: int
    month: int
    day: int


@dataclass(frozen=True)
class SpecialDate:
    year: int
    special: str


@dataclass(frozen=True)
class ResolvedMonth:
    ordinal: int
    name: str
    days: int
    first_day: int
    first_weekday_index: int


@dataclass(frozen=True)
class ResolvedSpecialDay:
    slug: str
    name: str
    after_month: int
    leap_only: bool
    day: int


@dataclass(frozen=True)
class ResolvedYear:
    year: int
    is_leap: bool
    week_length: int
    first_day: int
    segments: list[ResolvedMonth | ResolvedSpecialDay]


def supported_year_range(definition: CalendarDefinition) -> tuple[int, int]:
    """Return the inclusive supported year bounds."""
    return (
        definition.timeline_start_year - SUPPORTED_YEAR_RADIUS,
        definition.timeline_start_year + SUPPORTED_YEAR_RADIUS,
    )


def _validate_year(definition: CalendarDefinition, year: int) -> None:
    minimum_year, maximum_year = supported_year_range(definition)
    if not minimum_year <= year <= maximum_year:
        raise ValueError("Year is outside the supported range")


def is_leap_year(definition: CalendarDefinition, year: int) -> bool:
    _validate_year(definition, year)
    leap = definition.leap
    return leap is not None and (year - leap.start_year) % leap.interval == 0


def _effective_days(month: CalendarMonth, is_leap: bool) -> int:
    if is_leap and month.leap_days is not None:
        return month.leap_days
    return month.days


@dataclass(frozen=True)
class _YearCounts:
    base_month_days: int
    extra_month_days: int
    base_days: int
    extra_days: int
    special_days_by_slot: list[list[SpecialDay]]


def _year_counts(definition: CalendarDefinition) -> _YearCounts:
    base_month_days = sum(month.days for month in definition.months)
    extra_month_days = sum(month.leap_days - month.days for month in definition.months if month.leap_days is not None)
    base_days = base_month_days
    extra_days = extra_month_days
    special_days_by_slot: list[list[SpecialDay]] = [[] for _ in range(len(definition.months) + 1)]
    for special_day in definition.special_days:
        special_days_by_slot[special_day.after_month].append(special_day)
        if special_day.leap_only:
            extra_days += 1
        else:
            base_days += 1
    return _YearCounts(base_month_days, extra_month_days, base_days, extra_days, special_days_by_slot)


def _signed_leap_count(definition: CalendarDefinition, year: int) -> int:
    """Count leap years in [start, year), with a negative count going backwards."""
    leap = definition.leap
    if leap is None:
        return 0
    return (year - 1 - leap.start_year) // leap.interval - (
        definition.timeline_start_year - 1 - leap.start_year
    ) // leap.interval


def _year_start_day(definition: CalendarDefinition, year: int, counts: _YearCounts) -> int:
    return counts.base_days * (year - definition.timeline_start_year) + counts.extra_days * _signed_leap_count(
        definition, year
    )


def year_start_day(definition: CalendarDefinition, year: int) -> int:
    """Return the year's first day in O(months + special days), independent of year distance."""
    _validate_year(definition, year)
    return _year_start_day(definition, year, _year_counts(definition))


def _supported_day_range(definition: CalendarDefinition, counts: _YearCounts) -> tuple[int, int]:
    minimum_year, maximum_year = supported_year_range(definition)
    # This internal boundary may be one year beyond the public supported range.
    return (
        _year_start_day(definition, minimum_year, counts),
        _year_start_day(definition, maximum_year + 1, counts) - 1,
    )


def supported_day_range(definition: CalendarDefinition) -> tuple[int, int]:
    """Return inclusive bounds from the first day of the minimum year to the last of the maximum year."""
    return _supported_day_range(definition, _year_counts(definition))


def resolve_year(definition: CalendarDefinition, year: int) -> ResolvedYear:
    is_leap = is_leap_year(definition, year)
    counts = _year_counts(definition)
    first_day = _year_start_day(definition, year, counts)
    running_day = first_day
    running_month_days = counts.base_month_days * (year - definition.timeline_start_year)
    running_month_days += counts.extra_month_days * _signed_leap_count(definition, year)
    week_length = len(definition.weekdays)
    segments: list[ResolvedMonth | ResolvedSpecialDay] = []

    for slot, special_days in enumerate(counts.special_days_by_slot):
        if slot:
            month = definition.months[slot - 1]
            effective_days = _effective_days(month, is_leap)
            segments.append(
                ResolvedMonth(slot, month.name, effective_days, running_day, running_month_days % week_length)
            )
            running_day += effective_days
            running_month_days += effective_days
        for special_day in special_days:
            if special_day.leap_only and not is_leap:
                continue
            segments.append(
                ResolvedSpecialDay(special_day.slug, special_day.name, slot, special_day.leap_only, running_day)
            )
            running_day += 1

    return ResolvedYear(year, is_leap, week_length, first_day, segments)


def date_to_day(definition: CalendarDefinition, label: MonthDate | SpecialDate) -> int:
    resolved = resolve_year(definition, label.year)
    for segment in resolved.segments:
        if isinstance(label, MonthDate) and isinstance(segment, ResolvedMonth) and segment.ordinal == label.month:
            if not 1 <= label.day <= segment.days:
                raise ValueError("Day is outside the month's effective length")
            return segment.first_day + label.day - 1
        if isinstance(label, SpecialDate) and isinstance(segment, ResolvedSpecialDay) and segment.slug == label.special:
            return segment.day
    raise ValueError("Date label does not exist in this year")


def _year_containing_day(definition: CalendarDefinition, day: int, counts: _YearCounts) -> int:
    leap = definition.leap
    if leap is None:
        return definition.timeline_start_year + day // counts.base_days

    # Estimate by whole cycles (average year length), then locate the year in the
    # remaining cycle arithmetically. Each cycle starts with its one longer year;
    # the remainder consists only of base-length years. No correction loop is
    # needed, even for very long intervals or very large leap extras.
    cycle_days = counts.base_days * leap.interval + counts.extra_days
    years_to_start = definition.timeline_start_year - leap.start_year
    days_to_start = counts.base_days * years_to_start + counts.extra_days * (
        (years_to_start + leap.interval - 1) // leap.interval
    )
    completed_cycles, remaining_days = divmod(days_to_start + day, cycle_days)
    year = leap.start_year + completed_cycles * leap.interval
    leap_year_days = counts.base_days + counts.extra_days
    if remaining_days >= leap_year_days:
        year += 1 + (remaining_days - leap_year_days) // counts.base_days
    return year


def day_to_date(definition: CalendarDefinition, day: int) -> MonthDate | SpecialDate:
    counts = _year_counts(definition)
    minimum_day, maximum_day = _supported_day_range(definition, counts)
    if not minimum_day <= day <= maximum_day:
        raise ValueError("Day is outside the supported range")
    year = _year_containing_day(definition, day, counts)
    for segment in resolve_year(definition, year).segments:
        if isinstance(segment, ResolvedMonth):
            if segment.first_day <= day < segment.first_day + segment.days:
                return MonthDate(year, segment.ordinal, day - segment.first_day + 1)
        elif segment.day == day:
            return SpecialDate(year, segment.slug)
    raise ValueError("Day does not exist in this year")
