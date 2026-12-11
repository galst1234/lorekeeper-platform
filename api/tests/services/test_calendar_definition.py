import pytest
from pydantic import ValidationError

from api.services.common.calendar_definition import CalendarDefinition


def _base() -> dict:
    return {
        "schema_version": 1,
        "name": "Test",
        "weekdays": ["Mon", "Tue"],
        "months": [{"name": "One", "days": 30}, {"name": "Two", "days": 28, "leap_days": 29}],
        "special_days": [],
        "leap": {"interval": 4, "start_year": 0},
        "timeline_start_year": 1,
    }


def test_valid_definition_parses() -> None:
    definition = CalendarDefinition.model_validate(_base())
    assert definition.months[1].leap_days == 29


@pytest.mark.parametrize("days", [1, 1500])
def test_allows_regular_month_at_day_bounds(days: int) -> None:
    data = _base()
    data["months"] = [{"name": "Long Month", "days": days}]

    definition = CalendarDefinition.model_validate(data)

    assert definition.months[0].days == days


@pytest.mark.parametrize("days,leap_days", [(1, 1), (1, 1500), (1500, 1500)])
def test_allows_leap_month_at_day_bounds(days: int, leap_days: int) -> None:
    data = _base()
    data["months"] = [{"name": "Long Month", "days": days, "leap_days": leap_days}]

    definition = CalendarDefinition.model_validate(data)

    assert definition.months[0].leap_days == leap_days


@pytest.mark.parametrize("days", [0, 1501])
def test_rejects_regular_month_outside_day_bounds(days: int) -> None:
    data = _base()
    data["months"] = [{"name": "Invalid Month", "days": days}]

    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


@pytest.mark.parametrize("leap_days", [0, 1501])
def test_rejects_leap_month_outside_day_bounds(leap_days: int) -> None:
    data = _base()
    data["months"] = [{"name": "Invalid Month", "days": 1, "leap_days": leap_days}]

    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_rejects_wrong_schema_version() -> None:
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(_base() | {"schema_version": 2})


def test_rejects_empty_weekdays() -> None:
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(_base() | {"weekdays": []})


def test_rejects_empty_months() -> None:
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(_base() | {"months": []})


def test_rejects_leap_days_less_than_days() -> None:
    data = _base()
    data["months"] = [{"name": "One", "days": 30, "leap_days": 29}]
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_rejects_duplicate_special_day_slug() -> None:
    data = _base()
    data["special_days"] = [
        {"slug": "fest", "name": "A", "after_month": 1},
        {"slug": "fest", "name": "B", "after_month": 2},
    ]
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_rejects_after_month_out_of_range() -> None:
    data = _base()
    data["special_days"] = [{"slug": "fest", "name": "A", "after_month": 3}]
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_allows_after_month_zero() -> None:
    data = _base()
    data["special_days"] = [{"slug": "newyear", "name": "New Year", "after_month": 0}]
    assert CalendarDefinition.model_validate(data).special_days[0].after_month == 0


def test_rejects_leap_effect_without_leap_rule() -> None:
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(_base() | {"leap": None})  # months[1] has leap_days


def test_rejects_leap_only_special_day_without_leap_rule() -> None:
    data = _base()
    data["months"] = [{"name": "One", "days": 30}]
    data["leap"] = None
    data["special_days"] = [{"slug": "shieldmeet", "name": "Shieldmeet", "after_month": 1, "leap_only": True}]
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_rejects_leap_interval_below_one() -> None:
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(_base() | {"leap": {"interval": 0, "start_year": 0}})


@pytest.mark.parametrize("interval", [1, 1_000_000_000])
def test_allows_leap_interval_at_bounds(interval: int) -> None:
    definition = CalendarDefinition.model_validate(_base() | {"leap": {"interval": interval, "start_year": 0}})
    assert definition.leap is not None
    assert definition.leap.interval == interval


def test_rejects_leap_interval_above_maximum() -> None:
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(_base() | {"leap": {"interval": 1_000_000_001, "start_year": 0}})


def test_rejects_invalid_slug_pattern() -> None:
    data = _base()
    data["special_days"] = [{"slug": "Bad Slug", "name": "A", "after_month": 1}]
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


@pytest.mark.parametrize("field", ["timeline_start_year", "leap.start_year"])
@pytest.mark.parametrize("year", [-1_000_000_000, -50, 0, 1_000_000_000])
def test_allows_year_at_bounds(field: str, year: int) -> None:
    data = _base()
    if field == "timeline_start_year":
        data[field] = year
    else:
        data["leap"]["start_year"] = year

    definition = CalendarDefinition.model_validate(data)

    if field == "timeline_start_year":
        assert definition.timeline_start_year == year
    else:
        assert definition.leap is not None
        assert definition.leap.start_year == year


@pytest.mark.parametrize("field", ["timeline_start_year", "leap.start_year"])
@pytest.mark.parametrize("year", [-1_000_000_001, 1_000_000_001])
def test_rejects_year_outside_bounds(field: str, year: int) -> None:
    data = _base()
    if field == "timeline_start_year":
        data[field] = year
    else:
        data["leap"]["start_year"] = year

    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


@pytest.mark.parametrize(
    "field", ["name", "weekdays", "months", "special_day_name", "special_day_slug", "special_days"]
)
@pytest.mark.parametrize("length", [100, 101])
def test_resource_budget_boundaries(field: str, length: int) -> None:
    data = _base()
    if field == "name":
        data["name"] = "A" * length
    elif field == "weekdays":
        data["weekdays"] = ["A"] * length
    elif field == "months":
        data["months"] = [{"name": "A", "days": 1}] * length
    elif field == "special_days":
        data["special_days"] = [
            {"slug": f"festival-{ordinal}", "name": "Festival", "after_month": 0} for ordinal in range(length)
        ]
    else:
        data["special_days"] = [{"slug": "festival", "name": "Festival", "after_month": 0}]
        special_day_field = "name" if field == "special_day_name" else "slug"
        data["special_days"][0][special_day_field] = "a" * length

    if length == 100:
        CalendarDefinition.model_validate(data)
    else:
        with pytest.raises(ValidationError):
            CalendarDefinition.model_validate(data)


@pytest.mark.parametrize("field", ["weekday_label", "month_name"])
@pytest.mark.parametrize("length", [100, 101])
def test_nested_name_length_boundaries(field: str, length: int) -> None:
    data = _base()
    if field == "weekday_label":
        data["weekdays"] = ["A" * length]
    else:
        data["months"][0]["name"] = "A" * length

    if length == 100:
        CalendarDefinition.model_validate(data)
    else:
        with pytest.raises(ValidationError):
            CalendarDefinition.model_validate(data)


def test_timeline_start_year_is_required() -> None:
    data = _base()
    del data["timeline_start_year"]
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_definition_fields_replace_defaults_with_timeline_start_year() -> None:
    definition = CalendarDefinition.model_validate(_base())
    assert "timeline_start_year" in definition.model_dump()
    assert "default_year" not in definition.model_dump()
    assert "default_month" not in definition.model_dump()
