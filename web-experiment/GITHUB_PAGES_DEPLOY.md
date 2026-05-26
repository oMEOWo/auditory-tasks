# GitHub Pages 部署说明

本目录是纯静态网页，可直接部署到 GitHub Pages。部署后，任何能访问互联网的手机、平板或电脑都可以打开实验页面，不需要和你的电脑在同一个 Wi-Fi。

## 方法一：网页上传，最简单

1. 登录 GitHub，新建一个公开仓库，例如 `auditory-tasks`。
2. 进入仓库，点击 `Add file` -> `Upload files`。
3. 上传本目录中的文件和文件夹：
   - `.nojekyll`
   - `index.html`
   - `styles.css`
   - `app.js`
   - `audio-data.js`
   - `README.md`
   - `audio/`
4. 不要上传 `.DS_Store`。
5. 提交后进入仓库 `Settings` -> `Pages`。
6. `Build and deployment` 选择：
   - Source: `Deploy from a branch`
   - Branch: `main`
   - Folder: `/ (root)`
7. 保存后等待 1-3 分钟。
8. GitHub 会生成网址，通常是：

```text
https://你的用户名.github.io/auditory-tasks/
```

## 方法二：命令行推送

在本目录运行：

```bash
git init
git add .nojekyll .gitignore index.html styles.css app.js audio-data.js README.md GITHUB_PAGES_DEPLOY.md audio
git commit -m "Deploy auditory tasks"
git branch -M main
git remote add origin https://github.com/你的用户名/auditory-tasks.git
git push -u origin main
```

然后到 GitHub 仓库 `Settings` -> `Pages`，选择 `main` 分支和 `/ (root)` 目录。

## 使用说明

受试者打开公网链接后：

1. 点击“初始化音频”。
2. 点击“测试声音”，确认能听到左右声音。
3. 选择要做的任务。
4. 手机端可用屏幕上的大按钮作答。
5. 完成后点击“导出 Excel”。

## 数据说明

当前版本不会自动把数据上传到 GitHub 或服务器。所有试次数据只保存在受试者当前浏览器内存中，点击“导出 Excel”后生成本地文件。

如果需要受试者完成后自动回传数据，需要另加后端或云数据库。
