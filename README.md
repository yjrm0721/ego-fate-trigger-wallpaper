# EGO // FATE TRIGGER — 表里切换动态壁纸

《命运扳机 FATE TRIGGER》角色 EGO 的同人动态壁纸。两个人格以电子干扰互相夺舍：被赶下台的一方随机发起入侵，整屏撕裂、数据错乱，缝隙里露出另一个世界；入侵一次比一次猛，最终 **ERROR** 夺权，或 **RESTORED** 夺回。白天表（EGO）占优，夜晚里（EGO?）占优。

纯 HTML5 Canvas 2D 实时渲染，不依赖任何库，不联网，也不是循环视频。

作者：夜寂·入梦

- 宣传视频：B 站 [链接]
- 创意工坊：https://steamcommunity.com/sharedfiles/filedetails/?id=3851105008
- 在线预览：https://yjrm0721.github.io/ego-fate-trigger-wallpaper/

![预览](发布资料/B站封面.png)

## 使用

**直接预览**：双击 `index.html` 用浏览器打开即可。

| 操作 | 作用 |
|---|---|
| `A` | 立刻发起一次入侵尝试 |
| `空格` | 立刻夺舍 |
| `S` | 开关干扰音效 |
| 地址加 `?speed=10` | 时间加速 10 倍 |
| 地址加 `?debug` | 显示状态机信息 |
| 地址加 `?side=B` | 以里人格开始 |

**Wallpaper Engine**：把 `壁纸包/` 文件夹复制到 Wallpaper Engine 安装目录的 `projects/myprojects/` 下，或者直接从创意工坊订阅。设置面板里可以调：干扰音效与音量、跟随音乐律动、强拍触发入侵、入侵频率、白天/夜晚开始时间。

## 目录

```
src/wallpaper.js   核心：场景绘制、夺舍状态机、全屏干扰合成、虚拟摄像机
src/sfx.js         WebAudio 实时合成的干扰音效
src/main.js        浏览器 / Wallpaper Engine 入口（音频律动、设置面板）
素材/              透明人物图、发光层、坐标信息
build.py           把代码和素材内联成单文件 index.html，并生成 壁纸包/
promo/             宣传片渲染脚本（Node + @napi-rs/canvas + ffmpeg）与音效合成（Python）
```

修改后运行 `python build.py` 重新生成 `index.html` 和 `壁纸包/`。

## 实现要点

- **画面**：电视全部是代码画的轴测立方体（正面、顶面、侧面各一个平涂色块），远中近用大小和明暗区分；人物是 AI 生成后扁平化处理的透明图。
- **夺舍**：统治方稳定运行；入侵方隔随机时间发起"尝试"，强度逐步升级；攒够次数后，经过约 1.6 秒的大干扰完成翻面。昼夜决定谁占优。
- **干扰**：表、里两个世界各画一张离屏图，再按横向切片和数据块在屏幕坐标里互相撕开；人物和背景分别撕开，所以会出现错配的画面。
- **宣传片**：同一份壁纸代码按脚本逐帧离线渲染，原生 60fps，无插帧；音效按每帧的干扰强度合成。

## 来源与致谢

- **灵感来源**：高锰酸猫「PROJECT ARGON」（B 站 BV1NhkzzCECh，[ricedebucat-glitch/h5-wallpapers](https://github.com/ricedebucat-glitch/h5-wallpapers)，CC BY-NC 4.0）。本项目参考了其构成主义画面语言和"在遮罩中揭示另一个世界"的思路，代码为独立编写。
- **角色与 Logo**：《命运扳机 FATE TRIGGER》，版权归官方所有。本项目为非官方同人作品。
- **人物立绘**：AI 生成（即梦 Seedream 5.5）后多轮编辑。
- **宣传片音乐**：Wesaturn《二重身》，Apex Legends 第 18 赛季活动音乐包，版权归 EA / Respawn。仓库与壁纸**不包含**该音乐。
- **制作协助**：代码、渲染管线与发布资料由 Claude（Anthropic）协助完成。

## 授权

本仓库中的原创代码与画面设计以 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.zh-hans) 发布：可以自由修改和分享，但须署名并注明来源，且不得用于商业用途。

《命运扳机》的角色形象与 Logo 不属于本授权范围，其权利归原权利人所有。

---

<sub>推广：本作品制作期间通过「界枢」平台使用 Claude，感谢站长的支持。以下为作者的推广链接（通过该链接注册，作者可能获得返利）：https://platform.jie-shu.com/sign-up?aff=s2a36</sub>
