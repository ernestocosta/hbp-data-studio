from pydantic import BaseModel


class PushKeys(BaseModel):
    p256dh: str
    auth: str


class SubscriptionRequest(BaseModel):
    endpoint: str
    keys: PushKeys


class VapidPublicKeyResponse(BaseModel):
    public_key: str


class TestPushResult(BaseModel):
    enviados: int
    falhas: int
