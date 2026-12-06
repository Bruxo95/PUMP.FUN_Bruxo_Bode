"""0.32.36 (Bruxo): idade máxima do token no Explorar e idade no aprender com os erros."""
import time

from app.autolearn import FEATURES, bucket
from tests.test_pump import _pump


def _row(age_min):
    return {"mint": "Aged".ljust(40, "1") + "pump", "cat": "graduating", "pred": {"verdict": "chance alta"},
            "pressure": 70, "holders": 150, "curve_pct": 70, "chg_5m": 10, "risk": 3, "buys": 70, "sells": 30,
            "created": (time.time() - age_min * 60) * 1000}






def test_age_is_a_learning_feature():
    assert "age_min" in FEATURES and bucket("age_min", 7) == "até 10 min" and bucket("age_min", 45) == "30 a 60 min"
