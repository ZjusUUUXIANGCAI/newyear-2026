# 跨年游乐场 · 2026 → 2027

两个可以玩的小东西，纯静态、零依赖、无构建，手机也能玩。

**在线玩：https://zjusuuuxiangcai.github.io/newyear-2026/**

## 玩法

### 🎆 烟花地图
- 全球 21 座城市按各自时区接力跨年，顶部是你的本地倒计时
- 已经到 0 点的城市（比如北京时间 19:00 的奥克兰、21:00 的悉尼）会自动放烟花，城市点上变成金色
- **点任意城市**：信息卡显示当地时间和倒数，同时在那个位置放一挂烟花
- **点地图任意位置**也能放一朵
- 底部「跨年接力」把城市按时区排好队，下一个接棒的城市一目了然

### 📄 2026 粉碎机
- 写下 2026 最想扔掉的一件事（≤28 字），点「写好了」生成一张便签
- 把便签**拖进进纸口**，或者直接**点一下便签**：齿轮转起来、机器抖起来、撕纸声 + 纸屑彩屑齐飞
- 碎完吐出一张「2027 幸运签」，可以复制这句好运
- 已粉碎计数与声音开关存在浏览器本地 localStorage

### ✦ 3D 烟花秀（FIREWORKS 2027 · 独立子页）
- 入口在页面**顶栏右侧**的「✦ 3D 烟花秀」按钮（金色玻璃胶囊，和两个模式 tab 同一组，点它会跳转到独立页面，不影响主站的模式切换）
- 在线玩：https://zjusuuuxiangcai.github.io/newyear-2026/fireworks/
- 独立页面（`fireworks/index.html`），基于 **Three.js** 的实时 3D 烟花场景，和主站的 Canvas 2D 版本互不依赖
- 场景：站在江畔观景台（石岸+护栏+路灯+铺装，沿江 ±2200m 连续延伸、左右平视不露馅）隔江望一座现代化都会天际线——中央洋红 LED 退台塔配金色双峰皇冠、金色斜交网格塔、青冠玻璃塔、AIA 招牌楼、在建楼塔吊、左侧跨江斜拉桥；江面用实时平面反射 + 波纹拉丝倒影；烟花会照亮建筑并被江面倒映

## 技术
- 原生 HTML / CSS / JS，没有框架、没有 npm、没有 CDN、没有外部字体和图片
- 世界地图轮廓：把 [johan/world.geo.json](https://github.com/johan/world.geo.json)（Natural Earth 110m）离线投影成等距圆柱投影 + Douglas-Peucker 简化，内嵌为 `world-data.js`（约 50 KB）
- 烟花 / 星空 / 彩屑：Canvas 2D 粒子系统（拖尾合成用 `destination-out` + `lighter`）
- 音效：WebAudio 现场合成（烟花闷响 + 爆裂声、撕纸噪声 + 电机低鸣、幸运签提示音），零音频文件
- 时区：`Intl.DateTimeFormat` 算各城市 `2027-01-01 00:00` 对应的 UTC 时刻，带 DST 校准
- 尊重 `prefers-reduced-motion`；移动端只显示主要/已跨年城市的文字标签

## 文件
| 文件 | 说明 |
| --- | --- |
| `index.html` | 页面结构：两个模式 + 地图 SVG 壳 + 粉碎机 |
| `style.css` | 全部样式与响应式 |
| `app.js` | 时区倒计时、地图渲染、烟花粒子、碎纸动画、WebAudio 音效 |
| `world-data.js` | 离线生成的世界地图 SVG 路径 |
| `og.png` | 社交分享预览图 |
| `fireworks/` | 独立子页：Three.js 编写的 3D 烟花秀（入口在主站顶栏） |

## 本地运行
直接双击 `index.html`，或者：

```bash
python -m http.server 8000
# 打开 http://localhost:8000
```

## License
MIT © 2026 ZjusUUUXIANGCAI