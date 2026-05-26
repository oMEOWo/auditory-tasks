# 听觉方向冲突与 N-back Web 任务

本页面只保留两个任务：

- 听觉方向冲突任务：判断声源侧，忽略“左/右”语义；练习分为一致和不一致两种模式。
- N-back 任务：0-back、1-back、2-back。

已移除临床量表、头动负荷、传感器采集、区块后评分等模块。

公网部署请见 [GITHUB_PAGES_DEPLOY.md](GITHUB_PAGES_DEPLOY.md)。

## 启动

推荐通过本地 HTTP 服务打开：

```bash
cd "/Users/wujunyu/Documents/Basic/Papers/前庭负荷下的双任务认知成本研究/web-experiment"
python3 -m http.server 8787
```

然后访问：

```text
http://127.0.0.1:8787/
```

手机端需要和电脑连接同一个 Wi-Fi，并访问电脑的局域网地址，例如：

```text
http://192.168.1.10:8787/
```

直接双击 `index.html` 也可以尝试运行。当前版本已内嵌 WAV 音频数据，点击“初始化音频”后可先点“测试声音”确认左右声道可听。

## 按键

- 方向冲突：`F` 或左箭头 = 左耳；`J` 或右箭头 = 右耳。
- N-back：`F` 或左箭头 = 否；`J`、右箭头或空格 = 是。
- 手机或平板可直接使用任务界面中的大号触屏按钮作答；方向冲突显示“左耳/右耳”，N-back 显示“否/是”。

## 规则说明

页面顶部包含两个任务的规则说明书：

- 方向冲突任务说明一致条件、不一致条件、判断目标和按键。
- N-back 任务说明 0-back、1-back、2-back 的判断规则和按键。

## 导出

导出为 Excel 可打开的 `.xls` XML 工作簿，包含：

- `SessionInfo`：会话、浏览器和音频环境。
- `TaskConfig`：任务参数与按键映射。
- `Blocks`：每个任务区块的摘要。
- `Trials`：逐试次刺激、条件、反应、RT、正确性、焦点/可见性和音频时序。
- `Trials` 中的 `responseInputMethod` 和 `responseButtonLabel` 可区分键盘反应和触屏按钮反应。
- `NbackTrainingSummary`：N-back 每个训练/正式区块和本次会话汇总的平均准确率、准确率百分比、正确有效试次平均 RT、全部有效按键平均 RT。
- `DerivedMetrics`：方向冲突成本、0/1/2-back 表现摘要和 N-back 成本。
- `RawEvents`：按键、窗口焦点、页面可见性、音频初始化和导出事件。
