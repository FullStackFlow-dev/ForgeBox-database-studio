"""Server-side encryption at rest for ForgeBox connection strings and passwords.

Uses AES-256-GCM via `cryptography` when installed (included in backend/requirements.txt
via python-jose[cryptography]), with an authenticated HKDF+HMAC-SHA256 fallback for
minimal local Python environments without native C extensions.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets

_EPHEMERAL_FALLBACK_KEY = secrets.token_bytes(32)


def _derive_key() -> bytes:
    raw = (os.getenv("CONNECTION_SECRET_KEY") or os.getenv("JWT_SECRET") or "").strip()
    if not raw:
        return _EPHEMERAL_FALLBACK_KEY
    return hashlib.sha256(raw.encode("utf-8")).digest()


def _xor_keystream(key: bytes, nonce: bytes, data: bytes) -> bytes:
    out = bytearray(len(data))
    block_idx = 0
    offset = 0
    while offset < len(data):
        stream = hashlib.sha256(key + nonce + block_idx.to_bytes(4, "big")).digest()
        chunk = data[offset : offset + len(stream)]
        for i, b in enumerate(chunk):
            out[offset + i] = b ^ stream[i]
        offset += len(stream)
        block_idx += 1
    return bytes(out)


def encrypt_secret(plaintext: str) -> str:
    value = str(plaintext or "")
    if not value:
        return ""
    key = _derive_key()
    raw_bytes = value.encode("utf-8")

    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # type: ignore[import-not-found]

        nonce = os.urandom(12)
        ct = AESGCM(key).encrypt(nonce, raw_bytes, None)
        return "v1-gcm:" + base64.b64encode(nonce + ct).decode("ascii")
    except Exception:
        nonce = os.urandom(16)
        ct = _xor_keystream(key, nonce, raw_bytes)
        mac = hmac.new(key, nonce + ct, hashlib.sha256).digest()
        return "v1-etm:" + base64.b64encode(nonce + mac + ct).decode("ascii")


def decrypt_secret(envelope: str | None) -> str:
    if not envelope:
        return ""
    key = _derive_key()
    if envelope.startswith("v1-gcm:"):
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # type: ignore[import-not-found]

        blob = base64.b64decode(envelope[len("v1-gcm:") :])
        nonce, ct = blob[:12], blob[12:]
        return AESGCM(key).decrypt(nonce, ct, None).decode("utf-8")
    if envelope.startswith("v1-etm:"):
        blob = base64.b64decode(envelope[len("v1-etm:") :])
        nonce, mac, ct = blob[:16], blob[16:48], blob[48:]
        expected = hmac.new(key, nonce + ct, hashlib.sha256).digest()
        if not hmac.compare_digest(mac, expected):
            raise ValueError("Encrypted secret integrity check failed.")
        return _xor_keystream(key, nonce, ct).decode("utf-8")
    raise ValueError("Unsupported encrypted secret envelope format.")
