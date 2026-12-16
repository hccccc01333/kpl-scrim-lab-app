<p align="center"><img src=".github/readme/hero.svg" alt="KPL Scrim Lab: Download the workbench" width="100%"></p>

# KPL 赛训数据平台 · 发行版下载

Windows 安装包入口，用于安装和更新 KPL 赛训数据工作台。**本仓库只提供安装包，不包含源代码。**

**[打开 GitHub Releases](https://github.com/hccccc01333/kpl-scrim-lab-app/releases)** · [首次安装和迁移](#安装) · [授权说明](#授权)

首次安装请选**完整 ZIP**，解压到独立目录，再双击 `启动工作台.bat`。升级不要直接覆盖旧目录。

---

## 下载

打开 [GitHub Releases](https://github.com/hccccc01333/kpl-scrim-lab-app/releases)，选择要安装的版本。两个渠道任选：

- **GitHub**：本仓库 Releases，完整包为单个 zip。
- **Gitee**：<https://gitee.com/Rainfun42/kpl-scrim-lab-releases>，完整包受单附件 100 MB 限制，会拆成 `.001` / `.002` 分片，配 `合并并解压-N片.bat`，双击即可合并并解压。

## 安装

首次安装：把完整 ZIP 解压到独立文件夹，再运行 `启动工作台.bat`。

旧版迁移到 3.6.2：

1. 运行旧目录的 `停止工作台.bat`，确认已退出。**保留整个旧目录，不删除、不覆盖。**
2. 将完整包 `KPL-Scrim-Lab-3.6.2-full.zip` 解压到一个新文件夹。
3. 从旧目录复制整个 `data/` 到新目录。如果旧版只有 `resources/hero_tags.json`，可复制到新目录的 `data/facts/hero_tags.json`；如已迁移到该位置，不要用旧文件覆盖。
4. 如有自定义设置，迁移旧目录的 `.env`、`camp_auth.json`、`camp_config.json` 中需要保留的内容。不要用旧的 `update_config.json` 覆盖新版配置；如果自定义过更新设置，确认它不再指向旧地址后再单独迁移。
5. 从新目录运行 `启动工作台.bat`。核对版本、对局、规则、英雄标签、赛事快照和营地授权，再把快捷方式指向新目录。核对无误前保留旧目录，方便回退。

## 授权

闭源发行版。商业授权与定制开发见 [LICENSING](https://github.com/hccccc01333/kpl-scrim-lab-app/blob/main/LICENSING.md)。

> 3.5.16 及之前版本以 AGPL-3.0 授权，对应源码已归档；3.6.0 起不再提供源码。

<sub>[Project icon · SVG](.github/readme/icon.svg)</sub>
