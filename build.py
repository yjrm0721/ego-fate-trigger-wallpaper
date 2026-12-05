"""打包脚本
  python build.py
生成：
  index.html            单文件网页（双击即可在浏览器预览）
  壁纸包/index.html     同上
  壁纸包/project.json   Wallpaper Engine 项目文件（设置面板）
  壁纸包/preview.jpg    创意工坊预览图
"""
import base64, json, pathlib, shutil

ROOT = pathlib.Path(__file__).resolve().parent
ASSETS = {
    "charA": "素材/人物_表.png", "charB": "素材/人物_里.png",
    "glowA": "素材/发光层_表.png", "glowB": "素材/发光层_里.png",
    "logo": "原图/logo.png",
}

def b64(p):
    return "data:image/png;base64," + base64.b64encode((ROOT / p).read_bytes()).decode()

src = lambda n: (ROOT / "src" / n).read_text(encoding="utf-8")
assets_js = "const SRC = {\n" + ",\n".join(f'  {k}: "{b64(v)}"' for k, v in ASSETS.items()) + "\n};"

html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>EGO // FATE TRIGGER — 表里切换动态壁纸</title>
<style>
  * {{ margin: 0; padding: 0; box-sizing: border-box; }}
  html, body {{ width: 100%; height: 100%; overflow: hidden; background: #000; }}
  canvas {{ display: block; width: 100vw; height: 100vh; object-fit: cover; }}
</style>
</head>
<body>
<canvas id="wp"></canvas>
<script>
{src("wallpaper.js")}
</script>
<script>
{src("sfx.js")}
</script>
<script>
{assets_js}
{src("main.js")}
</script>
</body>
</html>
"""

PROJECT = {
    "file": "index.html",
    "title": "EGO // FATE TRIGGER — 表里切换",
    "type": "web",
    "preview": "preview.jpg",
    "description": "命运扳机同人动态壁纸。两个人格以电子干扰互相夺舍：白天表（EGO）占优，夜晚里（EGO?）占优。纯 Canvas 2D 实时渲染。",
    "tags": ["Anime", "Game"],
    "general": {
        "supportsaudioprocessing": True,
        "properties": {
            "sfx": {"order": 1, "text": "夺舍干扰音效", "type": "bool", "value": False},
            "sfxvolume": {"order": 2, "text": "音效音量", "type": "slider", "min": 0, "max": 100, "value": 50, "condition": "sfx.value == true"},
            "audioreact": {"order": 3, "text": "跟随音乐律动", "type": "bool", "value": True},
            "beatattack": {"order": 4, "text": "强拍时可能触发入侵", "type": "bool", "value": False, "condition": "audioreact.value == true"},
            "freq": {"order": 5, "text": "入侵频率（%）", "type": "slider", "min": 25, "max": 400, "value": 100},
            "daystart": {"order": 6, "text": "白天开始（时）", "type": "slider", "min": 0, "max": 23, "value": 6},
            "nightstart": {"order": 7, "text": "夜晚开始（时）", "type": "slider", "min": 0, "max": 23, "value": 18},
        },
    },
}

out = ROOT / "index.html"
out.write_text(html, encoding="utf-8")
pkg = ROOT / "壁纸包"
pkg.mkdir(exist_ok=True)
(pkg / "index.html").write_text(html, encoding="utf-8")
(pkg / "project.json").write_text(json.dumps(PROJECT, ensure_ascii=False, indent=2), encoding="utf-8")
prev = ROOT / "发布资料" / "创意工坊预览.jpg"
if prev.exists():
    shutil.copyfile(prev, pkg / "preview.jpg")
print("written", out, round(out.stat().st_size / 1e6, 2), "MB; package ->", pkg)
