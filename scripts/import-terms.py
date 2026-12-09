"""Import the supplied legal DOCX without changing its visible paragraph text."""
import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

source = Path(sys.argv[1])
root = Path(__file__).resolve().parent.parent
current = root / "app" / "terms-and-conditions" / "document.json"
if current.exists() and json.loads(current.read_text(encoding="utf-8")).get("version") and "--replace-current" not in sys.argv:
    raise SystemExit("Los Términos actuales ya están versionados. Conserva el archivo histórico; usa --replace-current solo para una sustitución expresamente autorizada y actualiza las versiones legales.")
namespace = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
with zipfile.ZipFile(source) as archive:
    document = ET.fromstring(archive.read("word/document.xml"))
blocks = []
markdown = []
for paragraph in document.find("w:body", namespace):
    if paragraph.tag.endswith("}sectPr"):
        continue
    if not paragraph.tag.endswith("}p"):
        raise ValueError("Unsupported legal document block; import it explicitly.")
    if paragraph.find("w:pPr/w:numPr", namespace) is not None:
        raise ValueError("Automatic numbering requires explicit resolution.")
    text = "".join(
        (node.text or "") if node.tag.endswith("}t") else "\t" if node.tag.endswith("}tab") else "\n"
        for node in paragraph.iter()
        if node.tag.rsplit("}", 1)[-1] in ("t", "tab", "br", "cr")
    )
    if not text:
        continue
    style = paragraph.find("w:pPr/w:pStyle", namespace)
    style = style.get("{" + namespace["w"] + "}val") if style is not None else ""
    kind = {"Title": "brand", "Heading1": "heading", "Heading2": "subheading", "ListBullet": "bullet"}.get(style, "paragraph")
    if text == "TÉRMINOS Y CONDICIONES DE USO":
        kind = "title"
    blocks.append({"type": kind, "text": text})
    prefix = {"title": "# ", "heading": "## ", "subheading": "### ", "bullet": "- "}.get(kind, "")
    markdown.append(prefix + text)

output = root / "app" / "terms-and-conditions"
output.mkdir(parents=True, exist_ok=True)
(output / "document.json").write_text(json.dumps({
    "source": source.name,
    "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
    "blocks": blocks,
}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
legal = root / "content" / "legal"
legal.mkdir(parents=True, exist_ok=True)
(legal / "terms-and-conditions.md").write_text("\n\n".join(markdown) + "\n", encoding="utf-8")
print(f"Imported {len(blocks)} unchanged paragraphs, {sum(b['type']=='heading' for b in blocks)} numbered sections.")
