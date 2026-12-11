from collections.abc import Iterator
from dataclasses import FrozenInstanceError

import pytest

from api.services.common.calendar_definition import CalendarDefinition, CalendarMonth, LeapRule, SpecialDay
from api.services.common.calendar_resolution import (
    MonthDate,
    ResolvedMonth,
    ResolvedSpecialDay,
    SpecialDate,
    date_to_day,
    day_to_date,
    is_leap_year,
    resolve_year,
    supported_day_range,
    supported_year_range,
    year_start_day,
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
            "timeline_start_year": 1372,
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
            "timeline_start_year": 2024,
        }
    )


def _month(
    year_segments: list[ResolvedMonth | ResolvedSpecialDay],
    ordinal: int,
) -> ResolvedMonth:
    return next(
        segment for segment in year_segments if isinstance(segment, ResolvedMonth) and segment.ordinal == ordinal
    )


def _small(start_year: int = 2, interval: int = 4) -> CalendarDefinition:
    return CalendarDefinition.model_validate(
        {
            "schema_version": 1,
            "name": "Small",
            "timeline_start_year": start_year,
            "weekdays": ["A", "B", "C", "D", "E"],
            "months": [{"name": "First", "days": 2, "leap_days": 4}, {"name": "Last", "days": 3}],
            # Deliberately unordered slots, preserving order within slot zero.
            "special_days": [
                {"slug": "end", "name": "End", "after_month": 2},
                {"slug": "leap", "name": "Leap", "after_month": 0, "leap_only": True},
                {"slug": "start", "name": "Start", "after_month": 0},
                {"slug": "middle", "name": "Middle", "after_month": 1},
            ],
            "leap": {"interval": interval, "start_year": 0},
        }
    )


@pytest.mark.parametrize("year, leap", [(1372, True), (1373, False)])
def test_harptos_segments_and_weekdays(year: int, leap: bool) -> None:
    resolved = resolve_year(_harptos(), year)
    assert resolved.is_leap is leap
    assert resolved.week_length == 10
    assert resolved.first_day == (0 if leap else 366)
    assert [segment.ordinal for segment in resolved.segments if isinstance(segment, ResolvedMonth)] == list(
        range(1, 13)
    )
    specials = [segment for segment in resolved.segments if isinstance(segment, ResolvedSpecialDay)]
    assert [segment.slug for segment in specials] == [
        "midwinter",
        "greengrass",
        "midsummer",
        *(["shieldmeet"] if leap else []),
        "highharvestide",
        "feast-of-the-moon",
    ]
    assert [segment.day - resolved.first_day for segment in specials] == (
        [30, 121, 212, 213, 274, 335] if leap else [30, 121, 212, 273, 334]
    )
    assert all(_month(resolved.segments, ordinal).first_weekday_index == 0 for ordinal in range(1, 13))
    assert _month(resolved.segments, 8).first_day == resolved.first_day + (214 if leap else 213)


@pytest.mark.parametrize(
    "year, first_day, february_days, march_weekday", [(2023, -365, 28, 2), (2024, 0, 29, 4), (2025, 366, 28, 5)]
)
def test_gregorian_resolution(year: int, first_day: int, february_days: int, march_weekday: int) -> None:
    resolved = resolve_year(_gregorian(), year)
    assert resolved.first_day == first_day
    assert resolved.week_length == 7
    assert _month(resolved.segments, 2).days == february_days
    # March: -365 + 31 + 28 = -306 (mod 7 = 2); 60 mod 7 = 4; 425 mod 7 = 5.
    assert _month(resolved.segments, 3).first_weekday_index == march_weekday
    assert _month(resolved.segments, 3).first_day == first_day + 31 + february_days


@pytest.mark.parametrize(
    "label, expected",
    [
        (MonthDate(2024, 1, 1), 0),
        (MonthDate(2023, 12, 31), -1),
        (MonthDate(2024, 2, 29), 59),
        (MonthDate(2024, 3, 1), 60),
        (MonthDate(2025, 1, 1), 366),
        (MonthDate(2028, 1, 1), 1461),
        (MonthDate(2020, 1, 1), -1461),
    ],
)
def test_gregorian_hand_derived_days(label: MonthDate, expected: int) -> None:
    # Feb 29: 31 + 28; four years: 366 + 3*365 = 1461, in either direction.
    assert date_to_day(_gregorian(), label) == expected
    assert day_to_date(_gregorian(), expected) == label


@pytest.mark.parametrize(
    "start_year, first_label, first_month_day",
    [
        (2, SpecialDate(2, "start"), 1),
        (4, SpecialDate(4, "leap"), 2),
    ],
)
def test_day_zero_and_month_weekday_anchor(start_year: int, first_label: SpecialDate, first_month_day: int) -> None:
    definition = _small(start_year)
    assert day_to_date(definition, 0) == first_label
    assert date_to_day(definition, first_label) == 0
    first_month = _month(resolve_year(definition, start_year).segments, 1)
    assert first_month.first_day == first_month_day
    assert first_month.first_weekday_index == 0
    # Previous normal year has five month days: -5 mod 5 = 0, despite three festivals.
    previous = _month(resolve_year(definition, start_year - 1).segments, 1)
    assert previous.first_weekday_index == 0


@pytest.mark.parametrize(
    "label, expected",
    [
        (SpecialDate(1372, "midsummer"), 212),
        (SpecialDate(1372, "shieldmeet"), 213),
        (MonthDate(1372, 8, 1), 214),
        (SpecialDate(1371, "feast-of-the-moon"), -31),
    ],
)
def test_harptos_hand_derived_days(label: MonthDate | SpecialDate, expected: int) -> None:
    # Midsummer: 7*30 + 2 festivals; Shieldmeet follows; last year's feast: -365 + 330 + 4.
    assert date_to_day(_harptos(), label) == expected
    assert day_to_date(_harptos(), expected) == label


@pytest.mark.parametrize("start_year", [-3_000_000, 0, 3_000_000])
def test_supported_range_and_extreme_round_trips(start_year: int) -> None:
    definition = _gregorian().model_copy(update={"timeline_start_year": start_year})
    minimum_year, maximum_year = supported_year_range(definition)
    assert (minimum_year, maximum_year) == (start_year - 1_000_000, start_year + 1_000_000)
    minimum_day, maximum_day = supported_day_range(definition)
    # A million years contain exactly 250,000 leap years; max year itself is leap.
    assert minimum_day == -365_250_000
    assert maximum_day == 365_250_365
    for day in [minimum_day, minimum_day + 1, -1461, -1, 0, 59, 60, 365, 366, 1461, maximum_day - 1, maximum_day]:
        assert date_to_day(definition, day_to_date(definition, day)) == day
    assert day_to_date(definition, minimum_day) == MonthDate(minimum_year, 1, 1)
    assert day_to_date(definition, maximum_day) == MonthDate(maximum_year, 12, 31)
    for year in [minimum_year - 1, maximum_year + 1]:
        for function in [is_leap_year, year_start_day, resolve_year]:
            with pytest.raises(ValueError):
                function(definition, year)
        with pytest.raises(ValueError):
            date_to_day(definition, MonthDate(year, 1, 1))
        with pytest.raises(ValueError):
            date_to_day(definition, SpecialDate(year, "missing"))
    for day in [minimum_day - 1, maximum_day + 1]:
        with pytest.raises(ValueError):
            day_to_date(definition, day)


@pytest.mark.parametrize(
    "label",
    [
        MonthDate(2024, 0, 1),
        MonthDate(2024, 13, 1),
        MonthDate(2024, 1, 0),
        MonthDate(2024, 1, -1),
        MonthDate(2024, 1, 32),
        MonthDate(2023, 2, 29),
        MonthDate(2024, 2, 30),
        SpecialDate(2024, "unknown"),
    ],
)
def test_rejects_nonexistent_labels(label: MonthDate | SpecialDate) -> None:
    with pytest.raises(ValueError):
        date_to_day(_gregorian(), label)


def test_rejects_inactive_special_day() -> None:
    with pytest.raises(ValueError):
        date_to_day(_harptos(), SpecialDate(1373, "shieldmeet"))


@pytest.mark.parametrize("year, expected", [(-4, True), (-1, False), (0, True), (1, False), (2024, True)])
def test_signed_leap_years(year: int, expected: bool) -> None:
    assert is_leap_year(_gregorian(), year) is expected


@pytest.mark.parametrize("interval", [1, 4, 2_000_003])
@pytest.mark.parametrize("leap_start_year", [-7, 0, 5])
def test_closed_form_matches_naive_day_enumeration(interval: int, leap_start_year: int) -> None:
    definition = _small(-2, interval).model_copy(
        update={"leap": LeapRule(interval=interval, start_year=leap_start_year)}
    )
    labels: list[MonthDate | SpecialDate] = []
    year_offsets: dict[int, int] = {}
    month_offsets: dict[tuple[int, int], int] = {}
    month_day_count = 0
    for year in range(-24, 25):
        year_offsets[year] = len(labels)
        leap = (year - leap_start_year) % interval == 0
        for slot in range(3):
            if slot:
                month_offsets[year, slot] = month_day_count
                length = (4 if leap else 2) if slot == 1 else 3
                for day in range(1, length + 1):
                    labels.append(MonthDate(year, slot, day))
                    month_day_count += 1
            for special in definition.special_days:
                if special.after_month == slot and (not special.leap_only or leap):
                    labels.append(SpecialDate(year, special.slug))
    origin = year_offsets[-2]
    weekday_origin = month_offsets[-2, 1]
    for year, offset in year_offsets.items():
        assert year_start_day(definition, year) == offset - origin
        resolved = resolve_year(definition, year)
        assert resolved.first_day == offset - origin
        for ordinal in [1, 2]:
            assert (
                _month(resolved.segments, ordinal).first_weekday_index
                == (month_offsets[year, ordinal] - weekday_origin) % 5
            )
    for offset, label in enumerate(labels):
        assert date_to_day(definition, label) == offset - origin
        assert day_to_date(definition, offset - origin) == label


def test_calendar_without_leap_rule() -> None:
    definition = _small().model_copy(
        update={
            "leap": None,
            "special_days": [],
            "months": [CalendarMonth(name="First", days=2), CalendarMonth(name="Last", days=3)],
        }
    )
    assert not is_leap_year(definition, 0)
    assert year_start_day(definition, 0) == -10
    assert day_to_date(definition, -1) == MonthDate(1, 2, 3)
    assert date_to_day(definition, MonthDate(0, 1, 1)) == -10


def test_labels_are_frozen() -> None:
    for label in [MonthDate(2, 1, 1), SpecialDate(2, "start")]:
        with pytest.raises(FrozenInstanceError):
            label.year = 3


def test_special_days_are_bucketed_in_one_pass() -> None:
    class SinglePassSpecialDays(list[SpecialDay]):
        def __iter__(self) -> Iterator[SpecialDay]:
            if self.iterated:
                pytest.fail("resolve_year iterated special_days more than once")
            self.iterated = True
            return super().__iter__()

        iterated = False

    definition = _small(4)
    definition = definition.model_copy(update={"special_days": SinglePassSpecialDays(definition.special_days)})
    resolved = resolve_year(definition, 4)
    assert [segment.slug for segment in resolved.segments if isinstance(segment, ResolvedSpecialDay)] == [
        "leap",
        "start",
        "middle",
        "end",
    ]
