from time import perf_counter

from api.services.common.calendar_definition import CalendarDefinition
from api.services.common.calendar_resolution import (
    ResolvedMonth,
    ResolvedSpecialDay,
    is_leap_year,
    resolve_year,
)


def _harptos() -> CalendarDefinition:
    month_names = [
        "Hammer",
        "Alturiak",
        "Ches",
        "Tarsakh",
        "Mirtul",
        "Kythorn",
        "Flamerule",
        "Eleasis",
        "Eleint",
        "Marpenoth",
        "Uktar",
        "Nightal",
    ]
    return CalendarDefinition.model_validate(
        {
            "schema_version": 1,
            "name": "Calendar of Harptos",
            "weekdays": [f"{n}th" for n in range(1, 11)],
            "months": [{"name": name, "days": 30} for name in month_names],
            "special_days": [
                {"slug": "midwinter", "name": "Midwinter", "after_month": 1, "leap_only": False},
                {"slug": "greengrass", "name": "Greengrass", "after_month": 4, "leap_only": False},
                {"slug": "midsummer", "name": "Midsummer", "after_month": 7, "leap_only": False},
                {"slug": "shieldmeet", "name": "Shieldmeet", "after_month": 7, "leap_only": True},
                {"slug": "highharvestide", "name": "Highharvestide", "after_month": 9, "leap_only": False},
                {
                    "slug": "feast-of-the-moon",
                    "name": "Feast of the Moon",
                    "after_month": 11,
                    "leap_only": False,
                },
            ],
            "leap": {"interval": 4, "start_year": 0},
            "default_year": 1372,
            "default_month": 1,
        }
    )


def _gregorian() -> CalendarDefinition:
    months = [
        ("January", 31, None),
        ("February", 28, 29),
        ("March", 31, None),
        ("April", 30, None),
        ("May", 31, None),
        ("June", 30, None),
        ("July", 31, None),
        ("August", 31, None),
        ("September", 30, None),
        ("October", 31, None),
        ("November", 30, None),
        ("December", 31, None),
    ]
    return CalendarDefinition.model_validate(
        {
            "schema_version": 1,
            "name": "Gregorian",
            "weekdays": ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
            "months": [
                {"name": name, "days": days} | ({"leap_days": leap} if leap else {}) for name, days, leap in months
            ],
            "special_days": [],
            "leap": {"interval": 4, "start_year": 0},
            "default_year": 2024,
            "default_month": 1,
        }
    )


def _month(
    year_segments: list[ResolvedMonth | ResolvedSpecialDay],
    ordinal: int,
) -> ResolvedMonth:
    return next(
        segment for segment in year_segments if isinstance(segment, ResolvedMonth) and segment.ordinal == ordinal
    )


def _reference_is_leap(definition: CalendarDefinition, year: int) -> bool:
    leap = definition.leap
    if leap is None:
        return False
    return (year - leap.start_year) % leap.interval == 0


def _gregorian_january_reference(year: int) -> int:
    completed_cycles, years_into_cycle = divmod(year - 1, 4)
    days_before_year = completed_cycles * (365 * 4 + 1) + years_into_cycle * 365
    return days_before_year % 7


def test_shieldmeet_only_in_leap_years() -> None:
    leap = [
        segment.slug for segment in resolve_year(_harptos(), 1372).segments if isinstance(segment, ResolvedSpecialDay)
    ]
    non_leap = [
        segment.slug for segment in resolve_year(_harptos(), 1373).segments if isinstance(segment, ResolvedSpecialDay)
    ]
    assert "shieldmeet" in leap
    assert "shieldmeet" not in non_leap


def test_midsummer_then_shieldmeet_order_in_leap_year() -> None:
    slugs = [
        segment.slug for segment in resolve_year(_harptos(), 1372).segments if isinstance(segment, ResolvedSpecialDay)
    ]
    assert slugs.index("midsummer") + 1 == slugs.index("shieldmeet")


def test_special_days_are_weekday_exempt() -> None:
    # 30-day months, 10-day week -> every month starts on weekday index 0, and Midsummer
    # sitting between months 7 and 8 must not shift month 8's first weekday.
    segments = resolve_year(_harptos(), 1373).segments
    assert _month(segments, 7).first_weekday_index == 0
    assert _month(segments, 8).first_weekday_index == 0


def test_gregorian_feb_length_across_leap_boundary() -> None:
    assert _month(resolve_year(_gregorian(), 2024).segments, 2).days == 29
    assert _month(resolve_year(_gregorian(), 2023).segments, 2).days == 28


def test_gregorian_weekday_alignment_year_over_year() -> None:
    jan_a = _month(resolve_year(_gregorian(), 2023).segments, 1)
    jan_b = _month(resolve_year(_gregorian(), 2024).segments, 1)
    assert (jan_a.first_weekday_index + 365) % 7 == jan_b.first_weekday_index


def test_year_zero_and_negative_have_no_gap() -> None:
    jan_zero = _month(resolve_year(_gregorian(), 0).segments, 1)  # year 0 leap -> 366 days
    assert jan_zero.first_weekday_index == (0 - 366) % 7
    jan_neg = _month(resolve_year(_gregorian(), -1).segments, 1)  # -1 not leap -> 365 days
    assert (jan_neg.first_weekday_index + 365) % 7 == jan_zero.first_weekday_index


def test_is_leap_year_floor_modulo() -> None:
    definition = _gregorian()
    assert is_leap_year(definition, 2024) is True
    assert is_leap_year(definition, 2023) is False
    assert is_leap_year(definition, 0) is True
    assert is_leap_year(definition, -4) is True
    assert is_leap_year(definition, -1) is False


def test_no_leap_rule_is_never_leap() -> None:
    definition = CalendarDefinition.model_validate(
        {
            "schema_version": 1,
            "name": "Flat",
            "weekdays": ["A", "B"],
            "months": [{"name": "M", "days": 10}],
            "special_days": [],
            "leap": None,
            "default_year": 1,
            "default_month": 1,
        }
    )
    assert is_leap_year(definition, 4) is False
    assert resolve_year(definition, 4).is_leap is False


def test_moderate_positive_year_matches_naive_reference() -> None:
    definition = _gregorian()
    week = len(definition.weekdays)
    year = 4321
    base = sum(month.days for month in definition.months)
    extra = sum(month.leap_days - month.days for month in definition.months if month.leap_days is not None)
    naive = sum(
        base + (extra if _reference_is_leap(definition, candidate_year) else 0) for candidate_year in range(1, year)
    )
    expected_first_weekday = naive % week
    assert _month(resolve_year(definition, year).segments, 1).first_weekday_index == expected_first_weekday


def test_extreme_signed_years_resolve_without_iterating_per_year() -> None:
    definition = _gregorian()
    magnitude = 10**10_000

    started_at = perf_counter()
    positive = resolve_year(definition, magnitude)
    negative = resolve_year(definition, -magnitude)
    elapsed = perf_counter() - started_at

    assert positive.year == magnitude
    assert negative.year == -magnitude
    assert len(positive.segments) == 12
    assert len(negative.segments) == 12
    assert _month(positive.segments, 1).first_weekday_index == _gregorian_january_reference(magnitude)
    assert _month(negative.segments, 1).first_weekday_index == _gregorian_january_reference(-magnitude)
    assert elapsed < 5
