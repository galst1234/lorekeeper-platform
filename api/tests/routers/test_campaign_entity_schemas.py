import uuid

import pytest
from pydantic import MISSING, ValidationError

from api.routers.common.campaign_entity import CampaignEntityCreateModel, CampaignEntityPatchModel


@pytest.mark.parametrize("model", [CampaignEntityCreateModel, CampaignEntityPatchModel])
def test_audience_deduplicates_preserving_order(
    model: type[CampaignEntityCreateModel] | type[CampaignEntityPatchModel],
) -> None:
    first_user_id, second_user_id = uuid.uuid4(), uuid.uuid4()
    request = model.model_validate(
        {"slug": "test-entity", "audience_user_ids": [first_user_id, second_user_id, first_user_id]}
    )

    assert request.audience_user_ids == [first_user_id, second_user_id]


def test_create_defaults_to_empty_audience() -> None:
    assert CampaignEntityCreateModel(slug="test-entity").audience_user_ids == []


def test_patch_omitted_audience_is_missing() -> None:
    assert CampaignEntityPatchModel().audience_user_ids is MISSING


def test_patch_explicit_empty_audience_is_preserved() -> None:
    assert CampaignEntityPatchModel(audience_user_ids=[]).audience_user_ids == []


@pytest.mark.parametrize("model", [CampaignEntityCreateModel, CampaignEntityPatchModel])
@pytest.mark.parametrize("audience", [None, ["not-a-uuid"]])
def test_invalid_audience_is_rejected(
    model: type[CampaignEntityCreateModel] | type[CampaignEntityPatchModel], audience: object
) -> None:
    with pytest.raises(ValidationError):
        model.model_validate({"slug": "test-entity", "audience_user_ids": audience})
