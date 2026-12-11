from pydantic import BaseModel, ConfigDict, model_validator


class InWorldDate(BaseModel):
    model_config = ConfigDict(json_schema_extra={"example": {"start_day": 12345, "end_day": 12347}})

    start_day: int
    end_day: int

    @model_validator(mode="after")
    def _end_not_before_start(self) -> InWorldDate:
        if self.end_day < self.start_day:
            raise ValueError("end_day must be >= start_day")
        return self


def build_in_world_date(start_day: int | None, end_day: int | None) -> InWorldDate | None:
    if start_day is None or end_day is None:
        return None
    return InWorldDate(start_day=start_day, end_day=end_day)
