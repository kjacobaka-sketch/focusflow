"""Un seul navigateur Chromium partagé par tous les tests de bout en bout."""
import pytest

sync_api = pytest.importorskip("playwright.sync_api")


@pytest.fixture(scope="session")
def navigateur():
    with sync_api.sync_playwright() as pw:
        try:
            b = pw.chromium.launch()
        except Exception as erreur:  # Chromium pas installé : on ignore ces tests
            pytest.skip(f"Chromium indisponible : {erreur}")
        yield b
        b.close()
