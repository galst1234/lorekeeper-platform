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
        "default_year": 1,
        "default_month": 1,
    }


def test_valid_definition_parses() -> None:
    definition = CalendarDefinition.model_validate(_base())
    assert definition.months[1].leap_days == 29


def test_allows_regular_month_with_366_days() -> None:
    data = _base()
    data["months"] = [{"name": "Long Month", "days": 366}]

    definition = CalendarDefinition.model_validate(data)

    assert definition.months[0].days == 366


def test_allows_leap_month_with_366_days() -> None:
    data = _base()
    data["months"] = [{"name": "Long Month", "days": 365, "leap_days": 366}]

    definition = CalendarDefinition.model_validate(data)

    assert definition.months[0].leap_days == 366


def test_rejects_regular_month_with_367_days() -> None:
    data = _base()
    data["months"] = [{"name": "Too Long", "days": 367}]

    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_rejects_leap_month_with_367_days() -> None:
    data = _base()
    data["months"] = [{"name": "Too Long", "days": 366, "leap_days": 367}]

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


def test_rejects_default_month_out_of_range() -> None:
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(_base() | {"default_month": 3})


def test_rejects_invalid_slug_pattern() -> None:
    data = _base()
    data["special_days"] = [{"slug": "Bad Slug", "name": "A", "after_month": 1}]
    with pytest.raises(ValidationError):
        CalendarDefinition.model_validate(data)


def test_negative_default_year_is_allowed() -> None:
    assert CalendarDefinition.model_validate(_base() | {"default_year": -50}).default_year == -50
