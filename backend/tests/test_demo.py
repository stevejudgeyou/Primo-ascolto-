# Versione di prova online (DEMO_MODE): controlli all'avvio, senza server
import pytest
from cryptography.fernet import Fernet

import demo


@pytest.fixture
def env(monkeypatch):
    for k in demo.PROVIDERS:
        monkeypatch.setenv(k, "fake")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setenv("AUDIO_ENC_KEY", "stringa-casuale-di-render")
    monkeypatch.setenv("DATA_ENC_KEY", "un-altra-stringa")
    return monkeypatch


def test_random_keys_become_valid_and_different(env):
    import os
    demo.prepare_env()
    a, d = os.environ["AUDIO_ENC_KEY"], os.environ["DATA_ENC_KEY"]
    Fernet(a.encode()), Fernet(d.encode())
    assert a != d


def test_valid_key_left_as_is(env):
    import os
    k = Fernet.generate_key().decode()
    env.setenv("DATA_ENC_KEY", k)
    demo.prepare_env()
    assert os.environ["DATA_ENC_KEY"] == k


@pytest.mark.parametrize("name", demo.PROVIDERS)
def test_real_services_refused(env, name):
    env.setenv(name, "brevo")
    with pytest.raises(RuntimeError):
        demo.prepare_env()


def test_off_by_default_changes_nothing(monkeypatch):
    import os
    monkeypatch.delenv("DEMO_MODE", raising=False)
    monkeypatch.setenv("AUDIO_ENC_KEY", "non-fernet")
    monkeypatch.setenv("EMAIL_PROVIDER", "brevo")
    demo.prepare_env()
    assert os.environ["AUDIO_ENC_KEY"] == "non-fernet"
