"""Independent content checks for the synthetic Electron export."""
import sys
import zipfile
from xml.etree import ElementTree as xml

with zipfile.ZipFile(sys.argv[1]) as archive:
    assert archive.testzip() is None
    workbook = xml.fromstring(archive.read("xl/workbook.xml"))
    assert [s.get("name") for s in workbook.findall(".//{*}sheet")] == ["Лист 1", "Лист 2"]
    sheet = xml.fromstring(archive.read("xl/worksheets/sheet1.xml"))
    cells = {c.get("r"): c for c in sheet.findall(".//{*}c")}
    assert cells["A1"].findtext(".//{*}t") == "Статья"
    assert cells["A1"].get("s") == "1"
    assert cells["C2"].findtext("{*}v") == "10000"
    assert cells["C5"].findtext("{*}f") == "SUM(C2:C4)"
    assert sum(int(cells[r].findtext("{*}v")) for r in ("C2", "C3", "C4")) == 52800
    assert cells["C5"].findtext("{*}v") == "52800"
