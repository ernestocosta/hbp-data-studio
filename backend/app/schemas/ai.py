from pydantic import BaseModel, Field


class AIStatusResponse(BaseModel):
    enabled: bool
    configured: bool
    provider: str = "groq"
    model: str


class AIChatRequest(BaseModel):
    question: str = Field(min_length=2, max_length=4000)
    indicator_ids: list[int] | None = Field(default=None, max_length=20)


class AIChatResponse(BaseModel):
    answer: str
    provider: str = "groq"
    model: str
    indicator_ids: list[int]
