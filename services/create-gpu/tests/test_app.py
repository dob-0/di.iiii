import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parents[1]


def test_app_lists_every_kind_file_and_entry():
    listed = re.search(r"KINDS = \[(.*?)\]", (HERE / "app.py").read_text(), re.S).group(1)
    keys = sorted(re.findall(r'"([a-z0-9]+)"', listed))
    assert keys == sorted(p.stem for p in (HERE / "kinds.d").glob("*.json"))
    assert keys == sorted(p.stem for p in (HERE / "kinds").glob("*.py") if p.stem != "__init__")
