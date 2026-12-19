from typing import Any

_Responses = dict[int | str, dict[str, Any]]

UNAUTHENTICATED: _Responses = {401: {"description": "Not authenticated"}}
FORBIDDEN: _Responses = {403: {"description": "Forbidden"}}
NOT_FOUND: _Responses = {404: {"description": "Not found"}}
CONFLICT: _Responses = {409: {"description": "Conflict"}}
INVALID_QUEST_GROUP_OR_AUDIENCE: _Responses = {422: {"description": "Invalid quest group or audience"}}
INVALID_IN_WORLD_DATE: _Responses = {
    422: {"description": "Invalid request or in-world date; a configured calendar and supported days are required"}
}
INVALID_IMAGE: _Responses = {400: {"description": "Image is not a supported type or exceeds the size limit"}}
